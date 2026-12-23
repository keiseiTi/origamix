import { equalJson, isPageSchema, type OrigamixPageSchema } from '@origamix/shared';
import { createStore } from 'zustand/vanilla';
import { historyPlugin } from '../plugins/history-plugin';
import { createEditorEvents } from './editor-events';
import type {
  EditorChangeOptions,
  EditorChangeSource,
  EditorOperations,
  EditorReadonly,
} from '../interfaces/editor-operation';

interface DocumentState {
  schema: OrigamixPageSchema;
  selectedId: string | null;
  readOnly: boolean;
  canUndo: boolean;
  canRedo: boolean;
  validateSchema?: (schema: OrigamixPageSchema) => void;
  transformSchema?: (
    before: OrigamixPageSchema,
    candidate: EditorReadonly<OrigamixPageSchema>,
    source: EditorChangeSource,
  ) => EditorReadonly<OrigamixPageSchema>;
  on: EditorOperations['on'];
  onCommit: (listener: () => void) => () => void;
  assertCanMutate: () => void;
  setSchema: (schema: OrigamixPageSchema, options?: EditorChangeOptions) => void;
  select: (id: string | null, source?: EditorChangeSource) => void;
  undo: () => void;
  redo: () => void;
}

export const createEditorCore = (
  schema: OrigamixPageSchema,
  materialTypes: readonly string[],
  limit = 100,
  environment: Pick<DocumentState, 'readOnly' | 'validateSchema'> = { readOnly: false },
) => {
  const events = createEditorEvents();
  const knownTypes = new Set(materialTypes);
  const history = historyPlugin.createSession(limit);
  let transforming = false;

  return createStore<DocumentState>((set, get) => {
    const assertCanMutate = (): void => {
      events.guard();
      if (transforming) throw new Error('不能在 Schema 转换或校验中嵌套修改');
      if (get().readOnly) throw new Error('当前不可编辑，草稿已保留');
    };
    const validate: (next: unknown) => asserts next is OrigamixPageSchema = (next) => {
      if (!isPageSchema(next)) throw new Error('编辑结果无效，原有草稿已保留');
      transforming = true;
      try {
        get().validateSchema?.(structuredClone(next));
      } finally {
        transforming = false;
      }
      if (
        knownTypes.size &&
        Object.values(next.elements).some((element) => !knownTypes.has(element.type))
      )
        throw new Error('编辑结果包含未知物料，原有草稿已保留');
    };
    const publishDocument = (next: OrigamixPageSchema, options: EditorChangeOptions) => {
      const { schema: before, selectedId: previousElementId } = get();
      const elementId =
        previousElementId && next.elements[previousElementId] ? previousElementId : null;
      set({ schema: next, selectedId: elementId, ...history.status() });
      events.change(before, next, options, { previousElementId, elementId });
    };

    return {
      schema: structuredClone(schema),
      selectedId: null,
      ...environment,
      ...history.status(),
      on: events.on,
      onCommit: (listener) => events.on('commit', listener),
      assertCanMutate,
      setSchema: (candidate, options = {}) => {
        assertCanMutate();
        const current = get().schema;
        if (equalJson(current, candidate)) return;
        let next: EditorReadonly<OrigamixPageSchema> = structuredClone(candidate);
        const transform = get().transformSchema;
        if (transform) {
          transforming = true;
          try {
            next = transform(current, next, options.source ?? 'panel');
          } finally {
            transforming = false;
          }
          if (equalJson(current, next)) return;
        }
        validate(next);
        history.record(current, next, options.historyGroup);
        publishDocument(next, options);
      },
      select: (selectedId, source = 'canvas') => {
        events.guard();
        if (transforming) throw new Error('不能在 Schema 转换或校验中嵌套修改');
        const previousElementId = get().selectedId;
        if (selectedId && !get().schema.elements[selectedId]) throw new Error('元素不存在');
        set({ selectedId });
        events.selection(previousElementId, selectedId, source);
      },
      undo: () => {
        assertCanMutate();
        const previous = history.undo(get().schema, validate);
        if (previous) publishDocument(previous, { source: 'history' });
      },
      redo: () => {
        assertCanMutate();
        const next = history.redo(get().schema, validate);
        if (next) publishDocument(next, { source: 'history' });
      },
    };
  });
};
