import { useWorkbench } from '@/store/workbench';

import { Button } from '@origamix/ui';
import { Plus, Sparkles } from 'lucide-react';

export const EmptyWorkspace = ({
  onCreateProject,
}: {
  onCreateProject: () => void;
}): React.JSX.Element => {
  const canCreateProject = useWorkbench().capabilities.canCreate;

  return (
    <section className='relative flex min-w-0 flex-1 flex-col bg-white dark:bg-zinc-950'>
      <div className='flex flex-1 flex-col items-center justify-center pb-12 text-center'>
        <div className='mb-4 grid h-11 w-11 place-items-center rounded-xl border border-zinc-200 bg-zinc-50 text-blue-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-blue-400'>
          <Sparkles size={22} />
        </div>
        <h1 className='m-0 text-xl font-semibold tracking-tight'>创建你的应用</h1>
        <p className='mt-2 mb-5 text-zinc-500 dark:text-zinc-400'>
          {canCreateProject
            ? '新建项目时可以描述应用需求、导入接口文档，也可以从空白项目开始。'
            : '当前空间无法创建项目，请从左侧选择已有项目。'}
        </p>
        <Button className='gap-1.5' onClick={onCreateProject} disabled={!canCreateProject}>
          <Plus size={14} />
          新建项目
        </Button>
      </div>
    </section>
  );
};
