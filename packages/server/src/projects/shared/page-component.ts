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
  const materialImport = pageDirectory ? '' : "import materials from '@origamix/materials/antd';\n";
  const config = pageDirectory
    ? "import { projectConfig } from '" +
      '../'.repeat(pageDirectory.split('/').length + 1) +
      "project/project-config';\n"
    : '';
  const assets = pageDirectory ? ' installedMaterials={projectConfig.installedMaterials}' : '';
  const componentName = pageComponentName(slug);
  return `import { OrigamixPage } from '${runtimeEntry}';\n${materialImport}${config}import schema from './schema.json';\n\nconst ${componentName} = (): React.JSX.Element => {\n  return <OrigamixPage schema={schema} materials={${pageDirectory ? 'projectConfig.materials' : 'materials'}}${assets} />;\n};\n\nexport default ${componentName};\n`;
};
