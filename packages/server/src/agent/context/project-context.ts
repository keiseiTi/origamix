import type { ProjectAgentRun } from '@origamix/shared';
export const projectContext = (runs: ProjectAgentRun[]) =>
  runs
    .filter((item) => item.result && item.status === 'completed')
    .slice(-4)
    .flatMap((item) => [
      { role: 'user' as const, text: item.message },
      {
        role: 'assistant' as const,
        text: [
          item.result?.text,
          ...item.steps
            .filter((step) => step.status === 'completed' && step.receipt)
            .map((step) => `${step.kind}: ${step.receipt?.pageId}`),
        ].join('\n'),
      },
    ]);
