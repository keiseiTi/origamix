import {
  isProjectAgentConversationList,
  isProjectAgentRun,
  isProjectAgentRunList,
  type ProjectAgentDecision,
  type ProjectAgentResume,
  type ProjectAgentRun,
  type ProjectAgentStart,
} from '@origamix/shared';
import { type HttpClient, ApiRequestError } from './request';

const endpoint = '/projects/agent';
type ProjectConversations = { id: string; title: string; updatedAt: string }[];

export const createProjectAgentService = (client: HttpClient) => {
  const { readRequest, request } = client;
  const getRun = (projectId: string, runId: string, signal?: AbortSignal) =>
    readRequest(`${endpoint}/runs/get`, { projectId, runId }, isProjectAgentRun, signal);

  const projectAgentService = {
    getRun,
    findStartedRun: async (input: ProjectAgentStart, signal: AbortSignal) => {
      try {
        return await getRun(input.projectId, input.clientRequestId, signal);
      } catch (error) {
        if (error instanceof ApiRequestError && error.status === 404 && error.code < 500)
          return undefined;
        throw error;
      }
    },
    listConversations: (
      projectId: string,
      limit: number,
      signal: AbortSignal,
      after?: Pick<ProjectConversations[number], 'id' | 'updatedAt'>,
    ) =>
      readRequest(
        `${endpoint}/conversations/list`,
        { projectId, limit, after },
        isProjectAgentConversationList,
        signal,
      ),
    getConversation: (
      projectId: string,
      conversationId: string,
      selection:
        | {
            limit: number;
            before?: Pick<ProjectAgentRun, 'createdAt' | 'runId'>;
            includeRunning: boolean;
          }
        | { runIds: string[] },
      signal: AbortSignal,
    ) =>
      readRequest(
        `${endpoint}/conversations/get`,
        { projectId, conversationId, ...selection },
        isProjectAgentRunList,
        signal,
      ),
    start: (input: ProjectAgentStart, signal: AbortSignal) =>
      request(`${endpoint}/runs/start`, input, isProjectAgentRun, signal),
    resume: (input: ProjectAgentResume, signal?: AbortSignal) =>
      request(`${endpoint}/runs/resume`, input, isProjectAgentRun, signal),
    decide: (input: ProjectAgentDecision, signal?: AbortSignal) =>
      request(`${endpoint}/runs/decide`, input, isProjectAgentRun, signal),
    cancel: (projectId: string, runId: string) =>
      request(`${endpoint}/runs/cancel`, { projectId, runId }, isProjectAgentRun),
  };

  return { projectAgentService };
};
