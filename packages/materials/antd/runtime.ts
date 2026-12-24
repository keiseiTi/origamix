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
