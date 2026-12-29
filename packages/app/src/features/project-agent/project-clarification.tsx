import { ClarificationContent } from '@/components/chat/clarification-content';

import { MessageCircleQuestion } from 'lucide-react';
import { useState } from 'react';
import { Button, Input } from '@origamix/ui';
import type { RunStepProps } from './project-run-view';

export const ProjectClarification = ({
  run,
  pages,
  disabled,
  onResume,
  onOpenPage,
}: Pick<RunStepProps, 'run' | 'pages' | 'disabled' | 'onResume' | 'onOpenPage'>) => {
  const [answer, setAnswer] = useState('');
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const paused = run.status === 'awaiting_clarification';
  const pending = run.steps.find((step) => step.status === 'awaiting_clarification');
  const clarification = pending?.clarification ?? run.result?.clarification;
  const pageClarification = pending?.receipt?.pageClarification;
  const componentPage = pageClarification?.componentRequest && pending?.receipt;
  const candidates = clarification?.candidatePageIds ?? [];
  if (!paused || (!clarification && !pageClarification)) return null;
  return (
    <div className='min-w-0 space-y-3 rounded-xl border border-border bg-card p-4 text-sm text-card-foreground shadow-sm'>
      <div className='flex items-center gap-2 font-medium'>
        <MessageCircleQuestion className='size-4 text-primary' aria-hidden />
        需要你确认
      </div>
      <ClarificationContent
        question={pageClarification?.question ?? clarification?.question ?? ''}
      />
      <div className='flex flex-wrap gap-2 empty:hidden [&_button]:h-auto [&_button]:max-w-full [&_button]:py-1.5 [&_button]:text-left [&_button]:whitespace-normal [&_button]:wrap-anywhere'>
        {componentPage?.pageId && componentPage.pageConversationId && (
          <Button
            size='sm'
            onClick={() =>
              onOpenPage(componentPage.pageId!, 'chat', componentPage.pageConversationId)
            }
          >
            处理组件申请
          </Button>
        )}
        {candidates.map((id) => (
          <Button
            key={id}
            size='sm'
            variant='outline'
            disabled={disabled}
            onClick={() => onResume({ pageId: id })}
          >
            {pages.find((page) => page.id === id)?.name ?? id}
          </Button>
        ))}
        {pageClarification?.candidates?.map((candidate) => (
          <Button
            key={candidate.elementId}
            size='sm'
            variant='outline'
            disabled={disabled}
            onClick={() => onResume({ optionId: candidate.elementId })}
          >
            {candidate.label}
          </Button>
        ))}
      </div>
      {pending?.kind === 'create_page' && pending.clarification && (
        <form
          className='flex flex-wrap gap-2'
          onSubmit={(event) => {
            event.preventDefault();
            if (!disabled && name.trim() && slug.trim())
              onResume({ newPage: { name: name.trim(), slug: slug.trim() } });
          }}
        >
          <Input
            className='min-w-0 flex-1 basis-40'
            value={name}
            onChange={(event) => setName(event.target.value)}
            aria-label='新页面名称'
            placeholder='新页面名称'
            maxLength={80}
            required
          />
          <Input
            className='min-w-0 flex-1 basis-40'
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            aria-label='新页面标识'
            placeholder='页面标识，例如 patients'
            pattern='[a-z0-9]+(-[a-z0-9]+)*'
            maxLength={128}
            required
          />
          <Button type='submit' size='sm' disabled={disabled || !name.trim() || !slug.trim()}>
            使用新名称
          </Button>
        </form>
      )}
      {(!pending || pageClarification) && (
        <form
          className='flex items-center gap-2 border-t border-border pt-3'
          onSubmit={(event) => {
            event.preventDefault();
            const message = answer.trim();
            if (!disabled && message) onResume({ message });
          }}
        >
          <Input
            className='min-w-0 flex-1'
            disabled={disabled}
            placeholder='输入你的选择或补充说明'
            value={answer}
            onChange={(event) => setAnswer(event.target.value)}
            aria-label='补充说明'
            maxLength={4000}
          />
          <Button type='submit' className='shrink-0' disabled={disabled || !answer.trim()}>
            继续
          </Button>
        </form>
      )}
    </div>
  );
};
