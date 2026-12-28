import { registerRuntimeMaterial } from './register-material';
import components from './generated/runtime-components';

export { RuntimeProvider } from './runtime-provider';
export { materialSet } from './material-set';

export const materialComponents = Object.fromEntries(
  Object.entries(components).map(([type, [Component, manifest]]) => [
    type,
    registerRuntimeMaterial(Component, manifest),
  ]),
);

export default materialComponents;

import { registeredCode, type ProjectSources } from './umd/registry';
import type { MaterialPackage } from '@origamix/shared';
export const projectMaterials = (items: readonly MaterialPackage[], sources?: ProjectSources) => ({
  ...materialComponents,
  ...registeredCode(items, sources),
});
