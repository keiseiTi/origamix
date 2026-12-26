import { createProjectAgentTools } from '../../agent/project/steps/project-agent-tools';
import { mysqlProjectAgentRepository } from '../../agent/project/persistence/mysql-project-agent-repository';
import { createProjectAgentService } from '../../agent/project/project-agent-service';
import { createProjectAgent } from '../../agent/project/planning/project-agent';
import { DEEPSEEK_FLASH_MODEL_ID } from '../../agent/model/agent-engine';
import { openModelSettings } from '../../settings/model/service';
import { mysqlModelRepository } from '../../settings/model/repository';
import { parseModelEncryptionKey } from '../../settings/model/credentials';
import { createProductionWeb, type ProductionWebOptions } from './production-web';
import { createLogger } from '../../logging/logger';
import { createPageAgentRuntime } from '../../agent/page/page-agent-runtime';
import { webAgentUsage } from '../../agent/usage/agent-usage-repository';
import { AgentUsageService } from '../../agent/usage/agent-usage-service';
import type { RowDataPacket } from 'mysql2/promise';
import { WebAgentRunRepository } from '../../agent/persistence/web-agent-repository';
import { DEFAULT_AGENT_RUN_BUDGET } from '../../agent/model/run-budget';
import type { AgentEngine } from '../../agent/model/agent-engine';
import { WebConversationService } from '../../conversations/web-conversation-service';
import { webQueries, openWebDatabase } from '../../database/mysql-web';
import { RuntimeDiagnosticCache } from '../../diagnostics/diagnostic-cache';
import { RuntimeDiagnosticService } from '../../diagnostics/diagnostic-service';
import { createHttpServer } from '../../http/server';
import type { TemplateDownload } from '../../http/types';
import { buildProjectZip } from '../../projects/export/project-export-zip';
import { WebProjectService } from '../../projects/web/web-project-service';
import { getManifestMaterials } from '../../projects/shared/project-materials';
import { getWorkingSchemaState } from '../../schema/schema-service';
import { createServerLifecycle } from '../server-lifecycle';

