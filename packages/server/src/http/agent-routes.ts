import {
  CancelAgentRunRequestSchema,
  ClarificationResultSchema,
  type AgentRun,
  CreateAgentRunRequestSchema,
  ConversationIdSchema,
} from '@origamix/shared';
import { Value } from '@sinclair/typebox/value';
import { Type, type Static } from '@sinclair/typebox';

import { PageScopeSchema, ProjectIdSchema } from './body-schemas';
import type { AgentRunRecord } from '../agent/persistence/contracts';
import { getAgentChange, undoAgentChange } from '../schema/schema-service';
import { conflict, notFound } from '../errors';
import { registerAgentEventRoutes } from './agent-event-routes';
import type { RouteRegistrationContext } from './types';

const publicRun = (run: AgentRunRecord): AgentRun => ({
  version: '1',
  runId: run.id,
  projectId: run.projectId,
  pageId: run.pageId,
  conversationId: run.conversationId,
  userMessageId: run.userMessageId,
  requestId: run.clientRequestId,
  baseWorkingVersion: run.baseWorkingVersion,
  runKind: run.runKind,
  status: run.status,
  budget: run.budget,
  modelRef: run.modelRef,
  promptVersion: run.promptVersion,
  policyVersion: run.policyVersion,
  toolsetVersion: run.toolsetVersion,
  materialManifestVersion: run.materialManifestVersion,
  ...(run.outcome ? { outcome: run.outcome } : {}),
  ...(run.outcome === 'needs_clarification' &&
  run.outcomeJson &&
  Value.Check(ClarificationResultSchema, run.outcomeJson)
    ? { clarification: run.outcomeJson as AgentRun['clarification'] }
    : {}),
  repairAttempts: run.repairAttempts,
  ...(run.resultWorkingVersion ? { resultWorkingVersion: run.resultWorkingVersion } : {}),
  ...(run.resultWorkingHash ? { resultWorkingHash: run.resultWorkingHash } : {}),
  ...(run.retryOfRunId ? { retryOfRunId: run.retryOfRunId } : {}),
  ...(run.errorCode ? { errorCode: run.errorCode } : {}),
  createdAt: run.createdAt,
  updatedAt: run.updatedAt,
});

