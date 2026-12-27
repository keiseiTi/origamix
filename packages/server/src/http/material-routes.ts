import { Type } from '@sinclair/typebox';
import {
  isMaterialPackage,
  materialKey,
  schemaMaterial,
  MATERIAL_CONTRACT_VERSION,
  type MaterialPackage,
} from '@origamix/shared';
import { antdBlocks } from '@origamix/materials/antd/manifest';
import type { ServerExtensions } from './extensions';
import type { Library } from '../materials/repository';
import { invalid, notFound } from '../errors';

const builtin = antdBlocks.map((block) => schemaMaterial(block, MATERIAL_CONTRACT_VERSION));
const key = Type.String({ minLength: 1, maxLength: 165 });
const projectId = Type.String({ pattern: '^project_[A-Za-z0-9_-]+$' });
const strict = { additionalProperties: false };
export const withMaterialRoutes = (
  library: Library,
  projects: {
    installedMaterials: (id: string) => Promise<MaterialPackage[]>;
    installMaterial: (id: string, item: MaterialPackage) => Promise<void>;
  },
  extensions?: ServerExtensions,
): ServerExtensions => ({
  ...extensions,
  routes: [
    ({ post }) => {
      post('materials/list', Type.Object({}, strict), async () => ({
        builtin,
        items: await library.list(),
      }));
      post('materials/publish', Type.Object({ item: Type.Unknown() }, strict), async ({ body }) => {
        const item = body.item;
        if (!isMaterialPackage(item) || builtin.some((m) => m.name === item.name))
          throw invalid('请检查物料包结构、语义化版本和保留名称');
        await library.publish(item);
        return { key: materialKey(item) };
      });
      post('materials/remove', Type.Object({ key }, strict), async ({ body }) => {
        await library.remove(body.key);
        return { removed: true };
      });
      post('materials/installed', Type.Object({ projectId }, strict), ({ body }) =>
        projects.installedMaterials(body.projectId),
      );
      post('materials/install', Type.Object({ projectId, key }, strict), async ({ body }) => {
        const item = (await library.list()).find((m) => materialKey(m) === body.key);
        if (!item) throw notFound('物料版本不存在');
        await projects.installMaterial(body.projectId, item);
        return { installed: true };
      });
    },
    ...(extensions?.routes ?? []),
  ],
});