export const startWebServer = async (
  input: import('../../http/extensions').WebAccess & {
    databaseExtensions?: readonly import('../../database/mysql-web').DatabaseExtension[];
    mysqlUrl: string;
    auth: { token: string; serviceInstanceId: string };
    extensions?: import('../../http/extensions').ServerExtensions;
    port?: number;
    productionWeb?: ProductionWebOptions;
    model?: { encryptionKey?: string; fallbackApiKey?: string };
    templateDownload?: TemplateDownload;
    agentEngine?: AgentEngine;
  },
) => {
  const { token, serviceInstanceId } = input.auth;
  const encryptionKey = parseModelEncryptionKey(input.model?.encryptionKey);
  const productionWeb = input.productionWeb && (await createProductionWeb(input.productionWeb));
  const logger = createLogger('web', serviceInstanceId);
  const pool = await openWebDatabase(input.mysqlUrl, input.databaseExtensions).catch(
    (error: unknown) => {
      productionWeb?.close();
      logger.error({ event: 'server.start.failed', stage: 'database' });
      throw error;
    },
  );
  let owner: Awaited<ReturnType<typeof pool.getConnection>> | undefined;
  let dispose: (() => Promise<void>) | undefined;
  const closeStorage = async () => {
    owner?.destroy();
    await pool.end();
  };
  try {
    const ownership = await pool.getConnection();
    owner = ownership;
    const [lock] = await ownership.query<(RowDataPacket & { acquired: number | null })[]>(
      "SELECT GET_LOCK(SHA2(CONCAT('origamix-agent:', DATABASE()), 256), 0) AS acquired",
    );
    if (lock[0]?.acquired !== 1) throw new Error('已有 Web 宿主正在使用这个 MySQL 数据库');
    const scope = productionWeb ? 'production' : 'development';
    const modelSettings = await openModelSettings(mysqlModelRepository(pool, scope), {
      scope,
      encryptionKey,
      fallbackApiKey: input.model?.fallbackApiKey,
    });
    const projects = new WebProjectService(pool);
    const { agentProjects } = projects;
    const resolvePage = projects.resolveSchemaPage;
    const getWorking = (projectId: string, pageId: string) =>
      getWorkingSchemaState(resolvePage(projectId, pageId));
    const loadMaterials = async (projectId: string) =>
      getManifestMaterials(await projects.readManifest(projectId));
    const diagnostics = new RuntimeDiagnosticService(
      undefined,
      new RuntimeDiagnosticCache(),
      getWorking,
    );
    const usageRepository = webAgentUsage(pool);
    const runs = new WebAgentRunRepository(pool);
    const conversations = new WebConversationService(pool, projects, runs);
    const injectedEngine = input.agentEngine;
    const getRunModel = () =>
      injectedEngine
        ? { engine: injectedEngine, modelRef: DEEPSEEK_FLASH_MODEL_ID }
        : modelSettings.getRunModel();
    const agent = createPageAgentRuntime({
      logger,
      projects: agentProjects,
      resolvePage,
      runs,
      conversations,
      history: conversations,
      diagnostics,
      loadMaterials,
      getRunModel: input.agentEngine ? undefined : modelSettings.getRunModel,
      engine: input.agentEngine ?? modelSettings.getRunModel().engine,
      audit: (event) => runs.appendAudit(event),
      recordReportedUsage: usageRepository.record,
      budget: DEFAULT_AGENT_RUN_BUDGET,
    });
    const template = input.templateDownload;
    const projectAgent = createProjectAgentService({
      captureModel: modelSettings.captureModel,
      authorize: projects.getSettings,
      tools: createProjectAgentTools({
        getSettings: projects.getSettings,
        checkPageDeletion: projects.checkPageDeletion,
        deletePage: (projectId, pageId, hash) => projects.deletePage(projectId, pageId, hash),
        createPage: (projectId, page, pageId) => projects.createPage(projectId, page, pageId),
        resolvePage: resolvePage,
        pageAgent: agent.http.service,
        pageRuns: runs,
      }),
      repository: mysqlProjectAgentRepository(webQueries(pool)),
      answer: createProjectAgent({
        getSettings: projects.getSettings,
        getModel: async () => getRunModel(),
        budget: DEFAULT_AGENT_RUN_BUDGET,
      }),
      logger,
    });
    await projectAgent.recover();
    const server = createHttpServer({
      extensions: input.extensions,
      identity: input.identity,
      accessPolicy: input.accessPolicy,
      host: 'web',
      productionWeb,
      modelSettings,
      logger,
      desktopToken: token,
      serviceInstanceId,
      templateDownload: input.templateDownload,
      ...(template
        ? {
            exportProject: async (projectId: string) => {
              const snapshot = await projects.exportProject(projectId, {
                version: template.version,
                sha256: template.sha256,
              });
              return { code: snapshot.code, body: await buildProjectZip(snapshot, template.body) };
            },
          }
        : {}),
      allowedOrigins: [],
      projectService: projects,
      createDatabaseProject: projects.createDatabaseProject.bind(projects),
      resolveSchemaPage: projects.resolveSchemaPage,
      agentUsage: new AgentUsageService(
        usageRepository,
        () => projects.listProjects(),
        ({ projectId, pageId }) => projects.agentProjects.hasPage(projectId, pageId),
      ),
      runtimeDiagnostics: diagnostics,
      projectAgent,
      agent: agent.http,
    });
    const lifecycle = createServerLifecycle(server, {
      drainAgent: () => agent.http.service.shutdown(),
      closeStorage,
      logger,
    });
    dispose = lifecycle.close;
    await agent.recover();
    const port = await lifecycle.listen(input.port ?? 0);
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    const close = (): Promise<void> => {
      clearInterval(heartbeat);
      heartbeat = undefined;
      return lifecycle.close();
    };
    const leaseLost = () => {
      if (!heartbeat) return;
      logger.error({ event: 'server.ownership.lost' });
      void close().catch(() => undefined);
    };
    // The lock belongs to this connection. Keep it active and fence the listener if it is lost.
    ownership.on('error', leaseLost);
    heartbeat = setInterval(() => {
      void ownership.ping().catch(leaseLost);
    }, 15_000).unref();
    logger.info({ event: 'server.started' });
    return {
      port,
      close,
    };
  } catch (error) {
    logger.error({ event: 'server.start.failed', stage: 'startup' });
    if (dispose) await dispose();
    else {
      productionWeb?.close();
      await closeStorage();
    }
    throw error;
  }
};
