import { projectApiTools } from '../tools/project-api';
import { createComponentDraftTool, type ComponentDraftProvider } from '../tools/component-draft';
import { createPageSubmissionTools } from '../tools/page-preflight';
import type { DiagnosticLogger } from '../../logging/logger';
import { AgentService } from './agent-service';
import { ContextAssembler } from '../context/context-assembler';
import { AgentEventBroker } from '../events/event-broker';
import type { AgentEngine } from '../model/agent-engine';
import type {
  AgentConversations,
  AgentProjects,
  AgentRunStore,
  AgentSchemaPage,
} from '../persistence/contracts';
import { PiAgentEngine } from '../model/pi-agent-engine';
import { customProvider, scopedFetch, type CustomRecord } from '../../settings/model/custom';
import { createPiModels } from '../model/pi-runtime';
import { ProductDocsProvider } from '../context/product-docs-provider';
import { progressPayload } from '../events/progress';
import { recoverAgentRunsOnStartup } from './run-recovery';
import { RunExecutor, type RunExecutorDependencies } from './run-executor';
import { AgentRunService } from './run-service';
import { createCompletePageRunTool } from '../tools/complete-page-run';
import { createDomainAgentTools } from '../tools/domain-tools';
import { createAgentElementIds } from '../tools/element-ids';
import { createReadOnlyAgentTools } from '../tools/read-only-tools';
import { createDefaultAgentToolEntries } from '../tools/registry';
import { createValidatePageOperationsTool } from '../tools/validate-page-operations';
import { getWorkingSchemaState } from '../../schema/schema-service';
import { loadProjectMaterials } from '../../projects/desktop/load-project-materials';
import type { RuntimeDiagnosticService } from '../../diagnostics/diagnostic-service';

export const createPageAgentEngine = (
  getCredential?: (provider: string) => Promise<string | undefined>,
  custom?: CustomRecord,
) => {
  const pi = createPiModels();
  if (custom && !custom.pending) pi.models.setProvider(customProvider(custom));
  return new PiAgentEngine({
    resolveModel: (provider, model) => pi.models.getModel(provider, model),
    stream: (model, context, options) =>
      pi.models.streamSimple(
        model,
        context,
        custom
          ? { ...options, fetch: scopedFetch(custom.custom), reasoning: 'medium', transport: 'sse' }
          : options,
      ),
    getCredential: async (provider) => getCredential?.(provider),
  });
};

export const createPageAgentRuntime = (input: {
  getProjectApi?: RunExecutorDependencies['getProjectApi'];
  componentDraft?: ComponentDraftProvider;
  logger?: DiagnosticLogger;
  projects: AgentProjects;
  resolvePage: AgentSchemaPage;
  runs: AgentRunStore;
  conversations: AgentConversations;
  history: ConstructorParameters<typeof ContextAssembler>[0];
  diagnostics: RuntimeDiagnosticService;
  engine: AgentEngine;
  budget: NonNullable<ConstructorParameters<typeof AgentService>[0]['budget']>;
  getRunModel?: ConstructorParameters<typeof AgentService>[0]['getRunModel'];
  loadMaterials?: typeof loadProjectMaterials;
  recordReportedUsage: RunExecutorDependencies['recordReportedUsage'];
  audit: NonNullable<RunExecutorDependencies['audit']>;
}) => {
  const { projects, resolvePage, runs, conversations, diagnostics, logger } = input;
  const loadMaterials = input.loadMaterials ?? loadProjectMaterials;
  const runService = new AgentRunService(runs);
  const events = new AgentEventBroker();
  runService.setTransitionListener((run) => {
    if (run.finishedAt) {
      const level =
        run.status === 'failed' ? 'error' : run.status === 'interrupted' ? 'warn' : 'info';
      logger?.[level]({
        event: 'agent.run.finished',
        runId: run.id,
        status: run.status,
        failureStage: run.failureStage,
        errorCode: run.errorCode,
        durationMs: Date.parse(run.finishedAt) - Date.parse(run.createdAt),
      });
    }
    const payload = progressPayload(run.status);
    if (payload)
      events.publish({
        type: 'run.progress',
        runId: run.id,
        pageId: run.pageId,
        projectId: run.projectId,
        requestId: run.clientRequestId,
        payload,
      });
  });
  const docs = new ProductDocsProvider();
  const context = new ContextAssembler(input.history, docs);
  const executor = new RunExecutor({
    getProjectApi: input.getProjectApi,
    projects,
    resolvePage,
    runs,
    conversations,
    runService,
    context,
    engine: input.engine,
    recordReportedUsage: input.recordReportedUsage,
    recordModelUsage: (runId, requestIndex, metrics) => {
      logger?.info({ ...metrics, event: 'agent.model_usage', runId, requestIndex });
    },
    createTools: (scope, readSnapshot, workspace) => {
      const ids = createAgentElementIds();
      const terminal = {
        projects,
        resolvePage,
        loadMaterials,
        runs,
        runService,
        logger,
        workspace,
      };
      const complete = createCompletePageRunTool(terminal, scope, ids);
      return createDefaultAgentToolEntries([
        workspace.tool(ids),
        ...(scope.apiBaseline ? projectApiTools(scope.apiBaseline) : []),
        createComponentDraftTool(input.componentDraft, scope, (description, draftId, signal) => {
          const pause = createCompletePageRunTool(
            {
              ...terminal,
              componentRequest: { description, ...(draftId ? { draftId } : {}) },
            },
            scope,
            ids,
          );
          return pause.execute(
            {
              outcome: 'needs_clarification',
              question:
                '需要补充业务组件。请确认组件需求并安装，或导入物料后回复组件名称和版本。\n' +
                description.slice(0, 1800),
            },
            signal,
          );
        }),
        ...createReadOnlyAgentTools(
          {
            runId: scope.runId,
            projectId: scope.projectId,
            pageId: scope.pageId,
            workingVersion: scope.baseWorkingVersion,
            workspaceVersion: () => workspace.current.version,
          },
          readSnapshot,
          ids,
        ),
        ...createDomainAgentTools(scope, { projects, docs, diagnostics }),
        ...createPageSubmissionTools(
          scope.runId,
          createValidatePageOperationsTool(projects, scope, ids, resolvePage),
          complete,
          logger,
          () => workspace.current.version,
        ),
      ]);
    },
    audit: async (audit) => {
      await input.audit(audit);
      const run = await runs.get(audit.runId);
      if (run)
        events.publish({
          type: 'tool.activity',
          runId: run.id,
          pageId: run.pageId,
          projectId: run.projectId,
          requestId: run.clientRequestId,
          payload: {
            toolName: audit.toolName,
            phase: audit.phase,
            ...(audit.safeErrorCode ? { safeErrorCode: audit.safeErrorCode } : {}),
          },
        });
    },
  });
  const service = new AgentService({
    logger,
    projects,
    runs,
    conversations,
    runService,
    events,
    executor,
    budget: input.budget,
    getCurrentState: (projectId, pageId) => getWorkingSchemaState(resolvePage(projectId, pageId)),
    getRunModel: input.getRunModel,
  });
  return {
    http: { conversations, runs: runService, events, service },
    recover: () => recoverAgentRunsOnStartup(runs, projects, conversations, resolvePage, logger),
  };
};
