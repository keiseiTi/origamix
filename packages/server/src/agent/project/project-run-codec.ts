import { equalJson, isProjectAgentRun, type ProjectAgentRun as Run } from '@origamix/shared';

export type RecordRow = {
  project_id: string;
  run_id: string;
  conversation_id: string;
  status: string;
  created_at: string;
  updated_at: string;
  document: unknown;
  prompt: unknown;
  answer: unknown;
  step: unknown;
};
const decode = (data: unknown): unknown => (typeof data === 'string' ? JSON.parse(data) : data);
export const messageContent = (text: string) => ({
  version: '1',
  blocks: [{ type: 'text', text }],
});
export const responseContent = (run: Run) => messageContent(run.result?.text ?? run.error ?? '');
export const responseState = (run: Run) =>
  run.status === 'running'
    ? 'pending'
    : ['failed', 'cancelled', 'interrupted'].includes(run.status)
      ? 'failed'
      : 'completed';
export const runRow = (run: Run) => {
  const {
    projectId,
    runId,
    conversationId,
    status,
    createdAt,
    updatedAt,
    result,
    error,
    clarificationResponse,
    resumeRequests,
  } = run;
  const details = result && { ...result, text: undefined };
  return {
    projectId,
    runId,
    conversationId,
    status,
    createdAt,
    updatedAt,
    document: { error, clarificationResponse, resumeRequests, result: details },
  };
};
const stepRows = (run: Run) =>
  run.steps.map((step, position) => ({
    projectId: run.projectId,
    runId: run.runId,
    stepId: step.stepId,
    position,
    status: step.status,
    pageId: step.receipt?.pageId ?? null,
    pageRunId: step.receipt?.pageRunId ?? null,
    pageConversationId: step.receipt?.pageConversationId ?? null,
    document: step,
  }));

export const stepChanges = (
  run: Run,
  previous: readonly { stepId: string; position: number; document: unknown }[],
) => {
  const remaining = new Map(previous.map((item) => [item.stepId, item]));
  const changes = [];
  for (const item of stepRows(run)) {
    const old = remaining.get(item.stepId);
    remaining.delete(item.stepId);
    if (!old || old.position !== item.position || !equalJson(old.document, item.document))
      changes.push({ item, insert: !old });
  }
  return { changes, removed: remaining.keys() };
};

const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('项目对话记录格式无效');
  return value as Record<string, unknown>;
};

const messageText = (data: unknown, web: boolean): string => {
  const value = record(decode(data));
  const { blocks } = web ? record(value.content) : value;
  if (!Array.isArray(blocks)) throw new Error('项目对话消息格式无效');
  const first = record(blocks[0]);
  if (first.type !== 'text' || typeof first.text !== 'string')
    throw new Error('项目对话消息格式无效');
  return first.text;
};

export const decodeRuns = (rows: RecordRow[], web: boolean): Run[] => {
  const runs = new Map<string, { steps: unknown[] }>();
  for (const item of rows) {
    const key = JSON.stringify([item.project_id, item.run_id]);
    let run = runs.get(key);
    if (!run) {
      if (item.prompt === null || item.answer === null) throw new Error('项目对话消息缺失');
      const metadata = record(decode(item.document));
      const answer = messageText(item.answer, web);
      const value = {
        ...metadata,
        projectId: item.project_id,
        runId: item.run_id,
        conversationId: item.conversation_id,
        status: item.status,
        createdAt: item.created_at,
        updatedAt: item.updated_at,
        message: messageText(item.prompt, web),
        steps: [],
        ...(metadata.result ? { result: { ...record(metadata.result), text: answer } } : {}),
      };
      run = value;
      runs.set(key, run);
    }
    if (item.step !== null) run.steps.push(decode(item.step));
  }
  return [...runs.values()].map((run) => {
    if (!isProjectAgentRun(run)) throw new Error('项目对话记录格式无效');
    return run;
  });
};
