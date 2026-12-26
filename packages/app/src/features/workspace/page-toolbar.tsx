import { useWorkbench } from '@/store/workbench';
import { useErrorToast } from '@/hooks/use-error-toast';

import { ToolbarIconButton } from './toolbar/toolbar-icon-button';
import { WorkbenchToolbar } from './toolbar/workbench-toolbar';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@origamix/ui';
import { useState, type ReactNode } from 'react';
import {
  Braces,
  Eye,
  History,
  ListTree,
  MessageSquare,
  RefreshCw,
  SquarePen,
  TableOfContents,
} from 'lucide-react';
import { RevisionHistoryDialog } from '../history/revision-history-dialog';
import type { EditorTool } from './editor-tool-dialog';
import { RevisionActions, type ApplyStatus } from './toolbar/revision-actions';
export type { WorkspaceMode } from '@/store/workspace';
export interface PageToolbarProps {
  active: boolean;
  canPreview?: boolean;
  saveBusy?: boolean;
  projectName: string;
  pageName: string;
  projectId: string;
  pageId: string;
  navigation: 'chat' | 'edit';
  children?: ReactNode;
  actions?: ReactNode;
  onSaveVersion: () => Promise<void>;
  onRefreshState?: () => Promise<void>;
  onApply: () => Promise<void>;
  onReloadFromProject: () => Promise<void>;
  onRestoreRevision: (revisionId: string, expectedVersion: number) => Promise<void>;
  applyStatus: ApplyStatus;
  canApply: boolean;
  exportsZip?: boolean;
  canSaveVersion: boolean;
  canReload: boolean;
  canRestore: boolean;
  onOpenEditorTool?: (tool: EditorTool | null) => void;
}
export type PageToolbarSharedProps = Omit<
  PageToolbarProps,
  'navigation' | 'children' | 'onOpenEditorTool'
>;

export const PageToolbarShell = ({
  active,
  canPreview = true,
  saveBusy,
  projectName,
  pageName,
  projectId,
  pageId,
  navigation,
  children,
  actions,
  onSaveVersion,
  onRefreshState,
  onApply,
  onReloadFromProject,
  onRestoreRevision,
  applyStatus,
  canApply,
  exportsZip,
  canSaveVersion,
  canReload,
  canRestore,
  onOpenEditorTool,
}: PageToolbarProps): React.JSX.Element => {
  const { useWorkbenchStore } = useWorkbench();
  const changePageMode = useWorkbenchStore((state) => state.changePageMode);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const openPreview = async (): Promise<void> => {
    setOpening(true);
    setError(null);
    try {
      await changePageMode(pageId, 'preview');
    } finally {
      setOpening(false);
    }
  };
  useErrorToast(error);

  return (
    <>
      <WorkbenchToolbar>
        <div className='flex min-w-0 items-center gap-1'>
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger
                render={
                  <DropdownMenuTrigger
                    render={
                      <Button
                        size='icon-sm'
                        variant='ghost'
                        aria-label='页面工具'
                        className='shrink-0 text-zinc-500 dark:text-zinc-400'
                      />
                    }
                  />
                }
              >
                <TableOfContents size={16} />
              </TooltipTrigger>
              <TooltipContent side='bottom'>页面工具</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align='start'>
              <DropdownMenuItem onClick={() => setHistoryOpen(true)}>
                <History /> Schema 历史管理
              </DropdownMenuItem>
              {onOpenEditorTool && (
                <>
                  {
                    <DropdownMenuItem onClick={() => onOpenEditorTool('globals')}>
                      <ListTree /> 全局变量
                    </DropdownMenuItem>
                  }
                  <DropdownMenuItem onClick={() => onOpenEditorTool('schema')}>
                    <Braces /> Schema 编辑器
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <span
            className='block truncate text-sm font-medium text-zinc-600 dark:text-zinc-300'
            title={`${projectName} - ${pageName}`}
          >
            {projectName} / {pageName}
          </span>
        </div>
        {children}
        <div className='flex shrink-0 items-center gap-1'>
          {actions}
          <RevisionActions
            active={active}
            saveBusy={saveBusy}
            previewOpening={opening}
            onSaveVersion={onSaveVersion}
            onApply={onApply}
            onReloadFromProject={onReloadFromProject}
            applyStatus={applyStatus}
            canApply={canApply}
            exportsZip={exportsZip}
            canSaveVersion={canSaveVersion}
            canReload={canReload}
            onErrorChange={setError}
          />
          {applyStatus === 'error' && onRefreshState && (
            <ToolbarIconButton
              label='重新检查状态'
              variant='outline'
              onClick={() => void onRefreshState()}
            >
              <RefreshCw />
            </ToolbarIconButton>
          )}
          <ToolbarIconButton
            label={navigation === 'chat' ? '返回对话' : '编辑'}
            className='text-zinc-500 dark:text-zinc-400'
            disabled={opening}
            onClick={() => {
              setError(null);
              void changePageMode(pageId, navigation);
            }}
          >
            {navigation === 'chat' ? <MessageSquare size={15} /> : <SquarePen size={15} />}
          </ToolbarIconButton>
          <ToolbarIconButton
            label={canPreview ? '预览页面' : '暂时无法预览'}
            className='text-zinc-500 dark:text-zinc-400'
            disabled={opening || !canPreview}
            onClick={() => void openPreview()}
          >
            <Eye size={15} />
          </ToolbarIconButton>
        </div>
      </WorkbenchToolbar>
      {historyOpen && (
        <RevisionHistoryDialog
          isOpen
          projectId={projectId}
          pageId={pageId}
          canRestore={canRestore}
          onClose={() => setHistoryOpen(false)}
          onRestore={onRestoreRevision}
        />
      )}
    </>
  );
};
