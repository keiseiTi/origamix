import { selectActiveElement } from '@/session/selectors';
import { extendEditorMaterial } from '@/plugins/material-plugins';
import type { MaterialManifest } from '@origamix/shared';
import type { EditorPlugin } from '@/interfaces/plugin';
import type { EditorEvents } from '@/interfaces/editor-operation';
import { describe, expect, it, vi } from 'vitest';
import { SCHEMA_VERSION, type OrigamixPageSchema } from '@origamix/shared';
import { createEditorStore } from '@/session/editor-store';
import { createEditorCommands } from '@/session/editor-instance';
import { SchemaUtils } from '@/schema/schema-utils';

const document = (): OrigamixPageSchema => ({
  elements: {
    root: { type: 'container', props: {} },
    button: { type: 'button', props: { text: 'before' } },
  },
  layout: { root: 'root', structure: { root: ['button'] } },
  flows: {
    click: {
      startId: 'start',
      nodes: { start: { id: 'start', type: 'start', props: {}, prev: [], next: [] } },
    },
  },
  bindElements: [{ id: 'button', event: 'onClick', flowId: 'click' }],
  context: { globalVariables: [] },
  extensions: {
    origamix: { schemaVersion: SCHEMA_VERSION },
    flowGraph: { 'button::onClick': { nodes: [] } },
  },
});

const materials = [
  { type: 'container', title: 'Container', Component: () => null, acceptsChildren: true },
  { type: 'button', title: 'Button', Component: () => null, defaultProps: { text: 'default' } },
];

it('edits, rejects an invalid material and replays history without a view', () => {
  const core = createEditorStore(document(), materials);
  const { setSchema, undo, redo } = core.getState();
  const candidate = document();
  candidate.elements.button!.props.text = 'updated';
  setSchema(candidate);
  const invalid = structuredClone(candidate);
  invalid.elements.button!.type = 'unregistered';
  expect(() => setSchema(invalid)).toThrow('未知物料');
  expect(core.getState().schema).toEqual(candidate);
  undo();
  expect(core.getState().schema).toEqual(document());
  redo();
  expect(core.getState().schema).toEqual(candidate);
});

it('transforms an edit once and validates every history replay', () => {
  const core = createEditorStore(document(), materials);
  const validateSchema = vi.fn();
  const transformed = document();
  transformed.elements.button!.props.text = 'normalized';
  const transformSchema = vi.fn(() => transformed);
  core.setState({ transformSchema, validateSchema });
  const { updateElementProps, undo, redo } = core.getState();
  updateElementProps('button', { text: 'raw' });
  undo();
  expect(core.getState().schema).toEqual(document());
  redo();
  expect(core.getState().schema).toEqual(transformed);
  expect(transformSchema).toHaveBeenCalledTimes(1);
  expect(validateSchema).toHaveBeenCalledTimes(3);
});

it('replays a merged edit atomically and keeps both history stacks on rejection', () => {
  const core = createEditorStore(document(), materials);
  const { setSchema, undo, redo } = core.getState();
  const first = document();
  first.elements.button!.props.text = 'editing';
  const final = document();
  final.elements.button!.props.text = 'finished';
  setSchema(first, { historyGroup: 'button:text' });
  setSchema(final, { historyGroup: 'button:text' });

  core.setState({
    validateSchema: () => {
      throw new Error('Rejected history');
    },
  });
  expect(() => undo()).toThrow('Rejected history');
  expect(core.getState()).toMatchObject({ schema: final, canUndo: true, canRedo: false });

  core.setState({ validateSchema: undefined });
  undo();
  expect(core.getState().schema).toEqual(document());

  core.setState({
    validateSchema: () => {
      throw new Error('Rejected history');
    },
  });
  expect(() => redo()).toThrow('Rejected history');
  expect(core.getState()).toMatchObject({ schema: document(), canUndo: false, canRedo: true });

  core.setState({ validateSchema: undefined });
  redo();
  expect(core.getState().schema).toEqual(final);

  setSchema(first, { historyGroup: 'button:text' });
  setSchema(final, { historyGroup: 'button:text' });
  undo();
  expect(core.getState().schema).toEqual(document());
});

