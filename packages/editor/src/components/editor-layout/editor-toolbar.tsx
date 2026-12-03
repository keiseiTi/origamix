import { useEditorCore } from '../../session/editor-context';
import type { ReactNode } from 'react';
import { Save } from 'lucide-react';
import { Button } from '@origamix/ui';
import { useEditorContext } from '../../hooks/use-editor-context';
import { useEditorSelector } from '../../hooks/use-editor-selector';
import { composePluginRenderers } from '../../plugins/compose-plugin-renderers';
export const EditorToolbar = ({ children }: { children: ReactNode }) => (
  <header
    aria-label='编辑器工具栏'
    className='relative z-10 flex min-h-12 shrink-0 items-center justify-between gap-3 border-b border-border px-3 text-xs'
  >
    {children}
  </header>
);

export const EditorSaveButton = () => {
  const editor = useEditorContext();
  const saving = useEditorSelector((state) => state.saving);
  const canSave = useEditorSelector((state) => state.canSave);
  const error = useEditorSelector((state) => state.saveError);
  return (
    <>
      {error && (
        <span role='alert' className='max-w-56 truncate text-destructive' title={error}>
          {error}
        </span>
      )}
      <Button
        size='sm'
        disabled={!canSave || saving}
        aria-busy={saving}
        title={!canSave ? '当前未配置保存能力或暂不可保存' : undefined}
        onClick={() => {
          void editor.save().catch(() => undefined);
        }}
      >
        <Save />
        {saving ? '保存中…' : '保存'}
      </Button>
    </>
  );
};

const DefaultToolbar = () => (
  <EditorToolbar>
    <div className='ml-auto flex min-w-0 items-center gap-2'>
      <EditorSaveButton />
    </div>
  </EditorToolbar>
);

export const EditorChrome = ({
  toolbar = <DefaultToolbar />,
  children,
}: {
  toolbar?: ReactNode;
  children: ReactNode;
}) => {
  const editor = useEditorContext();
  const plugins = useEditorCore((state) => state.plugins) ?? [];
  return (
    <>
      {composePluginRenderers(plugins, editor, 'renderTop', null)}
      {toolbar}
      {children}
      {composePluginRenderers(plugins, editor, 'renderBottom', null)}
    </>
  );
};
