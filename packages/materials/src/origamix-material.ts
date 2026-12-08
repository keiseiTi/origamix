import type { MaterialManifest } from '@origamix/shared';
import { layoutPanel } from './layout-panel';
import type { Material, PanelConfig, InputAttributeConfig, AttributeConfig } from './material';

export const createEditorMaterial = (
  { Component, editorConfig }: Pick<Material, 'Component' | 'editorConfig'>,
  manifest: MaterialManifest,
): Material => {
  const configuredPanels = editorConfig?.panels ?? [];
  const panels: PanelConfig[] = configuredPanels.map((panel) => ({
    ...panel,
    configs: [
      ...(panel.title === layoutPanel.title ? (layoutPanel.configs ?? []) : []),
      ...(panel.configs ?? []).filter((config) => !config.hidden),
    ],
  }));
  if (!panels.some((panel) => panel.title === layoutPanel.title)) panels.push(layoutPanel);
  const aliasConfig: InputAttributeConfig = {
    label: '别名',
    field: 'alias',
    uiType: 'input',
    required: false,
  };
  return {
    manifest,
    Component,
    title: manifest.title,
    type: manifest.type,
    defaultProps: manifest.defaultProps,
    ...(manifest.allowedParentTypes ? { dropTypes: [...manifest.allowedParentTypes] } : {}),
    contextConfig: {
      variables: [...manifest.context.variables],
      actions: [...manifest.context.actions],
      events: manifest.context.events.map((event) => ({
        ...event,
        params: event.params?.map((param) => ({ description: param.description ?? '' })),
      })),
    },
    acceptsChildren: manifest.acceptsChildren,
    layout: manifest.layout,
    editorConfig: {
      ...editorConfig,
      panels: panels.some((panel) => panel.title === '属性')
        ? panels.map((panel) =>
            panel.title === '属性'
              ? {
                  ...panel,
                  configs: [
                    aliasConfig,
                    ...((panel.configs as AttributeConfig[] | undefined) ?? []).filter(
                      (config) => config.field !== 'alias',
                    ),
                  ],
                }
              : panel,
          )
        : [{ title: '属性', configs: [aliasConfig] }, ...panels],
    },
  };
};
