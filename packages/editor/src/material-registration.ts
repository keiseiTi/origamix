import {
  compileJsonSchema,
  equalJson,
  isPageSchema,
  type OrigamixPageSchema,
} from '@origamix/shared';
import type { EditorMaterialRegistration } from './interfaces/editor';
import type { EditorPlugin } from './interfaces/plugin';
import { extendEditorMaterial } from './plugins/material-plugins';

import { snapshotEditorPlugins } from './plugins/plugin-host';

export const prepareEditorMaterials = (
  registration: EditorMaterialRegistration,
  initialSchema: OrigamixPageSchema,
  hostPlugins: readonly EditorPlugin[] = [],
) => {
  const catalog = registration.catalog.materials;
  const manifests = new Map(catalog.map((manifest) => [manifest.type, manifest]));
  if (manifests.size !== catalog.length) throw new Error('物料 Manifest 类型重复');
  const plugins = snapshotEditorPlugins([...hostPlugins, ...(registration.plugins ?? [])]);

  const roots = registration.rootMaterials ?? [];
  const rootTypes = new Set(roots.map(({ type }) => type));
  const defaults = [...roots, ...registration.groups.flatMap((group) => group.children)];
  const registered = new Map(defaults.map((material) => [material.type, material]));
  if (registered.size !== defaults.length) throw new Error('编辑物料类型重复');

  const validators = new Map<string, ReturnType<typeof compileJsonSchema>>();

  const materials = defaults.map((material) => {
    const manifest = manifests.get(material.type);
    if (!manifest) throw new Error(`物料 ${material.type} 缺少 Manifest`);
    const validate = compileJsonSchema(manifest.propsSchema);
    const extended = extendEditorMaterial(material, manifest, plugins);
    if (
      !validate(manifest.defaultProps) ||
      !equalJson(manifest.defaultProps, extended.defaultProps ?? {})
    )
      throw new Error(`物料 ${material.type} 的默认属性不符合 Manifest`);
    validators.set(material.type, validate);
    registered.set(material.type, extended);
    return extended;
  });

  const groups = registration.groups
    .filter((group) => !group.hidden)
    .map(({ title, children }) => ({
      title,
      children: children.map(({ type }) => registered.get(type)!),
    }));

  const validateSchema = (schema: OrigamixPageSchema) => {
    const root = schema.layout.root;
    for (const [id, element] of Object.entries(schema.elements)) {
      const validate = validators.get(element.type);
      if (!validate) throw new Error(`元素 ${id} 使用了未注册的物料 ${element.type}`);
      if (!validate(element.props))
        throw new Error(
          `元素 ${id}（${element.type}）的属性不符合 Manifest：${validate.errors?.[0]?.instancePath || 'props'} ${validate.errors?.[0]?.message ?? ''}`,
        );
      if (id !== root && rootTypes.has(element.type))
        throw new Error(`根物料 ${element.type} 只能用于文档根节点`);
    }
    for (const [parentId, childIds] of Object.entries(schema.layout.structure)) {
      if (!childIds.length) continue;
      const parent = schema.elements[parentId]!;
      if (!manifests.get(parent.type)!.acceptsChildren)
        throw new Error(`物料 ${parent.type} 不接受子节点`);
      for (const id of childIds) {
        const { type } = schema.elements[id]!;
        const manifest = manifests.get(type)!;
        if (
          (manifest.role === 'overlay' && parentId !== root) ||
          (manifest.allowedParentTypes && !manifest.allowedParentTypes.includes(parent.type))
        )
          throw new Error(`物料 ${type} 不能放置在 ${parent.type} 下`);
      }
    }
  };

  if (!isPageSchema(initialSchema)) throw new Error('初始页面 Schema 无效');

  validateSchema(initialSchema);

  return {
    groups,
    materials,
    catalog,
    plugins,
    blocks: registration.blocks,
    rootMaterialTypes: [...rootTypes],
    validateSchema,
  };
};
