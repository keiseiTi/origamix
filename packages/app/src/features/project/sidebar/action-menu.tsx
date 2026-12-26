import { useWorkbench } from '@/store/workbench';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@origamix/ui';

import { Ellipsis, Copy, Download, Pencil, Trash2 } from 'lucide-react';

interface SidebarActionMenuProps {
  label: string;
  onRename: () => void;
  onDelete?: () => void;
  onDuplicate?: () => void;
  onExport?: () => void;
}

export const SidebarActionMenu = ({
  label,
  onRename,
  onDelete,
  onExport,
  onDuplicate,
}: SidebarActionMenuProps): React.JSX.Element => {
  const exportsZip = useWorkbench().capabilities.delivery === 'zip';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            size='icon-xs'
            variant='ghost'
            className='h-6 min-h-6 w-6 min-w-6 opacity-0 hover:bg-zinc-200 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100 dark:hover:bg-zinc-800'
            aria-label={label}
          />
        }
      >
        <Ellipsis size={15} />
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label={label}>
        <DropdownMenuItem onClick={onRename}>
          <Pencil />
          编辑
        </DropdownMenuItem>
        {onDuplicate && (
          <DropdownMenuItem onClick={onDuplicate}>
            <Copy />
            复制页面
          </DropdownMenuItem>
        )}
        {onExport && (
          <DropdownMenuItem onClick={onExport}>
            <Download />
            {exportsZip ? '导出项目 ZIP' : '项目交付检查'}
          </DropdownMenuItem>
        )}
        {onDelete && (
          <DropdownMenuItem variant='destructive' onClick={onDelete}>
            <Trash2 />
            删除
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
