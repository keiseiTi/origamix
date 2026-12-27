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

// Use the same relative path for desktop projects and web ZIPs. Encode '+' without
// colliding with valid semver characters or using unsafe path segments.
export const materialFiles = (item: MaterialPackage) => {
  const version = item.version.replace('+', '_');
  const base = 'src/components/origamix/' + item.name + '-' + version;
  const files = [{ path: base + '.json', text: JSON.stringify(item, null, 2) + '\n' }];
  if (item.kind === 'umd') {
    files.push({ path: base + '.umd.js', text: item.source });
    if (item.css) files.push({ path: base + '.css', text: item.css });
  }
  return files;
};
