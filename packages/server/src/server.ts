import { createApiCenter } from './api-center/service';
import { desktopApiStore } from './api-center/desktop-store';
import type { ServerExtensions } from './http/extensions';
import type { TemplateDownload } from './http/types';
import { withMaterialRoutes } from './http/material-routes';
import { localLibrary } from './materials/repository';
import { createProjectAgentTools } from './agent/project/steps/project-agent-tools';
import { sqliteProjectAgentRepository } from './agent/project/persistence/sqlite-project-agent-repository';
import { createProjectAgentService } from './agent/project/project-agent-service';
import { createProjectAgent } from './agent/project/planning/project-agent';
import { createLogger } from './logging/logger';
import type { DestinationStream } from 'pino';
import { createPageAgentRuntime } from './agent/page/page-agent-runtime';
import { desktopAgentUsage } from './agent/usage/agent-usage-repository';
import { AgentUsageService } from './agent/usage/agent-usage-service';
import { ApplicationDatabase } from './database/database';
import { ProjectRepository } from './projects/desktop/project-repository';
import { AgentRunRepository } from './agent/persistence/run-repository';
import { ConversationRepository } from './conversations/conversation-repository';
import { ConversationService } from './conversations/conversation-service';
import { createProjectApplyService, ProjectService } from './projects/desktop/project-service';
import { fileSchemaPageResolver, getWorkingSchemaState } from './schema/schema-service';
import { createHttpServer } from './http/server';
import { RuntimeDiagnosticCache } from './diagnostics/diagnostic-cache';
import { RuntimeDiagnosticService } from './diagnostics/diagnostic-service';
import { DEFAULT_AGENT_RUN_BUDGET } from './agent/model/run-budget';
import { openModelSettings } from './settings/model/service';
import { sqliteModelRepository } from './settings/model/repository';
import { parseModelEncryptionKey } from './settings/model/credentials';
import { AgentToolAuditRepository } from './agent/persistence/tool-audit-repository';
import { createServerLifecycle } from './hosts/server-lifecycle';

export const startServer = async (input: {
  extensions?: ServerExtensions;
  port?: number;
  logDestination?: DestinationStream;
  databasePath: string;
  templatePath: string;
  templateDownload?: TemplateDownload;
  desktopToken: string;
  serviceInstanceId: string;
  projectPath?: string;
  allowedOrigins?: readonly string[];
  modelEncryptionKey?: string;
  fallbackApiKey?: string;
}) => {
  const logger = createLogger('desktop', input.serviceInstanceId, input.logDestination);
  const port = input.port ?? 1029;
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new Error('后端端口必须为 0 到 65535 的整数');
  const database = (() => {
    try {
      return new ApplicationDatabase(input.databasePath);
    } catch (error) {
      logger.error({ event: 'server.start.failed', stage: 'database' });
      throw error;
    }
  })();
  let dispose: (() => Promise<void>) | undefined;
  try {
    const projects = new ProjectRepository(database);
    const conversations = new ConversationRepository(database);
    const usageRepository = desktopAgentUsage(database);
    const runs = new AgentRunRepository(database);
    const toolAudits = new AgentToolAuditRepository(database);
    const conversationService = new ConversationService(database, projects, conversations, runs);
    const resolveSchemaPage = fileSchemaPageResolver(projects);
    const getWorking = (projectId: string, pageId: string) =>
      getWorkingSchemaState(resolveSchemaPage(projectId, pageId));
    const runtimeDiagnostics = new RuntimeDiagnosticService(
      projects,
      new RuntimeDiagnosticCache(),
      getWorking,
    );
    const projectApplyService = createProjectApplyService(projects);
    const projectService = new ProjectService(
      projects,
      input.templatePath,
      projectApplyService,
      (projectId, pageId) => runtimeDiagnostics.clear(projectId, pageId),
      logger,
    );
    const modelSettings = await openModelSettings(sqliteModelRepository(database), {
      scope: 'local',
      encryptionKey: parseModelEncryptionKey(input.modelEncryptionKey),
      fallbackApiKey: input.fallbackApiKey,
    });
    const agent = createPageAgentRuntime({
      getProjectApi: projectService.getProjectApi,
      logger,
      projects,
      resolvePage: resolveSchemaPage,
      runs,
      conversations: conversationService,
      history: conversations,
      engine: modelSettings.getRunModel().engine,
      diagnostics: runtimeDiagnostics,
      budget: DEFAULT_AGENT_RUN_BUDGET,
      getRunModel: modelSettings.getRunModel,
      recordReportedUsage: usageRepository.record,
      audit: (event) => {
        toolAudits.append(event);
      },
    });
    const projectAgent = createProjectAgentService({
      captureModel: modelSettings.captureModel,
      authorize: projectService.getSettings,
      tools: createProjectAgentTools({
        getSettings: projectService.getSettings,
        checkPageDeletion: projectService.checkPageDeletion,
        deletePage: (projectId, pageId, hash) => projectService.deletePage(projectId, pageId, hash),
        createPage: (projectId, page, pageId) => projectService.createPage(projectId, page, pageId),
        resolvePage: resolveSchemaPage,
        pageAgent: agent.http.service,
        pageRuns: runs,
      }),
      repository: sqliteProjectAgentRepository(database),
      answer: createProjectAgent({
        getProjectApi: projectService.getProjectApi,
        getSettings: projectService.getSettings,
        getModel: async () => modelSettings.getRunModel(),
        budget: DEFAULT_AGENT_RUN_BUDGET,
      }),
      logger,
    });
    await projectAgent.recover();
    const server = createHttpServer({
      extensions: withMaterialRoutes(
        localLibrary(database),
        projectService,
        projectAgent.withIdleProject,
        input.extensions,
      ),
      desktopToken: input.desktopToken,
      serviceInstanceId: input.serviceInstanceId,
      allowedOrigins: input.allowedOrigins,
      templateDownload: input.templateDownload,
      host: 'desktop',
      apiCenter: createApiCenter(desktopApiStore(database, projectService)),
      modelSettings,
      logger,
      projectService,
      projectApplyService,
      agentUsage: new AgentUsageService(
        usageRepository,
        () => projects.listProjects(),
        ({ projectId, pageId }) => Boolean(projects.getPage(projectId, pageId)),
      ),
      runtimeDiagnostics,
      resolveSchemaPage,
      projectAgent,
      agent: agent.http,
    });
    const lifecycle = createServerLifecycle(server, {
      drainAgent: () => agent.http.service.shutdown(),
      closeStorage: () => database.close(),
      logger,
    });
    dispose = lifecycle.close;
    // Only an explicit host-side startup option grants access to an existing directory.
    if (input.projectPath) {
      projectService.registerGrant('startup-project', input.projectPath);
      await projectService.openProject({ directoryGrantId: 'startup-project' });
    }
    await agent.recover();
    const boundPort = await lifecycle.listen(port);
    logger.info({ event: 'server.started' });
    return {
      port: boundPort,
      registerGrant: (id: string, path: string) => projectService.registerGrant(id, path),
      close: lifecycle.close,
    };
  } catch (error) {
    logger.error({ event: 'server.start.failed', stage: 'startup' });
    if (dispose) await dispose();
    else database.close();
    throw error;
  }
};
