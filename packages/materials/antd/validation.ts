import type { OrigamixPageSchema } from '@origamix/shared';
import { validateElement, error, isRecord, type MaterialPropertyIssue } from './element-validation';
export { validateAntdMaterialProps, type MaterialPropertyIssue } from './element-validation';
export const validateAntdMaterialSemantics = (
  schema: OrigamixPageSchema,
): MaterialPropertyIssue[] => {
  const errors: MaterialPropertyIssue[] = [];
  const parentById = new Map<string, string>();
  for (const [parent, children] of Object.entries(schema.layout.structure)) {
    for (const child of children) if (!parentById.has(child)) parentById.set(child, parent);
  }
  for (const [id, element] of Object.entries(schema.elements)) {
    validateElement(id, element, errors);
    if (element.props.layoutPosition === 'absolute') {
      const parentId = parentById.get(id);
      const parent = parentId ? schema.elements[parentId] : undefined;
      if (!parent || parent.props.layoutMode !== 'absolute')
        errors.push(
          error(
            'INVALID_MATERIAL_PROPS',
            `/elements/${id}/props/layoutPosition`,
            '绝对定位元素必须位于自由定位容器内',
            id,
            element.type,
          ),
        );
    }
  }
  for (const [parentId, childIds] of Object.entries(schema.layout.structure)) {
    const parent = schema.elements[parentId];
    if (!parent) continue;
    if (parent.type === 'tabs' && Array.isArray(parent.props.items)) {
      const keys = new Set(parent.props.items.filter(isRecord).map((item) => item.key));
      if (childIds.length && !keys.size)
        errors.push(
          error(
            'INVALID_MATERIAL_PROPS',
            `/elements/${parentId}/props/items`,
            'Tabs with child content must retain at least one tab',
            parentId,
            parent.type,
          ),
        );
      for (const childId of childIds) {
        const key = schema.elements[childId]?.props.tabKey;
        if (typeof key === 'string' && !keys.has(key))
          errors.push(
            error(
              'INVALID_MATERIAL_PROPS',
              `/elements/${childId}/props/tabKey`,
              'Child content must belong to an existing parent tab',
              childId,
              schema.elements[childId]!.type,
            ),
          );
      }
    }
    if (parent.type === 'form') {
      const fieldNames = new Set<string>();
      const visited = new Set<string>();
      const visit = (ids: readonly string[]) => {
        for (const childId of ids) {
          if (visited.has(childId)) continue;
          visited.add(childId);
          const child = schema.elements[childId];
          if (!child || child.type === 'form') continue;
          const name = child.props.fieldName;
          if (typeof name === 'string' && name) {
            if (fieldNames.has(name))
              errors.push(
                error(
                  'INVALID_MATERIAL_PROPS',
                  `/elements/${childId}/props/fieldName`,
                  'Form field names must be unique',
                  childId,
                  child.type,
                ),
              );
            fieldNames.add(name);
          }
          visit(schema.layout.structure[childId] ?? []);
        }
      };
      visit(childIds);
    }
  }
  return errors;
};
