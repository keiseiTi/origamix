import type { CreateEditorOptions } from '../interfaces/editor';
import type { EditorInstance } from '../interfaces/editor-instance';
import { prepareEditorMaterials } from '../material-registration';
import { createEditorCommands } from './editor-instance';
import { createEditorStore } from './editor-store';

export type EditorSession = ReturnType<typeof createEditorSessionState>;
const sessions = new WeakMap<EditorInstance, EditorSession>();

export const createEditorSession = (options: CreateEditorOptions) => {
  const session = createEditorSessionState(options);
  sessions.set(session.editor, session);
  return session;
};

export const getEditorSession = (editor: EditorInstance) => {
  const session = sessions.get(editor);
  if (!session) throw new Error('请使用 useEditor 创建编辑器实例');
  return session;
};

const assembleMaterials = (initial: CreateEditorOptions) => {
  try {
    return {
      assembly: prepareEditorMaterials(initial.materials, initial.initialSchema, initial.plugins),
    };
  } catch (reason) {
    return { error: reason instanceof Error ? reason.message : '页面物料装配失败' };
  }
};

const createEditorSessionState = (initial: CreateEditorOptions) => {
  const { assembly, error } = assembleMaterials(initial);
  let options = initial;
  const validateSchema = (schema: CreateEditorOptions['initialSchema']) => {
    assembly?.validateSchema(schema);
    options.validateSchema?.(schema);
  };
  const store = createEditorStore(initial.initialSchema, assembly?.materials ?? [], 100, {
    plugins: assembly?.plugins,
    materialCatalog: assembly?.catalog ?? [],
    rootMaterialTypes: assembly?.rootMaterialTypes ?? [],
    blocks: assembly?.blocks ?? [],
    mode: initial.initialMode ?? 'view',
    validateSchema,
  });
  const commands = createEditorCommands(store, initial);

  const updateOptions = (next: CreateEditorOptions) => {
    options = next;
    const current = store.getState();
    const theme = next.theme ?? 'light';
    const readOnly = next.readOnly ?? false;
    const { targetSelection, pageNavigation, readOnlyMessage } = next;
    if (
      current.theme !== theme ||
      current.readOnly !== readOnly ||
      current.targetSelection !== targetSelection ||
      current.pageNavigation !== pageNavigation ||
      current.readOnlyMessage !== readOnlyMessage
    )
      store.setState({ theme, readOnly, targetSelection, pageNavigation, readOnlyMessage });
    commands.updateCallbacks(next);
  };

  updateOptions(initial);

  return {
    error,
    groups: assembly?.groups ?? [],
    editor: commands.editor,
    store,
    updateOptions,
    connect: () => {
      const disconnect = commands.connect();
      const unsubscribe = store.getState().onCommit(() => {
        const { schema, mode } = store.getState();
        return options.onChange?.(structuredClone(schema), { mode });
      });
      return () => {
        unsubscribe();
        disconnect();
      };
    },
  };
};
