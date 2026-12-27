import { validateResolvedProjectStack, type ProjectStack } from '@origamix/shared';

const pageComponentName = (slug: string): string => {
  return `Page${slug.replace(/(^|-)([a-z0-9])/g, (_, __, character: string) => character.toUpperCase())}`;
};

export const pageComponentSource = (
  slug: string,
  stack: ProjectStack,
  pageDirectory?: string,
): string => {
  validateResolvedProjectStack(stack);
  // Explicit built-in module paths; project files never choose executable imports.
  const runtimeEntry = '@origamix/runtime';
  const materialEntry = '@origamix/materials/antd';
  const config = pageDirectory
    ? "import { projectConfig } from '" +
      '../'.repeat(pageDirectory.split('/').length + 1) +
      "project/project-config';\n"
    : '';
  const assets = pageDirectory ? ' installedMaterials={projectConfig.installedMaterials}' : '';
  const componentName = pageComponentName(slug);
  return `import { OrigamixPage } from '${runtimeEntry}';\nimport materials from '${materialEntry}';\n${config}import schema from './schema.json';\n\nconst ${componentName} = (): React.JSX.Element => {\n  return <OrigamixPage schema={schema} materials={materials}${assets} />;\n};\n\nexport default ${componentName};\n`;
};
