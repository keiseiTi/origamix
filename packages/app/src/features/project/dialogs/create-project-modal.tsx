import { errorMessage } from '@/lib/error-message';
import { InitialApiImport } from './initial-api-import';
import { projectTabId } from '@/store/workspace';
import { useWorkbench } from '@/store/workbench';
import { useBackendServices } from '@/services/context';
import { toast } from '@/lib/workbench-toast';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
  Switch,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@origamix/ui';

import { Info } from 'lucide-react';
import { useState } from 'react';

const creationModes = [
  { label: '空白项目', guided: false },
  { label: '从需求创建', guided: true },
];

interface CreateProjectModalProps {
  isOpen: boolean;
  onSelectPage: (id: string) => void;
  onClose: () => void;
}

export const CreateProjectModal = ({
  isOpen,
  onSelectPage,
  onClose,
}: CreateProjectModalProps): React.JSX.Element => {
  const { useWorkspaceStore, useWorkbenchStore, capabilities } = useWorkbench();
  const { projectsService } = useBackendServices();
  const { directories, canCreate } = capabilities;
  const managed = capabilities.creation === 'managed';
  const setProjects = useWorkspaceStore((state) => state.setProjects);
  const [layoutEnabled, setLayoutEnabled] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [directory, setDirectory] = useState('');
  const [pageDirectory, setPageDirectory] = useState('pages');
  const [directoryGrantId, setDirectoryGrantId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [guided, setGuided] = useState(false);
  const [requirement, setRequirement] = useState('');
  const [importProjectId, setImportProjectId] = useState('');
  const close = (): void => {
    if (importProjectId) onSelectPage(projectTabId(importProjectId));
    setImportProjectId('');
    setGuided(false);
    setRequirement('');
    setName('');
    setLayoutEnabled(false);
    setCode('');
    setDirectory('');
    setPageDirectory('pages');
    setDirectoryGrantId('');
    onClose();
  };

  const chooseDirectory = async (): Promise<void> => {
    try {
      const selected = await directories?.chooseProjectParent?.();
      if (selected) {
        setDirectory(selected.displayPath);
        setDirectoryGrantId(selected.directoryGrantId);
      }
    } catch (reason) {
      toast.add({
        title: errorMessage(reason, '无法选择目录'),
        type: 'error',
      });
    }
  };

  const createProject = async (): Promise<void> => {
    if (
      !canCreate ||
      (guided && !requirement.trim()) ||
      !name.trim() ||
      !code.trim() ||
      !pageDirectory.trim() ||
      (!managed && !directoryGrantId)
    ) {
      toast.add({ title: '请填写所有必填项。', type: 'error' });
      return;
    }
    setIsSubmitting(true);
    try {
      const project = await projectsService.create({
        name: name.trim(),
        code: code.trim(),
        pageDirectory: pageDirectory.trim(),
        ...(managed ? {} : { directoryGrantId }),
        layoutEnabled,
      });
      setProjects((current) => [
        ...current,
        {
          id: project.id,
          name: project.name,
          path: project.path,
          ...(managed ? { runtime: 'origamix' as const, layoutEnabled } : {}),
          pages: [],
        },
      ]);
      // Keep the requirement unsent while the user reviews optional API imports.
      if (guided) {
        useWorkbenchStore
          .getState()
          .setConversationDraft(projectTabId(project.id), null, requirement.trim());
        setImportProjectId(project.id);
      } else close();
    } catch (reason) {
      toast.add({
        title: errorMessage(reason, '项目创建失败'),
        type: 'error',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !isSubmitting && close()}>
      <DialogContent className='max-h-[90vh] overflow-y-auto'>
        {importProjectId ? (
          <InitialApiImport
            projectId={importProjectId}
            finish={close}
            busy={isSubmitting}
            setBusy={setIsSubmitting}
          />
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void createProject();
            }}
            className='grid gap-4'
          >
            <DialogHeader>
              <DialogTitle>新建项目</DialogTitle>
            </DialogHeader>
            <div className='grid grid-cols-2 gap-1 rounded-lg bg-muted p-1'>
              {creationModes.map(({ label, guided: requiresPrompt }) => (
                <Button
                  type='button'
                  key={label}
                  variant={guided === requiresPrompt ? 'outline' : 'ghost'}
                  aria-pressed={guided === requiresPrompt}
                  disabled={isSubmitting}
                  onClick={() => setGuided(requiresPrompt)}
                >
                  {label}
                </Button>
              ))}
            </div>
            {guided && (
              <Field>
                <FieldLabel htmlFor='project-requirement'>应用需求</FieldLabel>
                <Textarea
                  id='project-requirement'
                  placeholder='例如，创建库存管理应用，包含商品列表、库存预警和入库登记。'
                  value={requirement}
                  maxLength={4000}
                  required
                  disabled={isSubmitting}
                  onChange={(event) => setRequirement(event.target.value)}
                />
                <p className='text-xs text-muted-foreground'>
                  创建后可选择接口文档。需求将带入项目对话，发送并确认计划后才会生成页面。
                </p>
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor='projectName'>项目名称</FieldLabel>
              <Input
                id='projectName'
                name='projectName'
                value={name}
                placeholder='请输入'
                onChange={(event) => setName(event.target.value)}
                autoFocus
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor='projectCode'>项目标识</FieldLabel>
              <Input
                id='projectCode'
                name='projectCode'
                value={code}
                placeholder='请输入'
                onChange={(event) => setCode(event.target.value)}
                required
              />
            </Field>
            <Field>
              <div className='flex items-center gap-1.5'>
                <FieldLabel htmlFor='pageDirectory'>页面目录路径</FieldLabel>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type='button'
                        size='icon-xs'
                        variant='ghost'
                        className='size-5 text-zinc-500 dark:text-zinc-400'
                        aria-label='页面目录路径说明'
                      />
                    }
                  >
                    <Info size={14} />
                  </TooltipTrigger>
                  <TooltipContent>页面创建在 src 路径下</TooltipContent>
                </Tooltip>
              </div>
              <div className='flex items-center gap-2'>
                <Input
                  id='pageDirectory'
                  name='pageDirectory'
                  value={pageDirectory}
                  placeholder='pages'
                  pattern='[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+)*'
                  onChange={(event) => setPageDirectory(event.target.value)}
                  required
                />
              </div>
            </Field>
            <Field hidden={managed}>
              <div className='flex items-center gap-1.5'>
                <FieldLabel htmlFor='directory'>生成地址</FieldLabel>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type='button'
                        size='icon-xs'
                        variant='ghost'
                        className='size-5 text-zinc-500 dark:text-zinc-400'
                        aria-label='生成地址说明'
                      />
                    }
                  >
                    <Info size={14} />
                  </TooltipTrigger>
                  <TooltipContent>项目生成的路径地址</TooltipContent>
                </Tooltip>
              </div>
              <Input
                id='directory'
                name='directory'
                className='flex-1'
                onClick={chooseDirectory}
                value={directory}
                readOnly
                placeholder='选择目录'
                required={!managed}
              />
            </Field>
            <Field orientation='horizontal'>
              <Switch
                id='create-layout-enabled'
                checked={layoutEnabled}
                onCheckedChange={setLayoutEnabled}
                disabled={isSubmitting}
              />
              <FieldLabel htmlFor='create-layout-enabled'>启用应用布局</FieldLabel>
            </Field>
            <DialogFooter>
              <DialogClose render={<Button variant='outline' type='button' />}>取消</DialogClose>
              <Button type='submit' disabled={isSubmitting}>
                {isSubmitting ? '创建中…' : guided ? '创建并选择接口' : '创建项目'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};
