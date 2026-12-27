import { variableMetadata } from './project-settings';
import { validateAntdMaterialSemantics } from '@origamix/materials/antd/validation';
import {
  antdMaterialManifest,
  antdBlocks,
  describeAntdBlocks,
  prepareAntdBlock,
  antdAgentMaterialCatalog,
  antdValidationMaterialRegistry,
} from '@origamix/materials/antd/manifest';
import {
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
  return {
    ...materials,
    blocks: [...materials.blocks, ...resolveInstalledMaterials(installed)],
    navigation,
    validation: { ...materials.validation, navigation, installed },
  };
};
