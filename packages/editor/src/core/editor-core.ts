import { removeElement } from '../schema/remove-element';
import { setElementProps } from '../schema/element-mutations';
import {
  equalJson,
  syncMaterialImports,
  isPageSchema,
  type OrigamixPageSchema,
} from '@origamix/shared';

import { historyPlugin } from '../plugins/history-plugin';
import { createEditorEvents } from './editor-events';
import type {
  EditorChangeOptions,
  EditorChangeSource,
  EditorOperations,
  EditorReadonly,
} from '../interfaces/editor-operation';

export interface DocumentState {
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
  removeElement: (id: string, options?: EditorChangeOptions) => void;
  updateElementProps: (
    id: string,
    props: Record<string, unknown>,
    options?: EditorChangeOptions,
  ) => void;
  setSchema: (schema: OrigamixPageSchema, options?: EditorChangeOptions) => void;
  selectElement: (id: string | null, source?: EditorChangeSource) => void;
  undo: () => void;
  redo: () => void;
}

export type DocumentUpdate = Pick<DocumentState, 'selectedId'> &
  Partial<Pick<DocumentState, 'schema' | 'canUndo' | 'canRedo'>>;

export const createDocumentSlice = (
  schema: OrigamixPageSchema,
  materialTypes: readonly string[],
  limit: number,
  get: () => DocumentState,
  publish: (update: DocumentUpdate, reason: 'selection' | 'document') => void,
): DocumentState => {
  const events = createEditorEvents();
  const knownTypes = new Set(materialTypes);
  const history = historyPlugin.createSession(limit);
  let transforming = false;

  const assertOutsideCallback = (): void => {
    events.guard();
    if (transforming) throw new Error('不能在 Schema 转换或校验中嵌套修改');
  };
  const assertCanMutate = (): void => {
    assertOutsideCallback();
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
    publish({ schema: next, selectedId: elementId, ...history.status() }, 'document');
    events.change(before, next, options, { previousElementId, elementId });
  };

  // Transform only new edits. History entries already contain the transformed document.
  const prepareChange = (
    current: OrigamixPageSchema,
    candidate: OrigamixPageSchema,
    source?: EditorChangeSource,
  ) => {
    if (equalJson(current, candidate)) return;
    let next: EditorReadonly<OrigamixPageSchema> = structuredClone(candidate);
    const transform = get().transformSchema;
    if (transform) {
      transforming = true;
      try {
        next = transform(current, next, source ?? 'panel');
      } finally {
        transforming = false;
      }
      if (equalJson(current, next)) return;
    }
    if (
      current.imports ||
      Object.values(next.elements).some(
        (e) => e.type.startsWith('code_') || e.type === 'schemaReference',
      )
    ) {
      const updated = structuredClone(next) as OrigamixPageSchema;
      syncMaterialImports(updated);
      next = updated;
    }
    validate(next);
    return next;
  };
  const replay = (direction: 'undo' | 'redo') => {
    assertCanMutate();
    const next = history[direction](get().schema, validate);
    if (next) publishDocument(next, { source: 'history' });
  };

  return {
    schema: structuredClone(schema),
    selectedId: null,
    readOnly: false,
    ...history.status(),
    on: events.on,
    onCommit: (listener) => events.on('commit', listener),
    assertCanMutate,
    removeElement: (id, options) =>
      get().setSchema(removeElement(get().schema, id).schema, options),
    updateElementProps: (id, props, options) =>
      get().setSchema(setElementProps(get().schema, id, props).schema, options),
    setSchema: (candidate, options = {}) => {
      assertCanMutate();
      const current = get().schema;
      const next = prepareChange(current, candidate, options.source);
      if (!next) return;
      history.record(current, next, options.historyGroup);
      publishDocument(next, options);
    },
    selectElement: (selectedId, source = 'canvas') => {
      assertOutsideCallback();
      const previousElementId = get().selectedId;
      if (selectedId && !get().schema.elements[selectedId]) throw new Error('元素不存在');
      publish({ selectedId }, 'selection');
      events.selection(previousElementId, selectedId, source);
    },
    undo: () => replay('undo'),
    redo: () => replay('redo'),
  };
};
