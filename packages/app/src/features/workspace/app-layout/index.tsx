import { useWorkbench } from '@/store/workbench';
import type { ReactNode } from 'react';
import { Spinner } from '@origamix/ui';
import { WorkspaceSwitcher } from '../workspace-switcher';

import { usePreferencesStore } from '@/store/preferences';

export const AppLayout = ({
  sidebar,
  children,
}: {
  sidebar: ReactNode;
  children: ReactNode;
}): React.JSX.Element => {
  const { useWorkspaceStore } = useWorkbench();

  const initialization = useWorkspaceStore((state) => state.initialization);
  const theme = usePreferencesStore((state) => state.theme);

  return (
    <main
      className='flex h-full w-full overflow-hidden bg-white text-[13px] text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100'
      data-theme={theme}
    >
      {initialization.status === 'ready' && sidebar}
      {children}
      {initialization.status !== 'ready' && (
        <section aria-label='工作台初始化' className='flex min-w-0 flex-1 flex-col'>
          <div className='window-drag-region flex h-10 shrink-0 justify-center'>
            <WorkspaceSwitcher />
          </div>
          <div className='flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-auto p-6 text-center'>
            {initialization.status === 'loading' ? (
              <div role='status' className='flex flex-col items-center gap-3 text-muted-foreground'>
                <Spinner aria-hidden='true' />
                <p>正在加载工作台…</p>
              </div>
            ) : (
              <div role='alert' className='max-w-lg space-y-2'>
                <h1 className='text-base font-semibold'>工作台加载失败</h1>
                <p className='wrap-break-word text-muted-foreground'>{initialization.message}</p>
              </div>
            )}
          </div>
        </section>
      )}
    </main>
  );
};
