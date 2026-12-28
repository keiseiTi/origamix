import { equalJson, type OrigamixPageSchema } from '@origamix/shared';
import type { EditorElementChange } from '../interfaces/editor-operation';
import { editorSnapshot } from './editor-snapshots';
import { elementPositions } from '../schema/element-tree';
import { reorderedIds } from './detect-element-moves';

export const describeEditorChanges = (
  before: OrigamixPageSchema,
  after: OrigamixPageSchema,
  movedElementId?: string,
): EditorElementChange[] => {
  const previous = elementPositions(before),
    next = elementPositions(after);
  const changes: EditorElementChange[] = [];
  const moved = new Set<string>();
  if (movedElementId) moved.add(movedElementId);
  else
    for (const [parentId, children] of Object.entries(after.layout.structure)) {
      if (equalJson(before.layout.structure[parentId], children)) continue;
      const sameParent = (id: string) =>
        previous.get(id)?.parentId === parentId && next.get(id)?.parentId === parentId;
      for (const id of reorderedIds(
        (before.layout.structure[parentId] ?? []).filter(sameParent),
        children.filter(sameParent),
      ))
        moved.add(id);
    }

  for (const [id, element] of Object.entries(before.elements)) {
    if (after.elements[id] || !previous.has(id)) continue;
    const parentId = previous.get(id)!.parentId;
    if (!after.elements[parentId]) continue;
    const ids = new Set<string>();
    const visit = (key: string): void => {
      ids.add(key);
      for (const child of before.layout.structure[key] ?? [])
        if (!after.elements[child]) visit(child);
    };
    visit(id);
    const bindings = before.bindElements.filter((binding) => ids.has(binding.id));
    const flows = new Set(bindings.map((binding) => binding.flowId));

    changes.push({
      type: 'elementRemove',
      element: editorSnapshot({ id, ...element }),
      previousPosition: previous.get(id)!,
      subtree: editorSnapshot({
        elements: Object.fromEntries([...ids].map((key) => [key, before.elements[key]!])),
        layout: {
          root: id,
          structure: Object.fromEntries(
            [...ids].map((key) => [
              key,
              (before.layout.structure[key] ?? []).filter((child) => ids.has(child)),
            ]),
          ),
        },
        flows: Object.fromEntries(Object.entries(before.flows).filter(([key]) => flows.has(key))),
        bindElements: bindings,
        extensions: {
          ...before.extensions,
          ...(before.extensions.flowGraph
            ? {
                flowGraph: Object.fromEntries(
                  Object.entries(before.extensions.flowGraph).filter(([key]) =>
                    ids.has(key.split('::')[0]!),
                  ),
                ),
              }
            : {}),
        },
      }),
    });
  }
  for (const [id, element] of Object.entries(after.elements)) {
    const old = before.elements[id];
    if (!old) {
      const position = next.get(id);
      if (position)
        changes.push({
          type: 'elementInsert',
          element: editorSnapshot({ id, ...element }),
          materialType: element.type,
          position,
        });
      continue;
    }
    const oldPosition = previous.get(id),
      position = next.get(id);
    if (
      oldPosition &&
      position &&
      (oldPosition.parentId !== position.parentId || moved.has(id)) &&
      !equalJson(oldPosition, position)
    )
      changes.push({ type: 'elementMove', elementId: id, previousPosition: oldPosition, position });
    const fields = [...new Set([...Object.keys(old.props), ...Object.keys(element.props)])].filter(
      (key) =>
        Object.hasOwn(old.props, key) !== Object.hasOwn(element.props, key) ||
        !equalJson(old.props[key], element.props[key]),
    );
    if (fields.length)
      changes.push({
        type: 'elementPropsChange',
        elementId: id,
        previousProps: editorSnapshot(old.props),
        props: editorSnapshot(element.props),
        fields,
      });
  }

  return changes;
};
