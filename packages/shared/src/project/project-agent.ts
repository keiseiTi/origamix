import { ApplicationProposalSchema } from './application-proposal.ts';
import { Type, type Static } from '@sinclair/typebox';
import { CreatePageSchema } from '../page/page-api.ts';
import { ClarificationResultSchema } from '../agent/agent-outcome.ts';
import { Check } from '@sinclair/typebox/value';

const text = Type.String({ minLength: 1, maxLength: 4000 });
const strict = { additionalProperties: false };

const projectId = Type.String({ pattern: '^project_[A-Za-z0-9_-]+$', maxLength: 128 });
const id = Type.String({ pattern: '^[A-Za-z0-9_-]+$', minLength: 1, maxLength: 64 });
const pageId = Type.String({ pattern: '^page_[A-Za-z0-9_-]+$', maxLength: 128 });

// Submission and history queries
export const ProjectAgentStartSchema = Type.Object(
  {
    projectId,
    clientRequestId: id,
    reviewPlan: Type.Optional(Type.Boolean()),
    conversationId: Type.Optional(id),
    message: text,
  },
  strict,
);

const limit = Type.Optional(Type.Integer({ minimum: 1, maximum: 100 }));
const timestamp = Type.String({ minLength: 1, maxLength: 64 });
export const ProjectAgentHistorySchema = Type.Object(
  {
    projectId,
    limit,
    after: Type.Optional(Type.Object({ updatedAt: timestamp, id }, strict)),
  },
  strict,
);
export const ProjectAgentConversationQuerySchema = Type.Object(
  {
    projectId,
    conversationId: id,
    limit,
    includeRunning: Type.Optional(Type.Boolean()),
    before: Type.Optional(Type.Object({ createdAt: timestamp, runId: id }, strict)),
    runIds: Type.Optional(Type.Array(id, { minItems: 1, maxItems: 100, uniqueItems: true })),
  },
  strict,
);
export const ProjectAgentRunQuerySchema = Type.Object({ projectId, runId: id }, strict);

// Plan actions and page references
const pageTarget = Type.Union([
  Type.Object({ pageId }, strict),
  Type.Object({ createdBy: id }, strict),
]);
const newPage = Type.Object(
  {
    name: CreatePageSchema.properties.name,
    slug: Type.String({ ...CreatePageSchema.properties.slug, maxLength: 128 }),
  },
  strict,
);
const createPageAction = Type.Object(
  {
    kind: Type.Literal('create_page'),
    stepId: id,
    page: newPage,
  },
  strict,
);
const runPageAgentAction = Type.Object(
  {
    kind: Type.Literal('run_page_agent'),
    stepId: id,
    target: pageTarget,
    instruction: text,
    acceptance: Type.Array(text, { maxItems: 6 }),
  },
  strict,
);
const deletePageAction = Type.Object(
  { kind: Type.Literal('delete_page'), stepId: id, target: Type.Object({ pageId }, strict) },
  strict,
);
export const ProjectAgentPlanSchema = Type.Array(
  Type.Union([createPageAction, runPageAgentAction, deletePageAction]),
  { minItems: 1, maxItems: 8 },
);
export type ProjectAgentPlan = Static<typeof ProjectAgentPlanSchema>;
export const isProjectAgentPlan = (value: unknown): value is ProjectAgentPlan =>
  Check(ProjectAgentPlanSchema, value);

export const ProjectAgentResumeSchema = Type.Object(
  {
    projectId,
    runId: id,
    submissionId: id,
    expectedPageRunId: Type.Optional(id),
    skipStepId: Type.Optional(id),
    expectedUpdatedAt: Type.Optional(timestamp),
    pageId: Type.Optional(pageId),
    newPage: Type.Optional(newPage),
    optionId: Type.Optional(id),
    message: Type.Optional(text),
  },
  strict,
);
export type ProjectAgentResume = Static<typeof ProjectAgentResumeSchema>;

export const ProjectAgentDecisionSchema = Type.Object(
  {
    projectId,
    runId: id,
    operationId: id,
    decision: Type.Union([Type.Literal('approve'), Type.Literal('reject')]),
  },
  strict,
);
export type ProjectAgentDecision = Static<typeof ProjectAgentDecisionSchema>;

// Model output and clarification
export const ProjectAgentClarificationSchema = Type.Object(
  {
    question: text,
    candidatePageIds: Type.Optional(Type.Array(pageId, { maxItems: 20 })),
  },
  strict,
);

export const ProjectAgentResultSchema = Type.Object(
  {
    text,
    proposal: Type.Optional(ApplicationProposalSchema),
    clarification: Type.Optional(ProjectAgentClarificationSchema),
    actions: Type.Optional(
      Type.Array(
        Type.Union([
          Type.Object({ kind: Type.Literal('layout') }, strict),
          Type.Object(
            {
              kind: Type.Literal('page'),
              pageId,
            },
            strict,
          ),
        ]),
        { maxItems: 5 },
      ),
    ),
  },
  strict,
);

export type ProjectAgentResult = Static<typeof ProjectAgentResultSchema>;

export const isProjectAgentResult = (value: unknown): value is ProjectAgentResult =>
  Check(ProjectAgentResultSchema, value) && Boolean(value.text.trim());

