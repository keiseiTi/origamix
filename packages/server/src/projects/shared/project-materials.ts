import { variableMetadata } from './project-settings';
import { validateAntdMaterialSemantics } from '@origamix/materials/antd/validation';
import {
  antdMaterialManifest,
  toAgentMaterialSummary,
  antdBlocks,
  describeAntdBlocks,
  prepareAntdBlock,
  antdAgentMaterialCatalog,
  antdValidationMaterialRegistry,
} from '@origamix/materials/antd/manifest';
import {
  codeManifest,
  resolveInstalledMaterials,
  BUILTIN_PROJECT_STACK,
  validateResolvedProjectStack,
  type ProjectStack,
  type ProjectManifest,
  resolveProjectStack,
} from '@origamix/shared';

import { invalid } from '../../errors';

export const getProjectMaterials = (stack: ProjectStack) => {
  validateResolvedProjectStack(stack);
  if (
    antdMaterialManifest.materialSet.id !== stack.materialSet.id ||
    antdMaterialManifest.materialSet.version !== stack.materialSet.version
  )
    throw invalid('已安装物料清单与项目要求的版本不一致');
  return {
    manifest: antdMaterialManifest,
    blocks: antdBlocks,
    describeBlocks: describeAntdBlocks,
    prepareBlock: prepareAntdBlock,
    agentCatalog: antdAgentMaterialCatalog,
    validation: {
      materialSet: stack.materialSet,
      registry: antdValidationMaterialRegistry,
      validateSemantics: validateAntdMaterialSemantics,
    },
  };
};

export const builtinProjectMaterials = getProjectMaterials(BUILTIN_PROJECT_STACK);

export const getManifestMaterials = (manifest: ProjectManifest) => {
  const materials = getProjectMaterials(resolveProjectStack(manifest));
  const navigation =
    manifest.runtime === 'origamix'
      ? {
          ...variableMetadata(manifest),
          pages: manifest.pages.map(({ pageId, name }) => ({ pageId, name })),
        }
      : undefined;
  const installed = manifest.installedMaterials ?? [];
  const base = materials.manifest.materials.find((m) => m.type === 'umd')!;
  const code = installed.flatMap((item) => (item.kind === 'umd' ? [codeManifest(base, item)] : []));
  return {
    ...materials,
    manifest: { ...materials.manifest, materials: [...materials.manifest.materials, ...code] },
    agentCatalog: [...materials.agentCatalog, ...code.map(toAgentMaterialSummary)],
    blocks: [...materials.blocks, ...resolveInstalledMaterials(installed)],
    navigation,
    validation: {
      ...materials.validation,
      registry: {
        ...materials.validation.registry,
        ...Object.fromEntries(code.map((m) => [m.type, m])),
      },
      navigation,
      installed,
    },
  };
};
