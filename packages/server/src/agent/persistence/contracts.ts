import type {
  ProjectRecord,
  AgentRunKind,
  AgentRunStatus,
  GetPageAgentActivityResponse,
  MessageContent,
  PageAgentOutcome,
  RunBudget,
} from '@origamix/shared';
import type {
  ConversationRecord,
  StoredMessage,
} from '../../conversations/conversation-repository';
import type { ProjectRepository } from '../../projects/desktop/project-repository';
import type { SchemaPageRef } from '../../schema/schema-contracts';

type AwaitableMethods<T> = {
  [K in keyof T]: T[K] extends (...args: infer Args) => infer Result
    ? (...args: Args) => Result | Promise<Result>
    : never;
};

export interface AgentRunRecord {
  id: string;
  projectId: string;
  pageId: string;
  conversationId: string;
  userMessageId: string;
  clientRequestId: string;
  newConversation?: true;
  baseWorkingVersion: number;
  resultWorkingVersion?: number;
  resultWorkingHash?: string;
  modelRef: string;
  runKind: AgentRunKind;
  outcome?: PageAgentOutcome;
  outcomeJson?: unknown;
  repairAttempts: number;
  operationCount?: number;
  operationDigest?: string;
  status: AgentRunStatus;
  budget: RunBudget;
  promptVersion: string;
  policyVersion: string;
  toolsetVersion: string;
  materialManifestVersion: string;
  retryOfRunId?: string;
  inputTokens: number;
  outputTokens: number;
  modelCalls: number;
  toolCalls: number;
  durationMs?: number;
  errorCode?: string;
  errorMessage?: string;
  failureStage?: string;
  recoveredCommit: boolean;
  createdAt: string;
  updatedAt: string;
  finishedAt?: string;
}

export type PageAgentActivity = Omit<GetPageAgentActivityResponse, 'version'>;

export const terminalStatuses = [
  'completed',
  'failed',
  'cancelled',
  'interrupted',
] as const satisfies readonly AgentRunStatus[];
export type TerminalRunStatus = (typeof terminalStatuses)[number];
const terminalSet = new Set<AgentRunStatus>(terminalStatuses);
export const isTerminalRunStatus = (status: AgentRunStatus): status is TerminalRunStatus =>
  terminalSet.has(status);

export type AgentRunTransition = {
  resultWorkingVersion?: number;
  resultWorkingHash?: string;
  errorCode?: string;
  errorMessage?: string;
  durationMs?: number;
  outcome?: PageAgentOutcome;
  outcomeJson?: unknown;
  repairAttempts?: number;
  operationCount?: number;
  operationDigest?: string;
  failureStage?: string;
  recoveredCommit?: boolean;
};
export type AgentRunStatusPatch = AgentRunTransition & {
  status: AgentRunStatus;
  updatedAt: string;
  finishedAt?: string;
};
export type AgentRunMetrics = {
  inputTokens: number;
  outputTokens: number;
  modelCalls: number;
  toolCalls: number;
  durationMs: number;
};

type Awaitable<T> = T | Promise<T>;

export interface AgentRunStore {
  loadWorkspace(runId: string): Awaitable<string | undefined>;
  saveWorkspace(runId: string, document: string): Awaitable<void>;
  removeWorkspace(runId: string): Awaitable<void>;
  get(id: string): Awaitable<AgentRunRecord | undefined>;
  findByClientRequest(
    projectId: string,
    pageId: string | undefined,
    requestId: string,
  ): Awaitable<AgentRunRecord | undefined>;
  listActive(): Awaitable<AgentRunRecord[]>;
  listRecoverable(): Awaitable<AgentRunRecord[]>;
  pageActivity(projectId: string, pageId: string): Awaitable<PageAgentActivity>;
  updateStatus(
    id: string,
    expected: readonly AgentRunStatus[],
    patch: AgentRunStatusPatch,
  ): Awaitable<boolean>;
  updateMetrics(id: string, metrics: AgentRunMetrics): Awaitable<boolean>;
}

export interface StartConversationRunInput {
  projectId: string;
  pageId: string;
  conversationId?: string;
  clientRequestId: string;
  baseWorkingVersion: number;
  content: MessageContent;
  modelRef: string;
  runKind: AgentRunKind;
  budget: RunBudget;
  promptVersion: string;
  policyVersion: string;
  toolsetVersion: string;
  materialManifestVersion: string;
  retryOfRunId?: string;
}

export interface AgentConversations {
  startRun(input: StartConversationRunInput): Awaitable<{
    conversation: ConversationRecord;
    message: StoredMessage;
    run: AgentRunRecord;
    created: boolean;
  }>;
  list(
    projectId: string,
    pageId: string | undefined,
    limit?: number,
    offset?: number,
  ): Awaitable<ConversationRecord[]>;
  history(
    projectId: string,
    pageId: string | undefined,
    conversationId: string,
    afterSequence?: number,
    limit?: number,
  ): Awaitable<StoredMessage[]>;
  recentHistory(
    projectId: string,
    pageId: string | undefined,
    conversationId: string,
    limit?: number,
    beforeSequence?: number,
  ): Awaitable<StoredMessage[]>;
  finishAssistant(runId: string, content: MessageContent): Awaitable<StoredMessage>;
  failAssistant(
    runId: string,
    content: MessageContent,
    errorCode: string,
  ): Awaitable<StoredMessage>;
}

export type AgentProjects = AwaitableMethods<Pick<ProjectRepository, 'getPage'>> & {
  getProject(
    projectId: string,
  ): Awaitable<ProjectRecord | (Omit<ProjectRecord, 'path'> & { activityKey: string }) | undefined>;
  hasPage?: (projectId: string, pageId: string) => boolean | Promise<boolean>;
};

export type AgentSchemaPage = (projectId: string, pageId: string) => SchemaPageRef;
