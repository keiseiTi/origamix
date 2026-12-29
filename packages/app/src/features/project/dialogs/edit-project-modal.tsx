import { errorMessage } from '@/lib/error-message';
import { useWorkbench } from '@/store/workbench';
import { useBackendServices } from '@/services/context';
import { useErrorToast } from '@/hooks/use-error-toast';
import { useEffect, useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  Field,
  FieldLabel,
  Input,
  Switch,
} from '@origamix/ui';
import type { ProjectSettings } from '@origamix/shared';

export const EditProjectModal = ({
  projectId,
  initialName,
  onClose,
}: {
  projectId: string;
  initialName: string;
  onClose: () => void;
}) => {
  const { useWorkspaceStore } = useWorkbench();
  const { projectsService } = useBackendServices();
  const [name, setName] = useState(initialName);
  const [settings, setSettings] = useState<ProjectSettings>();
  const [external, setExternal] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    const load = async () => {
      try {
        const info = await projectsService.navigation(projectId);
        if (info.runtime === 'external') {
          if (current) setExternal(true);
          return;
        }
        const next = await projectsService.settings(projectId);
        if (current) {
          setSettings(next);
          setName(next.name);
          setEnabled(next.layout.enabled);
        }
      } catch (reason) {
        if (current) setError(errorMessage(reason, '读取项目失败'));
      }
    };
    void load();
    return () => {
      current = false;
    };
  }, [projectId, attempt, projectsService]);

  const save = async () => {
    if (busy || (!settings && !external)) return;
    setBusy(true);
    setError(undefined);
    try {
      const updated = settings
        ? await projectsService.updateSettings({
            projectId,
            name: name.trim(),
            layout: { enabled },
          })
        : await projectsService.rename(projectId, name.trim());
      const store = useWorkspaceStore.getState();
      store.setProjects((projects) =>
        projects.map((project) =>
          project.id === projectId
            ? {
                ...project,
                name: updated.name,
                runtime: external ? 'external' : 'origamix',
                layoutEnabled: enabled,
              }
            : project,
        ),
      );
      onClose();
    } catch (reason) {
      setError(errorMessage(reason, '保存失败，输入已保留'));
    } finally {
      setBusy(false);
    }
  };
  const loaded = Boolean(settings || external);

  useErrorToast(error);
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <form
          className='grid gap-4'
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <DialogHeader>
            <DialogTitle>编辑项目</DialogTitle>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor='edit-project-name'>项目名称</FieldLabel>
            <Input
              id='edit-project-name'
              value={name}
              maxLength={80}
              disabled={!loaded || busy}
              onChange={(event) => setName(event.target.value)}
              autoFocus
              required
            />
          </Field>
          {!loaded && (
            <p role='status' className='text-sm text-muted-foreground'>
              {error ? '无法读取项目配置' : '正在读取项目配置…'}
            </p>
          )}
          {settings && (
            <div className='rounded-lg border border-border bg-muted/25 p-3'>
              <Field orientation='horizontal' className='items-center justify-between gap-3'>
                <div className='grid gap-1'>
                  <FieldLabel htmlFor='edit-project-layout'>启用应用布局</FieldLabel>
                  <p className='text-xs text-muted-foreground'>关闭后仍会保留布局配置。</p>
                </div>
                <Switch
                  id='edit-project-layout'
                  checked={enabled}
                  disabled={busy}
                  onCheckedChange={setEnabled}
                />
              </Field>
            </div>
          )}
          <DialogFooter>
            <Button type='button' variant='outline' disabled={busy} onClick={onClose}>
              取消
            </Button>
            {!loaded && error && (
              <Button
                type='button'
                variant='outline'
                onClick={() => {
                  setError(undefined);
                  setAttempt((value) => value + 1);
                }}
              >
                重试读取
              </Button>
            )}
            <Button type='submit' disabled={!loaded || busy}>
              {busy ? '保存中…' : '保存'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
