import type { Material } from '@/material';
import { createMaterialManifest, type MaterialDefinition } from '@/material-definition';
import { createEditorMaterial } from '@/origamix-material';
import { materialSet } from '../material-set';
import { registerRuntimeMaterial } from '../register-material';
import { formFieldProperties } from '../form/field-schema';

export const defineMaterial = ({
  formField = false,
  ...definition
}: MaterialDefinition & { formField?: boolean }): Material => {
  const manifest = createMaterialManifest(
    definition,
    materialSet.version,
    formField ? { fieldName: { type: 'string' }, ...formFieldProperties } : undefined,
  );
  const Component = registerRuntimeMaterial(definition.Component, manifest);
  return {
    ...createEditorMaterial({ Component, editorConfig: definition.editorConfig }, manifest),
    formField,
  };
};
