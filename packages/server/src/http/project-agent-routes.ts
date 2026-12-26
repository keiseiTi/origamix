import type { Static } from '@sinclair/typebox';
import {
  ProjectAgentStartSchema,
  ProjectAgentRunQuerySchema,
  ProjectAgentResumeSchema,
  ProjectAgentDecisionSchema,
  ProjectAgentHistorySchema,
  ProjectAgentConversationQuerySchema,
} from '@origamix/shared';
import type { RouteRegistrationContext } from './types';

export const registerProjectAgentRoutes = ({
  server,
  input,
  route,
}: RouteRegistrationContext): void => {
  const { projectAgent } = input;
  server.post(
    '/api/v1/projects/agent/runs/start',
    { config: { usesModel: true }, schema: { body: ProjectAgentStartSchema } },
    route<Static<typeof ProjectAgentStartSchema>>(({ body }) => projectAgent.start(body)),
  );
  server.post(
    '/api/v1/projects/agent/runs/decide',
    { config: { usesModel: true }, schema: { body: ProjectAgentDecisionSchema } },
    route<Static<typeof ProjectAgentDecisionSchema>>(({ body }) => projectAgent.decide(body)),
  );
  server.post(
    '/api/v1/projects/agent/runs/resume',
    { config: { usesModel: true }, schema: { body: ProjectAgentResumeSchema } },
    route<Static<typeof ProjectAgentResumeSchema>>(({ body }) => projectAgent.resume(body)),
  );
  server.post(
    '/api/v1/projects/agent/runs/get',
    { schema: { body: ProjectAgentRunQuerySchema } },
    route<Static<typeof ProjectAgentRunQuerySchema>>(({ body }) =>
      projectAgent.getRun(body.projectId, body.runId),
    ),
  );
  server.post(
    '/api/v1/projects/agent/runs/cancel',
    { schema: { body: ProjectAgentRunQuerySchema } },
    route<Static<typeof ProjectAgentRunQuerySchema>>(({ body }) =>
      projectAgent.cancel(body.projectId, body.runId),
    ),
  );
  server.post(
    '/api/v1/projects/agent/conversations/list',
    { schema: { body: ProjectAgentHistorySchema } },
    route<Static<typeof ProjectAgentHistorySchema>>(({ body }) =>
      projectAgent.listConversations(body.projectId, body),
    ),
  );
  server.post(
    '/api/v1/projects/agent/conversations/get',
    { schema: { body: ProjectAgentConversationQuerySchema } },
    route<Static<typeof ProjectAgentConversationQuerySchema>>(({ body }) =>
      projectAgent.getConversation(body.projectId, body.conversationId, {
        limit: body.limit,
        before: body.before,
        runIds: body.runIds,
        includeRunning: body.includeRunning,
      }),
    ),
  );
};