it('ignores a view transition that finishes after the editor detaches', async () => {
  const first = createEditorStore(document(), []);
  const firstCommands = createEditorCommands(first);
  const detach = firstCommands.connect();
  let finishFlush!: () => void;
  firstCommands.updateCallbacks({
    beforeViewChange: () =>
      new Promise<void>((resolve) => {
        finishFlush = resolve;
      }),
  });
  const switching = firstCommands.editor.setMode('logic');
  detach();
  const second = createEditorStore(document(), []);
  const detachSecond = createEditorCommands(second).connect();
  finishFlush();
  await expect(switching).rejects.toThrow('编辑会话已切换');
  expect(() => firstCommands.editor.setSchema(document())).toThrow('unavailable');
  expect(second.getState().mode).toBe('view');
  detachSecond();
});

// Plugin mutations introduce a browser-owned path into Working; Server cannot prove
// local atomicity, immutable notifications or observer/session isolation.
describe('public editor operations', () => {
  it('notifies the host once per accepted draft and prevents nested writes', () => {
    const store = createEditorStore(document(), materials);
    const { editor, connect } = createEditorCommands(store);
    const detach = connect();
    const values: unknown[] = [];
    const nested = vi.fn(() => editor.updateElementProps('button', { text: 'nested' }));
    const stop = store.getState().onCommit(() => {
      values.push(editor.getElement('button')?.props.text);
      try {
        nested();
      } catch {
        return;
      }
    });
    editor.selectElement('button');
    editor.updateElementProps('button', { text: 'after' });
    editor.updateElementProps('button', { text: 'after' });
    expect(() =>
      editor.insertElement({ materialType: 'missing', position: { parentId: 'root' } }),
    ).toThrow();
    editor.undo();
    editor.redo();
    stop();
    editor.undo();
    expect(values).toEqual(['after', 'before', 'after']);
    expect(nested.mock.results.map((result) => result.type)).toEqual(['throw', 'throw', 'throw']);
    detach();
  });
  it('isolates retained validation inputs from accepted edits and replay', () => {
    let captured = document();
    const store = createEditorStore(document(), materials, 100, {
      validateSchema: (schema) => {
        captured = schema;
      },
    });
    const { editor, connect } = createEditorCommands(store);
    const detach = connect();
    editor.updateElementProps('button', { text: 'edited' });
    captured.elements.button!.props.text = 'outside';
    expect(editor.getElement('button')?.props.text).toBe('edited');
    store.getState().undo();
    captured.elements.button!.props.text = 'outside';
    expect(editor.getElement('button')?.props.text).toBe('before');
    detach();
  });
  it('refreshes the selected material after replacement', () => {
    const store = createEditorStore(document(), [
      ...materials,
      { type: 'label', title: 'Label', Component: () => null },
    ]);
    const { editor, connect } = createEditorCommands(store);
    const detach = connect();
    editor.selectElement('button');
    const next = document();
    next.elements.button!.type = 'label';
    editor.setSchema(next);
    expect(selectActiveElement(store.getState())?.material.type).toBe('label');
    detach();
  });
  it('tracks overlay ancestry through moves and replay while respecting manual close', () => {
    const store = createEditorStore(document(), [
      ...materials,
      {
        type: 'dialog',
        title: 'Dialog',
        Component: () => null,
        acceptsChildren: true,
        editorConfig: { presentation: 'overlay' },
      },
    ]);
    const { editor, connect } = createEditorCommands(store);
    const detach = connect();
    const id = editor.insertElement({ materialType: 'dialog', position: { parentId: 'root' } });
    editor.selectElement('button');
    editor.moveElement({ elementId: 'button', position: { parentId: id } });
    expect(store.getState().openOverlayIds).toEqual([id]);
    store.getState().undo();
    expect(store.getState().openOverlayIds).toEqual([]);
    store.getState().redo();
    expect(store.getState().openOverlayIds).toEqual([id]);
    store.getState().closeOverlay(id);
    editor.updateElementProps('button', { text: 'changed' });
    expect(store.getState().openOverlayIds).toEqual([]);
    detach();
  });
  it('honors the latest mode request even when the requested mode is already active', async () => {
    const store = createEditorStore(document(), materials);
    let finish!: () => void;
    const { editor, connect } = createEditorCommands(store, {
      beforeViewChange: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    });
    const detach = connect();
    const pending = editor.setMode('logic');
    await editor.setMode('view');
    finish();
    await pending;
    expect(store.getState().mode).toBe('view');
    detach();
  });
  it('ignores repeated disposal of a previous connection', () => {
    const { editor, connect } = createEditorCommands(createEditorStore(document(), materials));
    const first = connect();
    first();
    const second = connect();
    first();
    expect(() => editor.getSchema()).not.toThrow();
    second();
  });
  it('keeps separated edits distinct after a wall clock rollback', () => {
    vi.useFakeTimers();
    try {
      const core = createEditorStore(document(), []);
      const change = (text: string) => {
        const next = document();
        next.elements.button!.props.text = text;
        core.getState().setSchema(next, { historyGroup: 'text' });
      };
      change('first');
      vi.advanceTimersByTime(1000);
      vi.setSystemTime(Date.now() - 60000);
      change('second');
      core.getState().undo();
      expect(core.getState().schema.elements.button!.props.text).toBe('first');
    } finally {
      vi.useRealTimers();
    }
  });
  it('uses the shared draft/history path and reports actual positions without shifted-sibling moves', () => {
    const changes: EditorEvents['change'][] = [];
    const inserts: EditorEvents['elementInsert'][] = [];
    const removes: EditorEvents['elementRemove'][] = [];
    const moves: EditorEvents['elementMove'][] = [];
    const props: EditorEvents['elementPropsChange'][] = [];
    const store = createEditorStore(document(), materials);
    const { editor, connect } = createEditorCommands(store);
    const detach = connect();
    editor.on('change', (event) => changes.push(event));
    editor.on('elementInsert', (event) => {
      expect(editor.getElement(event.element.id)).toBeTruthy();
      inserts.push(event);
    });
    editor.on('elementRemove', (event) => removes.push(event));
    editor.on('elementMove', (event) => moves.push(event));
    editor.on('elementPropsChange', (event) => props.push(event));
    const id = editor.insertElement({ materialType: 'button', position: { beforeId: 'button' } });
    expect(inserts[0]).toMatchObject({
      source: 'plugin',
      materialType: 'button',
      element: { id, props: { text: 'default' } },
      position: { parentId: 'root', index: 0 },
    });
    expect(changes[0]!.transactionId).toBe(inserts[0]!.transactionId);
    expect(changes[0]!.changes.map((change) => change.type)).toEqual(['elementInsert']);
    expect(Object.isFrozen(editor.getSchema().elements[id]!.props)).toBe(true);
    const patch = { nested: { value: 1 } };
    editor.updateElementProps(id, patch);
    patch.nested.value = 99;
    expect(editor.getElement(id)!.props.nested).toEqual({ value: 1 });
    editor.removeElementProps(id, ['nested']);
    expect(editor.getElement(id)!.props).toEqual({ text: 'default' });
    expect(props).toHaveLength(2);
    editor.moveElement({ elementId: id, position: { afterId: 'button' } });
    expect(changes.at(-1)!.changes).toEqual([
      {
        type: 'elementMove',
        elementId: id,
        previousPosition: { parentId: 'root', index: 0 },
        position: { parentId: 'root', index: 1 },
      },
    ]);
    expect(moves).toHaveLength(1);
    const accepted = changes.length;
    const beforeInvalid = store.getState().schema;
    expect(() =>
      editor.insertElement({ materialType: 'missing', position: { parentId: 'root' } }),
    ).toThrow('未知物料');
    expect(() => editor.moveElement({ elementId: id, position: { parentId: 'button' } })).toThrow(
      '不允许',
    );
    expect(() =>
      editor.insertElement({ materialType: 'button', position: { parentId: 'root', index: -1 } }),
    ).toThrow('索引');
    expect(changes).toHaveLength(accepted);
    expect(store.getState().schema).toBe(beforeInvalid);
    editor.selectElement(id);
    expect(editor.getSelectedElement()!.id).toBe(id);
    expect(editor.getParent(id)!.id).toBe('root');
    expect(editor.getAncestors(id).map((element) => element.id)).toEqual(['root']);
    editor.removeElement(id);
    expect(removes[0]).toMatchObject({
      element: { id },
      previousPosition: { parentId: 'root', index: 1 },
      subtree: { elements: { [id]: { type: 'button' } } },
    });
    expect(editor.getSelectedElement()).toBeNull();
    editor.undo();
    expect(editor.getElement(id)).toBeTruthy();
    expect(changes.at(-1)!.source).toBe('history');
    const containerId = editor.insertElement({
      materialType: 'container',
      position: { parentId: 'root' },
    });
    editor.moveElement({ elementId: 'button', position: { parentId: containerId } });
    expect(() =>
      editor.moveElement({ elementId: containerId, position: { parentId: containerId } }),
    ).toThrow('自身子树');
    const removedBefore = removes.length;
    editor.removeElement(containerId);
    expect(removes).toHaveLength(removedBefore + 1);
    expect(Object.keys(removes.at(-1)!.subtree.elements).sort()).toEqual(
      [containerId, 'button'].sort(),
    );
    expect(removes.at(-1)!.subtree.flows.click).toBeTruthy();
    expect(editor.getSchema().bindElements).toEqual([]);
    detach();
  });

  it('applies plugin transformations before validation and cleans up scoped commands', () => {
    let scopedEditor: import('@/interfaces/editor-instance').EditorInstance | undefined;
    const cleanup = vi.fn();
    const accepted = vi.fn();
    const validateSchema = (candidate: OrigamixPageSchema) => {
      if (candidate.elements.button?.props.text === 'normalized:rejected')
        throw new Error('Invalid value');
    };
    const store = createEditorStore(document(), materials, 100, {
      validateSchema,
      plugins: [
        {
          id: 'normalize',
          setup: ({ editor }) => {
            scopedEditor = editor;
            editor.on('change', accepted);
            return cleanup;
          },
          schema: {
            beforeChange: ({ candidate }) => {
              const snapshot = structuredClone(candidate) as OrigamixPageSchema;
              const button = snapshot.elements.button!;
              button.props.text = `normalized:${button.props.text}`;
              return snapshot;
            },
          },
        },
      ],
    });
    const { editor, connect } = createEditorCommands(store);
    const detach = connect();
    editor.updateElementProps('button', { text: 'accepted' });
    expect(editor.getElement('button')?.props.text).toBe('normalized:accepted');
    editor.undo();
    expect(() => editor.updateElementProps('button', { text: 'rejected' })).toThrow(
      'Invalid value',
    );
    expect(accepted).toHaveBeenCalledTimes(2);
    expect(editor.getSchema()).toEqual(document());
    expect(store.getState().canRedo).toBe(true);
    editor.redo();
    expect(editor.getElement('button')?.props.text).toBe('normalized:accepted');
    const scopedEditorBeforeDetach = scopedEditor;
    detach();
    expect(cleanup).toHaveBeenCalledOnce();
    const detachAgain = connect();
    expect(() => scopedEditorBeforeDetach!.undo()).toThrow('unavailable');
    detachAgain();
  });

  it('isolates failed/reentrant observers and unsubscribes them at the session boundary', () => {
    const observerError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const observed: string[] = [];
      let reentrantError: unknown;
      let immutableError: unknown;
      const first = createEditorStore(document(), materials);
      const { editor, connect } = createEditorCommands(first);
      const detach = connect();
      editor.on('elementInsert', (event) => {
        try {
          editor.removeElement('button');
        } catch (error) {
          reentrantError = error;
        }
        try {
          (event.element.props as Record<string, unknown>).text = 'tampered';
        } catch (error) {
          immutableError = error;
        }
        throw new Error('observer failure');
      });
      editor.on('elementInsert', (event) => observed.push(event.element.id));
      // The canvas uses the same accepted-snapshot entry, with drag source metadata.
      const inserted = SchemaUtils.insertElement(first.getState().schema, 'root', {
        id: 'dragged',
        type: 'button',
      }).schema;
      first.getState().setSchema(inserted, { source: 'drag' });
      expect(observed).toEqual(['dragged']);
      expect(reentrantError).toBeInstanceOf(Error);
      expect((reentrantError as Error).message).toContain('同步修改');
      expect(immutableError).toBeInstanceOf(TypeError);
      expect(first.getState().schema.elements.dragged).toBeTruthy();
      detach();
      const second = createEditorStore(document(), materials, 100, { readOnly: true });
      const secondCommands = createEditorCommands(second);
      const detachSecond = secondCommands.connect();
      expect(() => editor.getSchema()).toThrow('unavailable');
      expect(() => editor.on('change', () => undefined)).toThrow('unavailable');
      expect(() => secondCommands.editor.removeElement('button')).toThrow('不可编辑');
      first.getState().setSchema(document());
      first.getState().setSchema(inserted);
      expect(observed).toEqual(['dragged']);
      expect(second.getState().canUndo).toBe(false);
      detachSecond();
    } finally {
      observerError.mockRestore();
    }
  });
});

