import type { ProjectAgentRun } from '@origamix/shared';
export const PROJECT_CONTEXT_LIMIT = 4;

export const projectContext = (runs: ProjectAgentRun[]) =>
  runs
    .filter((item) => item.result && item.status === 'completed')
    .slice(-PROJECT_CONTEXT_LIMIT)
    .flatMap((item) => [
      { role: 'user' as const, text: item.message },
      {
        role: 'assistant' as const,
        text: [
          item.result?.text,
          ...item.steps
            .filter((step) => step.status === 'skipped')
            .map((step) => '未执行：' + step.kind + ' ' + step.stepId),
          ...item.steps
            .filter((step) => step.status === 'completed' && step.receipt)
            .map((step) => `${step.kind}: ${step.receipt?.pageId}`),
        ].join('\n'),
      },
    ]);
