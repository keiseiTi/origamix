import { useState, type PropsWithChildren } from 'react';
import {
  CodeEditor,
  Editor,
  EditorSurface,
  GlobalVariablesEditor,
  useEditorContext,
  useEditorSelector,
  SchemaEditor,
  useEditor,
  type EditorMaterialRegistration,
} from '@origamix/editor';
import {
  MATERIAL_MANIFEST_FORMAT_VERSION,
  SCHEMA_VERSION,
  type MaterialManifest,
  type OrigamixPageSchema,
} from '@origamix/shared';

const Panel = ({ children }: PropsWithChildren) => <div className='min-h-48 p-4'>{children}</div>;
const Action = ({ title = '继续' }) => (
  <button type='button' className='rounded border border-border px-3 py-1.5'>
    {title}
  </button>
);

const root: MaterialManifest = {
  type: 'demo.panel',
  version: '1.0.0',
  title: '页面',
  description: '页面容器',
  keywords: [],
  role: 'layout',
  propsSchema: { type: 'object', properties: {}, additionalProperties: false },
  defaultProps: {},
  acceptsChildren: true,
  layout: { display: 'block' },
  context: { variables: [], actions: [], events: [] },
  usage: '作为页面根节点',
  constraints: [],
};
const action: MaterialManifest = {
  ...root,
  type: 'demo.action',
  title: '按钮',
  description: '操作按钮',
  role: 'action',
  propsSchema: {
    type: 'object',
    properties: { title: { type: 'string' } },
    additionalProperties: false,
  },
  defaultProps: { title: '继续' },
  acceptsChildren: false,
  layout: { display: 'inline' },
  context: { variables: [], actions: [], events: [{ name: 'onClick' }] },
  usage: '拖入页面并配置点击事件',
};

const materials: EditorMaterialRegistration = {
  catalog: {
    formatVersion: MATERIAL_MANIFEST_FORMAT_VERSION,
    materialSet: { id: 'demo', version: '1.0.0' },
    materials: [root, action],
  },
  rootMaterials: [{ ...root, Component: Panel }],
  groups: [
    {
      title: '页面组件',
      children: [
        {
          ...action,
          Component: Action,
          contextConfig: { events: [{ name: 'onClick', description: '点击' }] },
          editorConfig: {
            panels: [
              { title: '属性', configs: [{ field: 'title', label: '按钮文字', uiType: 'input' }] },
            ],
          },
        },
      ],
    },
  ],
};

const initialSchema: OrigamixPageSchema = {
  elements: {
    root: { type: root.type, props: {} },
    next: { type: action.type, props: { title: '继续' } },
  },
  layout: { root: 'root', structure: { root: ['next'], next: [] } },
  flows: {},
  bindElements: [],
  context: { globalVariables: [] },
  extensions: { origamix: { schemaVersion: SCHEMA_VERSION } },
};

const UndoRedo = () => {
  const editor = useEditorContext();
  const canUndo = useEditorSelector((state) => state.canUndo && !state.readOnly);
  const canRedo = useEditorSelector((state) => state.canRedo && !state.readOnly);
  return (
    <>
      <button type='button' disabled={!canUndo} onClick={editor.undo}>
        撤销
      </button>
      <button type='button' disabled={!canRedo} onClick={editor.redo}>
        重做
      </button>
    </>
  );
};

export const BasicEditorExample = () => {
  const [tool, setTool] = useState<'schema' | 'variables' | 'code'>();
  const [saved, setSaved] = useState('');
  const editor = useEditor({
    initialSchema,
    materials,
  });

  return (
    <main className='flex h-dvh flex-col'>
      <nav aria-label='示例工具' className='flex gap-4 border-b border-border px-4 py-2'>
        <button type='button' onClick={() => setTool('schema')}>
          编辑 Schema
        </button>
        <button type='button' onClick={() => setTool('variables')}>
          全局变量
        </button>
        <button type='button' onClick={() => setTool('code')}>
          查看保存的 Schema
        </button>
        {tool && (
          <button type='button' onClick={() => setTool(undefined)}>
            关闭工具
          </button>
        )}
      </nav>
      <Editor editor={editor}>
        <EditorSurface />
        <div className='flex border-t border-border px-2 py-1'>
          <button
            type='button'
            onClick={() => setSaved(JSON.stringify(editor.getSchema(), null, 2))}
          >
            保存
          </button>
          <UndoRedo />
        </div>
        {tool === 'schema' && <SchemaEditor onDone={() => setTool(undefined)} />}
        {tool === 'variables' && <GlobalVariablesEditor onDone={() => setTool(undefined)} />}
      </Editor>
      {tool === 'code' && <CodeEditor value={saved} language='json' readOnly />}
    </main>
  );
};
