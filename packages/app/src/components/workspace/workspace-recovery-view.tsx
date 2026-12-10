import { useErrorToast } from '@/hooks/use-error-toast';
import { Button, Spinner } from '@origamix/ui';

import { useWorkspaceStore } from '@/store/workspace';

export const WorkspaceRecoveryView = (): React.JSX.Element => {
  const error = useWorkspaceStore((state) => state.workspaceError);

  useErrorToast(error ? `工作区恢复失败：${error}` : undefined);

  return (
    <section
      className='flex min-w-0 flex-1 flex-col items-center justify-center gap-3 bg-white text-zinc-500 dark:bg-zinc-950 dark:text-zinc-400'
      aria-busy={!error}
      aria-label='恢复工作区'
    >
      {error ? (
        <>
          <Button variant='secondary' onClick={() => window.location.reload()}>
            重新加载
          </Button>
        </>
      ) : (
        <>
          <Spinner aria-label='正在恢复工作区' />
          <p role='status'>正在恢复工作区…</p>
        </>
      )}
    </section>
  );
};