// The Server cannot prove editor plugins address only the installed material protocol.
it('composes material contributions right-to-left and rejects undeclared fields before edits', () => {
  const material = { type: 'input', title: 'Input', Component: () => null };
  const manifest: MaterialManifest = {
    type: 'input',
    title: 'Input',
    version: '1.0.0',
    description: '',
    keywords: [],
    role: 'input',
    propsSchema: {
      type: 'object',
      properties: { fieldLabel: { type: 'string' }, fieldRequired: { type: 'boolean' } },
      additionalProperties: false,
    },
    defaultProps: {},
    acceptsChildren: false,
    context: { variables: [], actions: [], events: [] },
    usage: '',
    constraints: [],
  };
  const seen: string[] = [];
  const plugins: EditorPlugin[] = [
    {
      id: 'B',
      material: {
        extend: ({ material: current }) => {
          seen.push(...(current.editorConfig?.panels ?? []).map((panel) => panel.id!));
          return { panels: [{ id: 'B', configs: [{ field: 'fieldRequired' }] }] };
        },
      },
    },
    {
      id: 'C',
      material: { extend: () => ({ panels: [{ id: 'C', configs: [{ field: 'fieldLabel' }] }] }) },
    },
  ];
  const resolved = extendEditorMaterial(material, manifest, plugins);
  expect(seen).toEqual(['C']);
  expect(resolved.editorConfig?.panels?.map((panel) => panel.id)).toEqual(['C', 'B']);
  expect(() =>
    extendEditorMaterial(material, manifest, [
      {
        id: 'invalid',
        material: { extend: () => ({ panels: [{ configs: [{ field: 'unregistered' }] }] }) },
      },
    ]),
  ).toThrow('未在 Manifest 中声明');
  expect(() =>
    extendEditorMaterial(material, manifest, [
      { id: 'invalid', material: { extend: () => ({ defaultProps: { unregistered: true } }) } },
    ]),
  ).toThrow('未在 Manifest 中声明');
  expect(material).not.toHaveProperty('editorConfig');
  expect(manifest.propsSchema.properties).not.toHaveProperty('unregistered');
});
