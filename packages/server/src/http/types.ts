import type { createApiCenter } from '../api-center/service';
import type { ServerExtensions, ExtensionRouter, WebAccess, RequestIdentity } from './extensions';
import type { withActor, Actor } from '../actor';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DiagnosticLogger } from '../logging/logger';
import type {
  ModelProviderOption,
  ModelSettings,
  PageRecord,
  ProjectWithPages,
  ProjectRecord,
  ProjectNavigationInfo,
} from '@origamix/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ProjectAgentService } from '../agent/project/project-agent-service';
import type { AgentUsageService } from '../agent/usage/agent-usage-service';
import type { SchemaPageRef } from '../schema/schema-contracts';
import type { WebProjectService } from '../projects/web/web-project-service';
import type { ProjectService } from '../projects/desktop/project-service';
import type { ProjectApplyService } from '../schema/project-apply-service';
import type { RuntimeDiagnosticService } from '../diagnostics/diagnostic-service';
import type { AgentConversations } from '../agent/persistence/contracts';
import type { AgentRunService } from '../agent/page/run-service';
import type { AgentEventBroker } from '../agent/events/event-broker';
import type { AgentService } from '../agent/page/agent-service';

export interface ProductionWebBoundary {
  setHeaders: (response: ServerResponse) => void;
  trustedOrigin: (request: IncomingMessage, api: boolean) => boolean;
  session: (request: IncomingMessage) => AbortSignal | undefined;
  close: () => void;
  serve: (request: IncomingMessage, response: ServerResponse) => void;
}

export interface TemplateDownload {
  version: string;
  body: Buffer;
  sha256: string;
}

type ProjectSummary = Omit<ProjectWithPages, 'path'> & {
  path?: string;
  navigation?: ProjectNavigationInfo;
  manifestMissing?: boolean;
};

type ProjectCommands = Pick<
  ProjectService,
  | 'apiCatalog'
  | 'getProjectApi'
  | 'reviewProjectApi'
  | 'updateProjectApi'
  | 'resolveAssets'
  | 'getSettings'
  | 'updateSettings'
  | 'getNavigation'
  | 'getStack'
  | 'deleteProject'
  | 'createPage'
  | 'renamePage'
  | 'duplicatePage'
  | 'checkPageDeletion'
  | 'deletePage'
> & {
  listProjects: () => Promise<ProjectSummary[]>;
  listPages: (projectId: string) => PageRecord[] | Promise<PageRecord[]>;
  renameProject: (projectId: string, name: string) => Promise<Omit<ProjectRecord, 'path'>>;
};

interface HttpServerServices {
  apiCenter?: ReturnType<typeof createApiCenter>;
  extensions?: ServerExtensions;
  logger?: DiagnosticLogger;
  desktopToken: string;
  serviceInstanceId: string;
  modelSettings?: {
    test: (input: unknown) => Promise<{ ok: boolean; models?: string[] }>;
    get: () => {
      settings: ModelSettings;
      providers: readonly (ModelProviderOption & { hasApiKey: boolean })[];
    };
    save: (input: unknown) => Promise<{ hasApiKey: boolean }>;
  };
  resolveSchemaPage: (projectId: string, pageId: string) => SchemaPageRef;
  allowedOrigins?: readonly string[];
  templateDownload?: TemplateDownload;
  projectAgent: Pick<
    ProjectAgentService,
    | 'start'
    | 'decide'
    | 'resume'
    | 'getRun'
    | 'cancel'
    | 'listConversations'
    | 'getConversation'
    | 'findPageTask'
    | 'withIdleProject'
    | 'shutdown'
  >;
  agent: {
    conversations: Pick<AgentConversations, 'list' | 'history' | 'recentHistory'>;
    runs: Pick<AgentRunService, 'get'>;
    events: AgentEventBroker;
    service: Pick<AgentService, 'start' | 'cancel' | 'pageActivity'>;
  };
  agentUsage: Pick<AgentUsageService, 'daily' | 'page'>;
  runtimeDiagnostics: Pick<RuntimeDiagnosticService, 'report' | 'getState'>;
}

export type HttpServerInput = HttpServerServices &
  (
    | {
        host: 'desktop';
        projectService: ProjectCommands &
          Pick<ProjectService, 'createProject' | 'openProject' | 'applyProjectApi'>;
        projectApplyService: Pick<ProjectApplyService, 'apply' | 'getState' | 'reloadFromProject'>;
      }
    | {
        host: 'web';
        transaction?: ExtensionRouter['transaction'];
        withActor?: typeof withActor;
        prepareModel?: (next: () => void) => Promise<void>;
        identity?: WebAccess['identity'];
        accessPolicy?: WebAccess['accessPolicy'];
        projectService: ProjectCommands;
        productionWeb?: ProductionWebBoundary;
        createDatabaseProject: WebProjectService['createDatabaseProject'];
        exportProject?: (projectId: string) => Promise<{ code: string; body: Buffer }>;
      }
  );

export type RouteInput<T> = {
  actor?: Actor;
  identity?: RequestIdentity;
  body: T;
  requestId: string;
};

export type RouteAdapter = <T>(
  handler: (request: RouteInput<T>) => Promise<unknown> | unknown,
  successStatus?: number,
) => (request: FastifyRequest, reply: FastifyReply) => Promise<void>;

export interface RouteRegistrationContext {
  server: FastifyInstance;
  input: HttpServerInput;
  route: RouteAdapter;
}