export const registerAgentRoutes = ({ server, input, route }: RouteRegistrationContext): void => {
  const agent = input.agent;
  const requireOwnedRun = async (projectId: string, runId: string): Promise<AgentRunRecord> => {
    const run = await agent.runs.get(runId);
    if (run.projectId !== projectId || !run.pageId) throw notFound('Agent Run 不存在');
    if (input.host === 'web') await input.projectService.getSettings(projectId);
    return run;
  };

  const ConversationListBodySchema = Type.Object(
    {
      ...PageScopeSchema.properties,
      offset: Type.Optional(Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER - 50 })),
    },
    { additionalProperties: false },
  );
  const MessageListBodySchema = Type.Object(
    {
      ...PageScopeSchema.properties,
      conversationId: ConversationIdSchema,
      afterSequence: Type.Optional(Type.Integer({ minimum: -1, maximum: Number.MAX_SAFE_INTEGER })),
      beforeSequence: Type.Optional(Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER })),
    },
    { additionalProperties: false, not: { required: ['afterSequence', 'beforeSequence'] } },
  );
  const RunScopeSchema = Type.Object(
    { projectId: ProjectIdSchema, runId: Type.String({ pattern: '^run_[A-Za-z0-9_-]+$' }) },
    { additionalProperties: false },
  );
  const ChangeScope = Type.Object(
    {
      ...PageScopeSchema.properties,
      runId: RunScopeSchema.properties.runId,
      conversationId: ConversationIdSchema,
    },
    { additionalProperties: false },
  );
  const UndoScope = Type.Object(
    { ...ChangeScope.properties, expectedWorkingVersion: Type.Integer({ minimum: 1 }) },
    { additionalProperties: false },
  );
  const resolvePage = input.resolveSchemaPage;
  const changeTarget = async (body: Static<typeof ChangeScope>) => {
    const run = await requireOwnedRun(body.projectId, body.runId);
    if (run.pageId !== body.pageId || run.conversationId !== body.conversationId)
      throw notFound('运行不属于当前页面会话');
    return { page: resolvePage(body.projectId, body.pageId), run };
  };
  server.post(
    '/api/v1/agent/changes/get',
    { schema: { body: ChangeScope } },
    route<Static<typeof ChangeScope>>(async ({ body }) => {
      const { page, run } = await changeTarget(body);
      return { ...(await getAgentChange(page, run)), workingVersion: run.resultWorkingVersion };
    }),
  );
  server.post(
    '/api/v1/agent/changes/undo',
    { schema: { body: UndoScope } },
    route<Static<typeof UndoScope>>(async ({ body }) => {
      const { page, run } = await changeTarget(body);
      const activity = await agent.service.pageActivity(body.projectId, body.pageId);
      if (activity.activeRun || activity.collaboratorActive) throw conflict('请等待页面任务完成');
      return undoAgentChange(page, run, body.expectedWorkingVersion);
    }),
  );
  const CancelRunBodySchema = Type.Object(
    { ...RunScopeSchema.properties, ...CancelAgentRunRequestSchema.properties },
    { additionalProperties: false },
  );

  server.post(
    '/api/v1/agent/pages/activity',
    { schema: { body: PageScopeSchema } },
    route<Static<typeof PageScopeSchema>>(async ({ body }) => ({
      version: '1',
      ...(await agent.service.pageActivity(body.projectId, body.pageId)),
    })),
  );
  server.post(
    '/api/v1/agent/conversations/list',
    { schema: { body: ConversationListBodySchema } },
    route<Static<typeof ConversationListBodySchema>>(async ({ body }) => {
      const offset = body.offset ?? 0;
      const items = await agent.conversations.list(body.projectId, body.pageId, 51, offset);
      return {
        version: '1',
        ...(items.length > 50 ? { nextOffset: offset + 50 } : {}),
        conversations: items.slice(0, 50).map((item) => ({
          version: '1',
          conversationId: item.id,
          projectId: item.projectId,
          pageId: item.pageId,
          title: item.title,
          status: item.status === 'archived' ? ('archived' as const) : ('active' as const),
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
        })),
      };
    }),
  );
  server.post(
    '/api/v1/agent/messages/list',
    { schema: { body: MessageListBodySchema } },
    route<Static<typeof MessageListBodySchema>>(async ({ body }) => {
      const { projectId, pageId, conversationId, afterSequence, beforeSequence } = body;
      const limit = 50;
      const recent = afterSequence === undefined;
      const items = recent
        ? await agent.conversations.recentHistory(
            projectId,
            pageId,
            conversationId,
            limit + 1,
            beforeSequence,
          )
        : await agent.conversations.history(
            projectId,
            pageId,
            conversationId,
            afterSequence,
            limit + 1,
          );
      const messages = recent ? items.slice(-limit) : items.slice(0, limit);
      return {
        version: '1',
        hasMore: items.length > limit,
        messages: messages.map(
          ({ version, messageId, conversationId, runId, role, content, sequence, createdAt }) => ({
            version,
            messageId,
            conversationId,
            ...(runId ? { runId } : {}),
            role,
            content,
            sequence,
            createdAt,
          }),
        ),
      };
    }),
  );
  server.post(
    `/api/v1/agent/runs/create`,
    { config: { usesModel: true }, schema: { body: CreateAgentRunRequestSchema } },
    route<Static<typeof CreateAgentRunRequestSchema>>(async (request) => {
      const started = await agent.service.start(request.body, request.requestId);
      return {
        version: '1',
        runId: started.run.id,
        run: publicRun(started.run),
        conversationId: started.conversationId,
        userMessageId: started.userMessageId,
        runKind: started.run.runKind,
        status: started.run.status,
      };
    }, 202),
  );
  server.post(
    `/api/v1/agent/runs/get`,
    { schema: { body: RunScopeSchema } },
    route<Static<typeof RunScopeSchema>>(async (request) => {
      const child = await requireOwnedRun(request.body.projectId, request.body.runId);
      const projectTask = await input.projectAgent.findPageTask(child);
      return {
        version: '1',
        run: { ...publicRun(child), ...(projectTask ? { projectTask } : {}) },
      };
    }),
  );
  server.post(
    `/api/v1/agent/runs/cancel`,
    { schema: { body: CancelRunBodySchema } },
    route<Static<typeof CancelRunBodySchema>>(async (request) => {
      const run = await requireOwnedRun(request.body.projectId, request.body.runId);
      const cancelled = await agent.service.cancel(run.id, request.body.requestId);
      return {
        version: '1',
        runId: run.id,
        status:
          cancelled.status === 'committing' || agent.events.isTerminalStatus(cancelled.status)
            ? cancelled.status
            : ('cancelling' as const),
      };
    }),
  );
  registerAgentEventRoutes(server, agent.events, requireOwnedRun, input.logger);
};
