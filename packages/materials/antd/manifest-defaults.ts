import type { MaterialManifest } from '@origamix/shared';
import { withCommonMaterialManifest } from '../src/material-manifest';
import { formFieldProperties } from './form/field-schema';
import { materialSet } from './material-set';

/** Restore shared protocol data without importing components or editor configuration. */
export const withMaterialManifestDefaults = (
  manifest: Omit<MaterialManifest, 'version'>,
): MaterialManifest => {
  const properties = manifest.propsSchema.properties as Readonly<Record<string, unknown>>;
  return withCommonMaterialManifest({
    ...manifest,
    version: materialSet.version,
    propsSchema: {
      ...manifest.propsSchema,
      properties: {
        ...(Object.hasOwn(properties, 'fieldName') ? formFieldProperties : {}),
        ...properties,
      },
    },
  });
};
