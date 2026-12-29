import { errorMessage } from '@/lib/error-message';
import { useWorkbench } from '@/store/workbench';
import { useBackendServices } from '@/services/context';
import { toast } from '@/lib/workbench-toast';
import { useErrorToast } from '@/hooks/use-error-toast';
import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
} from '@origamix/ui';
import { type PageItem } from '@/store/workspace';

export const PageFormModal = ({
  projectId,
  page,
  onClose,
  onCreated,
}: {
  projectId: string;
  page?: PageItem;
  onClose: () => void;
  onCreated: (projectId: string, page: PageItem) => void;
}): React.JSX.Element => {
  const { useWorkspaceStore } = useWorkbench();
  const { projectsService } = useBackendServices();
  const setProjects = useWorkspaceStore((state) => state.setProjects);
  const [name, setName] = useState(page?.name ?? '');
  const [slug, setSlug] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (busy) return;
    if (!name.trim() || (!page && !slug.trim())) return setError('请填写页面名称和页面标识。');
    setBusy(true);
    setError(null);
    try {
      if (page) {
        const saved = await projectsService.renamePage(projectId, page.id, name.trim());
        setProjects((projects) =>
          projects.map((project) =>
            project.id === projectId
              ? {
                  ...project,
                  pages: project.pages.map((item) =>
                    item.id === page.id ? { ...item, name: saved.name } : item,
                  ),
                }
              : project,
          ),
        );
      } else {
        const created = await projectsService.createPage(projectId, {
          name: name.trim(),
          slug: slug.trim(),
        });
        onCreated(projectId, { id: created.id, name: created.name, fileName: created.slug });
      }
      onClose();
    } catch (reason) {
      if (page) {
        setError(errorMessage(reason, '保存失败，请重试'));
      } else {
        toast.add({
          title: errorMessage(reason, '创建页面失败'),
          type: 'error',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  useErrorToast(error);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent>
        <form
          className='grid gap-4'
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{page ? '编辑页面' : '新建页面'}</DialogTitle>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor='page-name'>页面名称</FieldLabel>
            <Input
              id='page-name'
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={busy}
              maxLength={80}
              required
              autoFocus
            />
          </Field>
          {!page && (
            <Field>
              <FieldLabel htmlFor='page-slug'>页面标识</FieldLabel>
              <Input
                id='page-slug'
                value={slug}
                onChange={(event) => setSlug(event.target.value)}
                disabled={busy}
                placeholder='例如：customer-list'
                required
              />
            </Field>
          )}
          <DialogFooter>
            <Button type='button' variant='outline' disabled={busy} onClick={onClose}>
              取消
            </Button>
            <Button type='submit' disabled={busy}>
              {busy ? '处理中…' : page ? '保存' : '创建页面'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
