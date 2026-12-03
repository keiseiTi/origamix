import type { AttributeConfig } from './material';

/** Structured field validation is an editor concern and never serialized in a Manifest. */
export type JsonAttributeConfig = AttributeConfig & {
  uiType: 'json';
  validateValue: (value: unknown) => string | undefined;
};
