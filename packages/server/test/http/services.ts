import { AgentEventBroker } from '@/agent/events/event-broker';
import { sqliteProjectAgentRepository } from '@/agent/project/persistence/sqlite-project-agent-repository';
import { createProjectAgentService } from '@/agent/project/project-agent-service';
import type { ApplicationDatabase } from '@/database/database';
import type { HttpServerInput } from '@/http/types';
import type { ProjectRepository } from '@/projects/desktop/project-repository';
import { fileSchemaPageResolver } from '@/schema/page-resolver';
import { ProjectApplyService } from '@/schema/project-apply-service';

const unexpected = (): never => {
  throw new Error('Unexpected HTTP fixture service call');
};

export const httpServices = (database: ApplicationDatabase) =>
  ({
    projectAgent: createProjectAgentService({
      repository: sqliteProjectAgentRepository(database),
      authorize: unexpected,
      answer: unexpected,
    }),
    agent: {
      conversations: { list: unexpected, history: unexpected, recentHistory: unexpected },
      runs: { get: unexpected },
      events: new AgentEventBroker(),
      service: { start: unexpected, cancel: unexpected, pageActivity: unexpected },
    },
    agentUsage: { daily: unexpected, page: unexpected },
    runtimeDiagnostics: { report: unexpected, getState: unexpected },
    resolveSchemaPage: unexpected,
  }) satisfies Pick<
    HttpServerInput,
    'projectAgent' | 'agent' | 'agentUsage' | 'runtimeDiagnostics' | 'resolveSchemaPage'
  >;

export const desktopServices = (database: ApplicationDatabase, projects: ProjectRepository) => ({
  ...httpServices(database),
  resolveSchemaPage: fileSchemaPageResolver(projects),
  projectApplyService: new ProjectApplyService(projects),
});
