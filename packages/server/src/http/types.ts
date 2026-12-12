import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DiagnosticLogger } from '../logging/logger';
import type { ModelProviderOption, ModelSettings } from '@origamix/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ProjectRepository } from '../projects/desktop/project-repository';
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

type Awaitable<T> = T | Promise<T>;
type ProjectQueries = Pick<ProjectRepository, 'getProject' | 'getPage'>;
type TreeQueries = {
  [K in 'listProjects' | 'listPages']: (...args: Parameters<ProjectRepository[K]>) => Awaitable<
    K extends 'listProjects'
      ? (Omit<ReturnType<ProjectRepository[K]>[number], 'path'> & {
          path?: string;
          navigation?: import('@origamix/shared').ProjectNavigationInfo;
        })[]
      : ReturnType<ProjectRepository[K]>
  >;
};
type ProjectCommands = Pick<
  ProjectService,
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
  renameProject: (
    projectId: string,
    name: string,
  ) => Promise<Omit<import('@origamix/shared').ProjectRecord, 'path'>>;
};

interface HttpServerServices {
  logger?: DiagnosticLogger;
  desktopToken: string;
  serviceInstanceId: string;
  modelSettings?: {
    get: () => {
      settings: ModelSettings;
      providers: readonly (ModelProviderOption & { hasApiKey: boolean })[];
    };
    save: (input: unknown) => Promise<{ hasApiKey: boolean }>;
  };
  projects: TreeQueries & Partial<ProjectQueries>;
  projectService: ProjectCommands & Partial<Pick<ProjectService, 'createProject' | 'openProject'>>;
  resolveSchemaPage?: (
    projectId: string,
    pageId: string,
  ) => import('../schema/schema-contracts').SchemaPageRef;
  allowedOrigins?: readonly string[];
  templateDownload?: TemplateDownload;
  projectAgent?: ReturnType<
    typeof import('../agent/project/project-agent-service').createProjectAgentService
  >;
  agent?: {
    conversations: Pick<AgentConversations, 'list' | 'history' | 'recentHistory'>;
    runs: Pick<AgentRunService, 'get'>;
    events: AgentEventBroker;
    service: Pick<AgentService, 'start' | 'cancel' | 'pageActivity'>;
  };
  agentUsage?: import('../agent/usage/agent-usage-service').AgentUsageService;
  runtimeDiagnostics?: RuntimeDiagnosticService;
}

export type HttpServerInput = HttpServerServices &
  (
    | { host: 'desktop'; projectApplyService?: ProjectApplyService }
    | {
        host: 'web';
        productionWeb?: ProductionWebBoundary;
        createDatabaseProject: import('../projects/web/web-project-service').WebProjectService['createDatabaseProject'];
        exportProject?: (projectId: string) => Promise<{ code: string; body: Buffer }>;
      }
  );

export type RouteInput<T> = {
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