export const ProjectAgentConfirmationSchema = Type.Object(
  {
    operationId: id,
    kind: Type.Literal('delete_page'),
    pageId,
    expiresAt: Type.String(),
    name: text,
    slug: text,
    projectName: text,
    manifestHash: Type.String(),
    decision: Type.Optional(Type.Union([Type.Literal('approve'), Type.Literal('reject')])),
  },
  strict,
);

// Durable execution records
export const ProjectAgentStepSchema = Type.Object(
  {
    stepId: id,
    kind: Type.Union([
      Type.Literal('create_page'),
      Type.Literal('run_page_agent'),
      Type.Literal('delete_page'),
    ]),
    status: Type.Union([
      Type.Literal('pending'),
      Type.Literal('skipped'),
      Type.Literal('running'),
      Type.Literal('completed'),
      Type.Literal('failed'),
      Type.Literal('awaiting_clarification'),
      Type.Literal('awaiting_confirmation'),
    ]),
    dependsOn: Type.Array(id),
    action: Type.Optional(Type.Union([createPageAction, runPageAgentAction, deletePageAction])),
    attempt: Type.Optional(Type.Integer({ minimum: 0 })),
    retryFresh: Type.Optional(Type.Boolean()),
    message: Type.Optional(Type.String()),
    errorCode: Type.Optional(Type.String()),
    response: Type.Optional(
      Type.Object(
        {
          submissionId: id,
          runId: id,
          optionId: Type.Optional(id),
          message: Type.Optional(text),
        },
        strict,
      ),
    ),
    receipt: Type.Optional(
      Type.Object(
        {
          pageId,
          pageRunId: Type.Optional(id),
          pageConversationId: Type.Optional(id),
          pageClarification: Type.Optional(ClarificationResultSchema),
          saveState: Type.Optional(
            Type.Union([Type.Literal('draft'), Type.Literal('saved'), Type.Literal('review')]),
          ),
          operationCount: Type.Optional(Type.Integer({ minimum: 0 })),
          workingVersion: Type.Optional(Type.Integer({ minimum: 0 })),
          workingHash: Type.Optional(Type.String()),
        },
        strict,
      ),
    ),
    clarification: Type.Optional(ProjectAgentClarificationSchema),
    confirmation: Type.Optional(ProjectAgentConfirmationSchema),
  },
  strict,
);

const tokenCount = Type.Integer({ minimum: 0 });
const usageEntry = Type.Object(
  {
    modelRef: Type.String({ maxLength: 256 }),
    source: Type.Union([
      Type.Literal('configured'),
      Type.Literal('environment'),
      Type.Literal('injected'),
      Type.Literal('page'),
    ]),
    pageRunId: Type.Optional(id),
    stepId: Type.Optional(id),
    inputTokens: tokenCount,
    outputTokens: tokenCount,
    modelCalls: tokenCount,
    durationMs: tokenCount,
  },
  strict,
);

export const ProjectAgentRunSchema = Type.Object(
  {
    runId: id,
    projectId,
    conversationId: id,
    message: text,
    status: Type.Union([
      Type.Literal('running'),
      Type.Literal('completed'),
      Type.Literal('failed'),
      Type.Literal('cancelled'),
      Type.Literal('interrupted'),
      Type.Literal('awaiting_confirmation'),
      Type.Literal('awaiting_clarification'),
    ]),
    result: Type.Optional(ProjectAgentResultSchema),
    error: Type.Optional(Type.String()),
    steps: Type.Array(ProjectAgentStepSchema),
    usage: Type.Optional(Type.Array(usageEntry)),
    planReview: Type.Optional(
      Type.Object(
        {
          operationId: id,
          decision: Type.Optional(Type.Union([Type.Literal('approve'), Type.Literal('reject')])),
        },
        strict,
      ),
    ),
    clarificationResponse: Type.Optional(
      Type.Object(
        { submissionId: id, pageId: Type.Optional(pageId), message: Type.Optional(text) },
        strict,
      ),
    ),
    resumeRequests: Type.Optional(
      Type.Array(Type.Object({ id, hash: Type.String() }, strict), { maxItems: 100 }),
    ),
    createdAt: Type.String(),
    updatedAt: Type.String(),
  },
  strict,
);

export const ProjectAgentConversationListSchema = Type.Array(
  Type.Object(
    {
      id,
      title: text,
      updatedAt: Type.String(),
    },
    strict,
  ),
);

const projectAgentRunsSchema = Type.Array(ProjectAgentRunSchema);

export type ProjectAgentStart = Static<typeof ProjectAgentStartSchema>;
export type ProjectAgentRun = Static<typeof ProjectAgentRunSchema>;

export const isProjectAgentRun = (value: unknown): value is ProjectAgentRun =>
  Check(ProjectAgentRunSchema, value);
export const isProjectAgentRunList = (value: unknown): value is ProjectAgentRun[] =>
  Check(projectAgentRunsSchema, value);
export const isProjectAgentConversationList = (
  value: unknown,
): value is Static<typeof ProjectAgentConversationListSchema> =>
  Check(ProjectAgentConversationListSchema, value);
