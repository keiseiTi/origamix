import {
  Button,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@origamix/ui';
import { Check, ChevronsUpDown, Cloud, HardDrive, Server } from 'lucide-react';
import { useWorkspaceNavigation } from '@/store/workspace-navigation';

export const WorkspaceSwitcher = () => {
  const navigation = useWorkspaceNavigation();
  if (!navigation || navigation.entries.length < 2) return null;
  const { active, entries, select } = navigation;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant='ghost'
            aria-label={'切换空间，当前为' + active.workbench.workspace.name}
            className='window-no-drag-region h-9 min-w-0 justify-between px-2 text-sm'
          />
        }
      >
        <span className='truncate'>{active.workbench.workspace.name}</span>
        <ChevronsUpDown size={15} />
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label='选择空间'>
        {entries.map((entry) => {
          const { workspace, key } = entry.workbench;
          const Icon =
            workspace.kind === 'local' ? HardDrive : workspace.kind === 'cloud' ? Cloud : Server;
          return (
            <DropdownMenuItem key={key} onClick={() => void select(workspace)}>
              <Icon />
              <span className='max-w-52 truncate'>{workspace.name}</span>
              {entry === active && <Check className='ml-auto' />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
