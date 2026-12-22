import type { ReactNode } from 'react';

export const WorkbenchToolbar = ({ children }: { children: ReactNode }) => (
  <header
    aria-label='编辑器工具栏'
    className='relative z-10 flex min-h-12 shrink-0 items-center justify-between gap-3 border-b border-border px-3 text-xs dark:bg-background'
  >
    {children}
  </header>
);
