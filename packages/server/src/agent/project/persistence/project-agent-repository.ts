import type { ProjectAgentRun } from '@origamix/shared';

export interface RunPage {
  limit?: number;
  before?: Pick<ProjectAgentRun, 'createdAt' | 'runId'>;
  runIds?: string[];
}
interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
}
export interface ConversationPage {
  limit?: number;
  after?: Pick<ConversationSummary, 'updatedAt' | 'id'>;
}
export interface ProjectAgentRepository {
  list(
    projectId: string,
    conversationId: string,
    options?: RunPage & { completedOnly?: boolean },
  ): Promise<ProjectAgentRun[]>;
  listPageStepIds(projectId: string, pageId: string): Promise<{ runId: string; stepId: string }[]>;
  listConversations(projectId: string, options?: ConversationPage): Promise<ConversationSummary[]>;
  get(projectId: string, runId: string): Promise<ProjectAgentRun | undefined>;
  insert(run: ProjectAgentRun): Promise<void>;
  finish(
    run: ProjectAgentRun,
    expected: Pick<ProjectAgentRun, 'status' | 'updatedAt'>,
  ): Promise<boolean>;
  recover(updatedAt: string): Promise<void>;
}
