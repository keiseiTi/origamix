import type { ProjectAgentDecision, ProjectAgentResume, ProjectAgentRun } from '@origamix/shared';
import type { PageItem } from '@/store/workspace';
export type RunStepProps = {
  run: ProjectAgentRun;
  pages: PageItem[];
  visible: boolean;
  disabled: boolean;
  onResume: (
    selection?: Pick<
      ProjectAgentResume,
      'pageId' | 'optionId' | 'message' | 'newPage' | 'skipStepId'
    >,
  ) => void;
  onDecide: (operationId: string, decision: ProjectAgentDecision['decision']) => void;
  onOpenPage: (pageId: string, mode: 'preview' | 'edit' | 'chat', conversationId?: string) => void;
};
export type Step = ProjectAgentRun['steps'][number];
export const stepStatus = {
  pending: '待执行',
  skipped: '已跳过',
  running: '执行中',
  completed: '已完成',
  failed: '未完成',
  awaiting_clarification: '等待补充',
  awaiting_confirmation: '等待确认',
};

// A creation step and the generation steps that refer to it share a card.
// Until creation returns a page ID, the creating step is their stable identity.
const groupKey = (step: Step, createdPages: Map<string, string>) => {
  if (step.kind === 'delete_page') return 'delete:' + step.stepId;
  const target = step.action?.kind === 'run_page_agent' ? step.action.target : undefined;
  const createdBy = target && 'createdBy' in target ? target.createdBy : undefined;
  const pageId =
    step.receipt?.pageId ??
    (target && 'pageId' in target
      ? target.pageId
      : createdBy
        ? createdPages.get(createdBy)
        : undefined);
  return pageId ? 'page:' + pageId : 'step:' + (createdBy ?? step.stepId);
};
export const groupPages = (steps: Step[]) => {
  const createdPages = new Map<string, string>();
  for (const step of steps)
    if (step.receipt?.pageId) createdPages.set(step.stepId, step.receipt.pageId);
  const groups = new Map<string, Step[]>();
  for (const step of steps) {
    const key = groupKey(step, createdPages);
    const group = groups.get(key);
    if (group) group.push(step);
    else groups.set(key, [step]);
  }
  return [...groups.values()];
};

export const describePage = (group: Step[], pages: PageItem[]) => {
  const first = group[0]!;
  const current =
    group.find((item) => item.status !== 'completed' && item.status !== 'skipped') ?? group.at(-1)!;
  const action = first.action;
  const lastReceipt = [...group].reverse().find((item) => item.receipt)?.receipt;
  const pageId =
    lastReceipt?.pageId ??
    (action && action.kind !== 'create_page' && 'pageId' in action.target
      ? action.target.pageId
      : undefined);
  const name =
    pages.find((item) => item.id === pageId)?.name ??
    (action?.kind === 'create_page' ? action.page.name : first.confirmation?.name);
  const summary =
    current.status === 'failed' && group.some((item) => item.status === 'completed')
      ? '部分完成'
      : stepStatus[current.status];
  return { first, lastReceipt, pageId, name, summary };
};
