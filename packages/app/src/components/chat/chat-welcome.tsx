import { Sparkles } from 'lucide-react';

export const ChatWelcome = ({ title, description }: { title: string; description: string }) => (
  <div className='mb-7 flex gap-3 leading-relaxed'>
    <span className='grid size-7 shrink-0 place-items-center rounded-lg bg-blue-700 text-white dark:bg-zinc-100 dark:text-zinc-900'>
      <Sparkles size={14} aria-hidden='true' />
    </span>
    <div className='min-w-0 wrap-break-word'>
      <strong className='text-sm'>{title}</strong>
      <p className='mt-1 max-w-165 text-zinc-600 dark:text-zinc-300'>{description}</p>
    </div>
  </div>
);
