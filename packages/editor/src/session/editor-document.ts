import type { CreateEditorOptions } from '../interfaces/editor';
import type { EditorInstance } from '../interfaces/editor-instance';
import { prepareEditorMaterials } from '../material-registration';
import { createEditorCommands } from './editor-instance';
import { createEditorStore } from './editor-store';

const documents = new WeakMap<EditorInstance, ReturnType<typeof createEditorDocumentState>>();

export const createEditorDocument = (options: CreateEditorOptions) => {
  const document = createEditorDocumentState(options);
  documents.set(document.editor, document);
  return document;
};

export const getEditorDocument = (editor: EditorInstance) => {
  const document = documents.get(editor);
  if (!document) throw new Error('请使用 useEditor 创建编辑器实例');
  return document;
};

const createEditorDocumentState = (initial: CreateEditorOptions) => {
  const result = (() => {
    try {
      return {
        assembly: prepareEditorMaterials(initial.materials, initial.initialSchema, initial.plugins),
      };
    } catch (reason) {
      return { error: reason instanceof Error ? reason.message : '页面物料装配失败' };
    }
  })();
  const { assembly } = result;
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
  store.setState({ editor: commands.editor });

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
    ...result,
    editor: commands.editor,
    store,
    updateOptions,
    connect: () => {
      const disconnect = commands.connect();
      const unsubscribe = store.getState().on('change', () => {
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
