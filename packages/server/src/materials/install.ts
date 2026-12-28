import { hashJson } from '../infrastructure/json-hash';
import {
  materialKey,
  isProjectManifest,
  type MaterialPackage,
  type ProjectManifest,
} from '@origamix/shared';
import { conflict, invalid } from '../errors';
export const installMaterial = (manifest: ProjectManifest, item: MaterialPackage) => {
  const installed = manifest.installedMaterials ?? [];
  if (installed.some((m) => materialKey(m) === materialKey(item))) throw conflict('该版本已安装');
  const next = { ...manifest, installedMaterials: [...installed, item] };
  if (!isProjectManifest(next) || manifest.runtime !== 'origamix')
    throw invalid('项目不支持该物料或安装数量已达上限');
  return next;
};

export const materialLock = (item: MaterialPackage) => ({
  name: item.name,
  version: item.version,
  kind: item.kind,
  origin: item.origin ?? 'upload',
  sha256: hashJson(item),
});

// Projects retain every installed version, including those only referenced by history.
export const projectFile = ({ installedMaterials, ...manifest }: ProjectManifest) => ({
  ...manifest,
  ...(installedMaterials?.length ? { materialLocks: installedMaterials.map(materialLock) } : {}),
});
export const materialFileName = (item: Pick<MaterialPackage, 'name' | 'version'>) =>
  item.name + '-' + item.version.replace('+', '_');

export const materialFiles = (item: MaterialPackage) => {
  const base = 'src/components/origamix/' + materialFileName(item);
  const files = [{ path: base + '.json', text: JSON.stringify(item, null, 2) + '\n' }];
  if (item.kind === 'umd' && item.tsx)
    files.push({ path: base + '.tsx', text: item.tsx + '\nexport default Component;\n' });
  return files;
};
