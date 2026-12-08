import { Type, type Static } from '@sinclair/typebox';
import { CreatePageSchema } from '../page/page-api.ts';
import { ClarificationResultSchema } from '../agent/agent-outcome.ts';
import { Check } from '@sinclair/typebox/value';

const text = Type.String({ minLength: 1, maxLength: 4000 });
const strict = { additionalProperties: false };

const projectId = Type.String({ pattern: '^project_[A-Za-z0-9_-]+$', maxLength: 128 });
const id = Type.String({ pattern: '^[A-Za-z0-9_-]+$', minLength: 1, maxLength: 64 });
const pageId = Type.String({ pattern: '^page_[A-Za-z0-9_-]+$', maxLength: 128 });

export const ProjectAssistantStartSchema = Type.Object(
  {
    projectId,
    clientRequestId: id,
    conversationId: Type.Optional(id),
    message: text,
  },
  strict,
);

export const ProjectAssistantConversationQuerySchema = Type.Object(
  { projectId, conversationId: id },
  strict,
);
export const ProjectAssistantRunQuerySchema = Type.Object({ projectId, runId: id }, strict);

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
export const ProjectAssistantPlanSchema = Type.Array(
  Type.Union([createPageAction, runPageAgentAction, deletePageAction]),
  { minItems: 1, maxItems: 8 },
);
export type ProjectAssistantPlan = Static<typeof ProjectAssistantPlanSchema>;
export const isProjectAssistantPlan = (value: unknown): value is ProjectAssistantPlan =>
  Check(ProjectAssistantPlanSchema, value);

export const ProjectAssistantClarificationSchema = Type.Object(
  {
    question: text,
    candidatePageIds: Type.Optional(Type.Array(pageId, { maxItems: 20 })),
  },
  strict,
);

export const ProjectAssistantResultSchema = Type.Object(
  {
    text,
    clarification: Type.Optional(ProjectAssistantClarificationSchema),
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

export type ProjectAssistantResult = Static<typeof ProjectAssistantResultSchema>;

export const isProjectAssistantResult = (value: unknown): value is ProjectAssistantResult =>
  Check(ProjectAssistantResultSchema, value) && Boolean(value.text.trim());

export const ProjectAssistantConfirmationSchema = Type.Object(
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

export const ProjectAssistantStepSchema = Type.Object(
  {
    stepId: id,
    kind: Type.Union([
      Type.Literal('create_page'),
      Type.Literal('run_page_agent'),
      Type.Literal('delete_page'),
    ]),
    status: Type.Union([
      Type.Literal('pending'),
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
          workingVersion: Type.Optional(Type.Integer({ minimum: 0 })),
          workingHash: Type.Optional(Type.String()),
        },
        strict,
      ),
    ),
    clarification: Type.Optional(ProjectAssistantClarificationSchema),
    confirmation: Type.Optional(ProjectAssistantConfirmationSchema),
  },
  strict,
);

export const ProjectAssistantRunSchema = Type.Object(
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
    result: Type.Optional(ProjectAssistantResultSchema),
    error: Type.Optional(Type.String()),
    steps: Type.Array(ProjectAssistantStepSchema),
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

export const ProjectAssistantConversationListSchema = Type.Array(
  Type.Object(
    {
      id,
      title: text,
      updatedAt: Type.String(),
    },
    strict,
  ),
);

const projectAssistantRunsSchema = Type.Array(ProjectAssistantRunSchema);

export type ProjectAssistantStart = Static<typeof ProjectAssistantStartSchema>;
export type ProjectAssistantRun = Static<typeof ProjectAssistantRunSchema>;

export const isProjectAssistantRun = (value: unknown): value is ProjectAssistantRun =>
  Check(ProjectAssistantRunSchema, value);
export const isProjectAssistantRunList = (value: unknown): value is ProjectAssistantRun[] =>
  Check(projectAssistantRunsSchema, value);
export const isProjectAssistantConversationList = (
  value: unknown,
): value is Static<typeof ProjectAssistantConversationListSchema> =>
  Check(ProjectAssistantConversationListSchema, value);

export const ProjectAssistantResumeSchema = Type.Object(
  {
    projectId,
    runId: id,
    submissionId: id,
    pageId: Type.Optional(pageId),
    newPage: Type.Optional(newPage),
    optionId: Type.Optional(id),
    message: Type.Optional(text),
  },
  strict,
);
export type ProjectAssistantResume = Static<typeof ProjectAssistantResumeSchema>;

export const ProjectAssistantDecisionSchema = Type.Object(
  {
    projectId,
    runId: id,
    operationId: id,
    decision: Type.Union([Type.Literal('approve'), Type.Literal('reject')]),
  },
  strict,
);
export type ProjectAssistantDecision = Static<typeof ProjectAssistantDecisionSchema>;
