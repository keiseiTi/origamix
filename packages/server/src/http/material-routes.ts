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
import type { ProjectAgentService } from '../agent/project/project-agent-service';
import type { Library } from '../materials/repository';
import { invalid } from '../errors';

const builtin = antdBlocks.map((block) => schemaMaterial(block, MATERIAL_CONTRACT_VERSION));
const item = Type.Unknown();
const projectId = Type.String({ pattern: '^project_[A-Za-z0-9_-]+$' });
const strict = { additionalProperties: false };
export const withMaterialRoutes = (
  library: Library,
  projects: {
    installedMaterials: (id: string) => Promise<MaterialPackage[]>;
    installMaterial: (id: string, item: MaterialPackage) => Promise<void>;
  },
  withIdleProject: ProjectAgentService['withIdleProject'],
  extensions?: ServerExtensions,
): ServerExtensions => ({
  ...extensions,
  routes: [
    ({ post }) => {
      const key = Type.String({ minLength: 1, maxLength: 165 });
      post(
        'materials/list',
        Type.Object(
          {
            query: Type.Optional(Type.String({ maxLength: 120 })),
            after: Type.Optional(key),
            kind: Type.Optional(Type.Union([Type.Literal('umd'), Type.Literal('schema')])),
            includeBuiltin: Type.Optional(Type.Boolean()),
          },
          strict,
        ),
        async ({ body }) => ({
          builtin: body.includeBuiltin ? builtin : [],
          ...(await library.list(body)),
        }),
      );
      post('materials/get', Type.Object({ key }, strict), async ({ body }) => ({
        item: await library.get(body.key),
      }));
      post('materials/publish', Type.Object({ item: Type.Unknown() }, strict), async ({ body }) => {
        const item = body.item;
        if (!isMaterialPackage(item) || builtin.some((m) => m.name === item.name))
          throw invalid('请检查物料包结构、语义化版本和保留名称');
        await library.publish(item);
        return { key: materialKey(item) };
      });
      post('materials/remove', Type.Object({ item }, strict), async ({ body }) => {
        if (!isMaterialPackage(body.item)) throw invalid('物料包无效');
        await library.remove(body.item);
        return { removed: true };
      });
      post('materials/installed', Type.Object({ projectId }, strict), ({ body }) =>
        projects.installedMaterials(body.projectId),
      );
      post('materials/install', Type.Object({ projectId, item }, strict), async ({ body }) => {
        if (!isMaterialPackage(body.item)) throw invalid('物料包无效');
        const selected = await library.selected(body.item);
        await withIdleProject(body.projectId, () =>
          projects.installMaterial(body.projectId, selected),
        );
        return { installed: true };
      });
    },
    ...(extensions?.routes ?? []),
  ],
});
