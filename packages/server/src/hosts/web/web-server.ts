import type { WebAccess, ServerExtensions } from '../../http/extensions';
import { withMaterialRoutes } from '../../http/material-routes';
import { webLibrary } from '../../materials/repository';
import { AsyncLocalStorage } from 'node:async_hooks';
import { actorKey, withActor, currentActor } from '../../actor';
import { eq, notInArray, or } from 'drizzle-orm';
import { jsonText } from '../../database/mysql-json';
import { webAgentRuns, webProjectAgentRuns } from '../../database/mysql-schema';
import { terminalStatuses } from '../../agent/persistence/contracts';
import { createProjectAgentTools } from '../../agent/project/steps/project-agent-tools';
import { mysqlProjectAgentRepository } from '../../agent/project/persistence/mysql-project-agent-repository';
import { createProjectAgentService } from '../../agent/project/project-agent-service';
import { createProjectAgent } from '../../agent/project/planning/project-agent';
import { DEEPSEEK_FLASH_MODEL_ID, type AgentEngine } from '../../agent/model/agent-engine';
import { openModelSettings } from '../../settings/model/service';
import { mysqlModelRepository } from '../../settings/model/repository';
import { parseModelEncryptionKey } from '../../settings/model/credentials';
import { createProductionWeb, type ProductionWebOptions } from './production-web';
import { createLogger } from '../../logging/logger';
import { createPageAgentRuntime, createPageAgentEngine } from '../../agent/page/page-agent-runtime';
import { webAgentUsage } from '../../agent/usage/agent-usage-repository';
import { AgentUsageService } from '../../agent/usage/agent-usage-service';
import type { RowDataPacket } from 'mysql2/promise';
import { WebAgentRunRepository } from '../../agent/persistence/web-agent-repository';
import { DEFAULT_AGENT_RUN_BUDGET } from '../../agent/model/run-budget';
import { WebConversationService } from '../../conversations/web-conversation-service';
import {
  inWebTransaction,
  webQueries,
  openWebDatabase,
  type DatabaseExtension,
} from '../../database/mysql-web';
import { RuntimeDiagnosticCache } from '../../diagnostics/diagnostic-cache';
import { RuntimeDiagnosticService } from '../../diagnostics/diagnostic-service';
import { createApiCenter } from '../../api-center/service';
import { webApiStore } from '../../api-center/web-store';
import { createHttpServer } from '../../http/server';
import type { TemplateDownload } from '../../http/types';
import { buildProjectZip } from '../../projects/export/project-export-zip';
import { WebProjectService } from '../../projects/web/web-project-service';
import { getManifestMaterials } from '../../projects/shared/project-materials';
import { getWorkingSchemaState } from '../../schema/schema-service';
import { createServerLifecycle } from '../server-lifecycle';

export const startWebServer = async (
  input: WebAccess & {
    databaseExtensions?: readonly DatabaseExtension[];
    mysqlUrl: string;
    auth: { token: string; serviceInstanceId: string };
    extensions?: ServerExtensions;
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
    const loadSettings = () =>
      openModelSettings(mysqlModelRepository(pool, scope), {
        scope,
        credentialOwner: actorKey(),
        encryptionKey,
        fallbackApiKey: input.model?.fallbackApiKey,
      });
    const defaults = input.identity ? undefined : await loadSettings();
    const settingsContext = new AsyncLocalStorage<Awaited<ReturnType<typeof loadSettings>>>();
    const settings = () => {
      if (defaults) return defaults;
      const scoped = settingsContext.getStore();
      if (!scoped) throw new Error('缺少模型身份上下文');
      return scoped;
    };
    const projects = new WebProjectService(
      pool,
      input.projectAccessPolicy,
      input.databaseExtensions,
    );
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
        : settings().getRunModel();
    const draft = input.extensions?.componentDraft;
    const agent = createPageAgentRuntime({
      componentDraft: draft ? (...args) => draft(currentActor(), ...args) : undefined,
      logger,
      projects: agentProjects,
      resolvePage,
      runs,
      conversations,
      history: conversations,
      diagnostics,
      loadMaterials,
      getRunModel: input.agentEngine ? undefined : getRunModel,
      engine: input.agentEngine ?? defaults?.getRunModel().engine ?? createPageAgentEngine(),
      audit: (event) => runs.appendAudit(event),
      recordReportedUsage: usageRepository.record,
      budget: DEFAULT_AGENT_RUN_BUDGET,
    });
    const template = input.templateDownload;
    const projectAgent = createProjectAgentService({
      captureModel: () => settings().captureModel(),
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
      repository: mysqlProjectAgentRepository(pool, projects),
      answer: createProjectAgent({
        getProjectApi: projects.getProjectApi,
        getSettings: projects.getSettings,
        getModel: async () => getRunModel(),
        budget: DEFAULT_AGENT_RUN_BUDGET,
      }),
      logger,
    });

    const server = createHttpServer({
      extensions: withMaterialRoutes(
        webLibrary(pool),
        projects,
        projectAgent.withIdleProject,
        input.extensions,
      ),
      withActor,
      identity: input.identity,
      accessPolicy: input.accessPolicy,
      host: 'web',
      apiCenter: createApiCenter(
        webApiStore(
          pool,
          input.projectAccessPolicy,
          input.apiAssetPolicy,
          !!input.identity,
          input.onApiSourceChange,
        ),
      ),
      productionWeb,
      transaction: (action) =>
        inWebTransaction(pool, (connection) => action(webQueries(connection))),
      prepareModel: input.identity
        ? async (next) => settingsContext.run(await loadSettings(), next)
        : undefined,
      modelSettings: {
        get: () => settings().get(),
        test: (body) => settings().test(body),
        save: (body) => settings().save(body),
      },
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
              const body = await buildProjectZip(snapshot, template.body);
              // Packaging can outlast a grant. Never release the archive on stale authority.
              await projects.checkExportAccess(projectId);
              return { code: snapshot.code, body };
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
    // Restore ownership for settlement only. Recovery never calls a model.
    const db = webQueries(pool);
    const owners = await db
      .selectDistinct({ key: webAgentRuns.actorKey })
      .from(webAgentRuns)
      .where(
        or(
          notInArray(webAgentRuns.status, [...terminalStatuses]),
          eq(jsonText(webAgentRuns.document, 'errorCode'), 'WORKING_COMMIT_UNCONFIRMED'),
        ),
      )
      .union(
        db
          .selectDistinct({ key: webProjectAgentRuns.actorKey })
          .from(webProjectAgentRuns)
          .where(eq(webProjectAgentRuns.status, 'running')),
      );
    for (const { key } of owners) {
      const [workspaceId, subject] = key.split('/');
      if (key !== workspaceId + '/' + subject) throw new Error('Agent 身份记录无效');
      await withActor({ workspaceId, subject }, async () => {
        await projectAgent.recover();
        await agent.recover();
      });
    }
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

export { openApiSource } from '../../api-center/source-session';
export { lockApiProject } from '../../api-center/web-store';
