import { isMaterialPackage, materialKey, type MaterialPackage } from '@origamix/shared';
import { projectMaterials } from '@origamix/materials/antd';
import type { ComponentType } from 'react';
import manifest from '../../origamix.project.json';

// Vite resolves only local versioned modules. Editing a TSX file changes the next build.
const packages = import.meta.glob('../components/origamix/*.json', {
  import: 'default',
  eager: true,
});
const sources = import.meta.glob<{ default: ComponentType<Record<string, unknown>> }>(
  '../components/origamix/*.tsx',
);
type Lock = { name: string; version: string; kind: string };
const locks = (manifest as { materialLocks?: Lock[] }).materialLocks ?? [];
const components: typeof sources = {};
export const installedMaterials: MaterialPackage[] = locks.map((lock) => {
  const base = '../components/origamix/' + lock.name + '-' + lock.version.replace('+', '_');
  const item = packages[base + '.json'];
  if (
    !isMaterialPackage(item) ||
    materialKey(item) !== materialKey(lock) ||
    item.kind !== lock.kind
  )
    throw Error('物料缺失或版本不匹配：' + base);
  if (item.kind === 'umd' && item.tsx) {
    const load = sources[base + '.tsx'];
    if (!load) throw Error('组件源码缺失：' + base + '.tsx');
    components[materialKey(item)] = load;
  }
  return item;
});
export const materials = projectMaterials(installedMaterials, components);
