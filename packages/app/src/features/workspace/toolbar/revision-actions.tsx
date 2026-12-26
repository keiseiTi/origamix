import { useEffect, useRef, useState } from 'react';
import { FileUp, LoaderCircle, RefreshCw, Save } from 'lucide-react';
import { Spinner } from '@origamix/ui';
import { ToolbarIconButton } from './toolbar-icon-button';

export type ApplyStatus =
  | 'loading'
  | 'in_sync'
  | 'draft_unsaved'
  | 'saved_pending_apply'
  | 'external_change'
  | 'result_pending'
  | 'error';

interface RevisionActionsProps {
  active: boolean;
  saveBusy?: boolean;
  previewOpening: boolean;
  onSaveVersion: () => Promise<void>;
  onApply: () => Promise<void>;
  onReloadFromProject: () => Promise<void>;
  applyStatus: ApplyStatus;
  canApply: boolean;
  exportsZip?: boolean;
  canSaveVersion: boolean;
  canReload: boolean;
  onErrorChange: (error: string | null) => void;
}

export const RevisionActions = ({
  active,
  saveBusy = false,
  previewOpening,
  onSaveVersion,
  onApply,
  onReloadFromProject,
  applyStatus,
  canApply,
  exportsZip = false,
  canSaveVersion,
  canReload,
  onErrorChange,
}: RevisionActionsProps): React.JSX.Element => {
  const savingVersionRef = useRef(false);
  const [savingVersion, setSavingVersion] = useState(false);
  const [applying, setApplying] = useState(false);
  const [reloading, setReloading] = useState(false);

  const saveVersion = async (): Promise<void> => {
    if (!active || !canSaveVersion || saveBusy || savingVersionRef.current) return;
    savingVersionRef.current = true;
    setSavingVersion(true);
    onErrorChange(null);
    try {
      await onSaveVersion();
    } catch (reason) {
      onErrorChange(reason instanceof Error ? reason.message : '保存失败');
    } finally {
      savingVersionRef.current = false;
      setSavingVersion(false);
    }
  };

  const apply = async (): Promise<void> => {
    setApplying(true);
    onErrorChange(null);
    try {
      await onApply();
    } catch (reason) {
      onErrorChange(reason instanceof Error ? reason.message : '应用到项目失败');
    } finally {
      setApplying(false);
    }
  };

  const reload = async (): Promise<void> => {
    if (!window.confirm('重新读取项目内容会放弃当前未应用修改，是否继续？')) return;
    setReloading(true);
    onErrorChange(null);
    try {
      await onReloadFromProject();
    } catch (reason) {
      onErrorChange(reason instanceof Error ? reason.message : '重新读取项目内容失败');
    } finally {
      setReloading(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!active) return;
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      if (canSaveVersion && !savingVersion && !saveBusy) void saveVersion();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <>
      {applyStatus === 'loading' && <Spinner role='status' aria-label='检查状态' />}
      <ToolbarIconButton
        label={savingVersion || saveBusy ? '保存中' : '保存'}
        variant='secondary'
        aria-busy={savingVersion || saveBusy}
        disabled={savingVersion || saveBusy || applying || !canSaveVersion}
        onClick={() => void saveVersion()}
      >
        {savingVersion || saveBusy ? (
          <LoaderCircle className='motion-safe:animate-spin' />
        ) : (
          <Save />
        )}
      </ToolbarIconButton>
      {!exportsZip && (
        <ToolbarIconButton
          label={applying ? '应用中' : applyStatus === 'result_pending' ? '重试应用' : '应用到项目'}
          variant='secondary'
          aria-busy={applying}
          disabled={previewOpening || savingVersion || saveBusy || applying || !canApply}
          onClick={() => void apply()}
        >
          {applying ? <LoaderCircle className='motion-safe:animate-spin' /> : <FileUp />}
        </ToolbarIconButton>
      )}
      {applyStatus === 'external_change' && canReload && (
        <ToolbarIconButton
          label='重新读取项目内容'
          tooltip='放弃草稿并重新读取项目 Schema'
          aria-busy={reloading}
          disabled={reloading || savingVersion || saveBusy || applying || !canReload}
          onClick={() => void reload()}
        >
          <RefreshCw />
        </ToolbarIconButton>
      )}
    </>
  );
};
