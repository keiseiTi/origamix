import { useWorkbench } from '@/store/workbench';
import { useErrorToast } from '@/hooks/use-error-toast';
import { usePageNavigationMetadata } from './use-page-navigation-metadata';
import { useProjectApi } from '../api-center/use-project-api';
import { ProjectApiContext, Editor, EditorView, useEditor } from '@origamix/editor';
import type { CreateEditorOptions, EditorMode, EditorTargetSelection } from '@origamix/editor';
import { Spinner, Button } from '@origamix/ui';
import { useState, type ReactNode } from 'react';

import { usePreferencesStore } from '@/store/preferences';
import type { useEditorMaterials } from '@/materials/use-editor-materials';
import type { useWorkingDraft } from './use-working-draft';

interface EditorProps {
  visible: boolean;
  projectId: string;
  pageId: string;
  readOnly?: boolean;
  readOnlyMessage?: string;
  toolbar?: ReactNode;
  viewportWidth?: number;
  working: ReturnType<typeof useWorkingDraft>;
  materials: ReturnType<typeof useEditorMaterials>;
  targetSelection?: EditorTargetSelection;
}

const OrigamixEditor = ({
  options,
  toolbar,
  viewportWidth,
}: {
  options: CreateEditorOptions;
  toolbar?: ReactNode;
  viewportWidth?: number;
}) => {
  const editor = useEditor(options);
  return (
    <Editor editor={editor} classNames='border-none'>
      {toolbar}
      <EditorView viewportWidth={viewportWidth} />
    </Editor>
  );
};

export const PageEditor = ({
  projectId,
  pageId,
  visible,
  working: session,
  materials,
  readOnly = false,
  readOnlyMessage,
  targetSelection,
  toolbar,
  viewportWidth,
}: EditorProps) => {
  const { useWorkbenchStore } = useWorkbench();
  const api = useProjectApi(projectId, visible);
  const navigation = usePageNavigationMetadata(projectId, visible);
  const changePageMode = useWorkbenchStore((state) => state.changePageMode);
  const [initialMode, setMode] = useState<EditorMode>('view');
  const [returningToChat, setReturningToChat] = useState(false);
  const returnToChat = async (): Promise<void> => {
    setReturningToChat(true);
    try {
      await changePageMode(pageId, 'chat');
    } finally {
      setReturningToChat(false);
    }
  };

  const returnToChatButton = (
    <Button variant='outline' disabled={returningToChat} onClick={() => void returnToChat()}>
      {returningToChat ? '正在返回…' : '返回对话'}
    </Button>
  );

  const theme = usePreferencesStore((state) => state.theme);
  const registration = materials.registration;
  const MaterialProvider = materials.Provider;

  const editorReady =
    visible && !materials.error && !session.loading && registration && MaterialProvider;
  useErrorToast(
    visible && materials.error
      ? `${materials.error}。页面草稿已保留，请检查项目配置后重试。`
      : undefined,
  );
  useErrorToast(editorReady && !session.snapshot ? (session.error ?? 'Schema 不可用') : undefined);
  useErrorToast(
    editorReady && session.snapshot && session.error
      ? `${session.error}。编辑内容已保留。`
      : undefined,
  );
  useErrorToast(
    editorReady && session.snapshot && navigation?.error
      ? `${navigation.error}。普通页面编辑可继续，页面跳转选项请重新打开页面后重试。`
      : undefined,
  );

  // Canvas portals only mount for the active editor.
  if (!visible) return null;

  if (materials.error)
    return (
      <div className='grid min-h-0 flex-1 place-content-center gap-3 p-6 text-sm'>
        <div className='flex flex-wrap justify-center gap-2'>
          <Button variant='outline' onClick={materials.retry}>
            重试加载物料
          </Button>
          {returnToChatButton}
        </div>
      </div>
    );
  if (session.loading || !registration || !MaterialProvider)
    return (
      <div className='grid min-h-0 flex-1 place-items-center'>
        <Spinner aria-label='加载编辑器' />
      </div>
    );
  if (!session.snapshot)
    return (
      <div className='grid min-h-0 flex-1 place-content-center justify-items-center gap-3 p-6 text-sm'>
        <Button variant='outline' onClick={session.retryLoad}>
          重试加载
        </Button>
        {returnToChatButton}
      </div>
    );
  return (
    <>
      {session.error && (
        <div className='flex items-center justify-between gap-3 border-b border-border px-3 py-2 text-xs'>
          {session.conflict ? (
            <details className='min-w-0 flex-1'>
              <summary className='cursor-pointer'>
                保存冲突，本地修改已保留。展开复制草稿后再加载最新版本。
              </summary>
              <textarea
                aria-label='本地页面草稿'
                className='mt-2 h-32 w-full bg-background font-mono'
                readOnly
                onFocus={(e) => e.currentTarget.select()}
                value={JSON.stringify(session.snapshot.schema, null, 2)}
              />
            </details>
          ) : (
            <Button
              size='sm'
              variant='outline'
              onClick={() => void session.flush().catch(() => undefined)}
            >
              重试保存草稿
            </Button>
          )}
          <Button size='sm' variant='outline' onClick={session.retryLoad}>
            {session.conflict ? '加载最新版本' : '重试加载'}
          </Button>
        </div>
      )}
      <MaterialProvider mode={theme}>
        <ProjectApiContext.Provider value={api}>
          <OrigamixEditor
            key={`${session.snapshot.sessionKey}:${registration.catalog.materialSet.id}@${registration.catalog.materialSet.version}`}
            toolbar={toolbar}
            viewportWidth={viewportWidth}
            options={{
              initialSchema: session.snapshot.schema,
              materials: registration,
              initialMode,
              beforeViewChange: session.flush,
              onViewChange: setMode,
              pageNavigation: navigation?.value,
              theme,
              readOnlyMessage: session.conflict
                ? '请先处理版本冲突'
                : session.refreshing
                  ? '正在加载最新页面，请稍候'
                  : readOnlyMessage,
              readOnly: readOnly || session.refreshing || session.conflict,
              targetSelection,
              onChange: (schema, { mode }) =>
                session.onChange(schema, { immediate: mode === 'logic' }),
            }}
          />
        </ProjectApiContext.Provider>
      </MaterialProvider>
    </>
  );
};
