import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { openWebModelSettings } from './web-model-settings';
import { createProductionWeb, type ProductionWebOptions } from './production-web';
import { createLogger } from '../../logging/logger';
import { createPageAgentEngine, createPageAgentRuntime } from '../../agent/page-agent-runtime';
import { webAgentUsage } from '../../agent/agent-usage-repository';
import { AgentUsageService } from '../../agent/agent-usage-service';
import type { RowDataPacket } from 'mysql2/promise';
import { WebAgentRunRepository } from '../../agent/web-agent-repository';
import { resolveAgentRunBudget } from '../../agent/run-budget';
import type { AgentEngine } from '../../agent/agent-engine';
import { WebConversationService } from '../../conversations/web-conversation-service';
import { openWebDatabase } from '../../database/mysql-web';
import { RuntimeDiagnosticCache } from '../../diagnostics/diagnostic-cache';
import { RuntimeDiagnosticService } from '../../diagnostics/diagnostic-service';
import { createHttpServer } from '../../http/server';
import type { TemplateDownload } from '../../http/types';
import { WebProjectService } from '../../projects/web-project-service';
import { getManifestMaterials } from '../../projects/project-materials';
import { getWorkingSchemaState } from '../../schema/schema-service';
import { createServerLifecycle } from '../server-lifecycle';

export const startWebServer = async (input: {
  mysqlUrl: string;
  port?: number;
  productionWeb?: ProductionWebOptions;
  modelStateDirectory?: string;
  desktopToken: string;
  serviceInstanceId: string;
  templateDownload?: TemplateDownload;
  getModelCredential?: (provider: 'deepseek') => Promise<string | undefined>;
  agentEngine?: AgentEngine;
}) => {
  const productionWeb = input.productionWeb && (await createProductionWeb(input.productionWeb));
  const logger = createLogger('web', input.serviceInstanceId);
  const pool = await openWebDatabase(input.mysqlUrl).catch((error: unknown) => {
    productionWeb?.close();
    logger.error({ event: 'server.start.failed', stage: 'database' });
    throw error;
  });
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
    const database = new URL(input.mysqlUrl);
    const databaseIdentity = createHash('sha256')
      .update(
        JSON.stringify([
          database.hostname,
          database.port || '3306',
          database.pathname,
          database.searchParams.get('socketPath'),
        ]),
      )
      .digest('hex');
    const modelSettings = input.modelStateDirectory
      ? await openWebModelSettings(
          join(input.modelStateDirectory, databaseIdentity),
          () => input.getModelCredential?.('deepseek') ?? Promise.resolve(undefined),
        )
      : undefined;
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
    const agent = createPageAgentRuntime({
      logger,
      projects: agentProjects,
      resolvePage,
      runs,
      conversations,
      history: conversations,
      diagnostics,
      loadMaterials,
      getNavigation: projects.getNavigation,
      getRunModel: input.agentEngine ? undefined : modelSettings?.getRunModel,
      engine:
        input.agentEngine ??
        createPageAgentEngine(async (provider) =>
          provider === 'deepseek' ? input.getModelCredential?.(provider) : undefined,
        ),
      audit: (event) => runs.appendAudit(event),
      recordReportedUsage: usageRepository.record,
      budget: resolveAgentRunBudget(
        process.env.ORIGAMIX_AGENT_BUDGET_PROFILE,
        process.env.ORIGAMIX_AGENT_BUDGET_JSON,
      ),
    });
    const template = input.templateDownload && {
      version: input.templateDownload.version,
      sha256: input.templateDownload.sha256,
    };
    const server = createHttpServer({
      host: 'web',
      productionWeb,
      modelSettings,
      logger,
      desktopToken: input.desktopToken,
      serviceInstanceId: input.serviceInstanceId,
      templateDownload: input.templateDownload,
      ...(template
        ? {
            exportProject: (projectId: string) => projects.exportProject(projectId, template),
          }
        : {}),
      allowedOrigins: [],
      projects,
      projectService: projects,
      createDatabaseProject: projects.createDatabaseProject.bind(projects),
      resolveSchemaPage: projects.resolveSchemaPage,
      agentUsage: new AgentUsageService(usageRepository, () => projects.listProjects()),
      runtimeDiagnostics: diagnostics,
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
