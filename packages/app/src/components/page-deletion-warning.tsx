import { useWorkbench } from '@/store/workbench';

export const PageDeletionWarning = () => (
  <p className='text-sm text-zinc-700 dark:text-zinc-300'>
    删除后，页面、草稿、版本历史和页面对话将无法从工作台恢复。
    {useWorkbench().capabilities.deletion === 'detach' &&
      '源码目录会移至项目内的 .origamix/page-trash/。自定义文件、修改过的入口或外部 Schema 变更会阻止删除。'}
    请先解除引用、保存草稿并停止该页面的 Agent。
  </p>
);
