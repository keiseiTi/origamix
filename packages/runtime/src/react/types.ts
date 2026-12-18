import type { ComponentType, LazyExoticComponent, ReactNode } from 'react';

export type RuntimeMaterialProps = {
  'data-element-id'?: string;
  om_readonly?: boolean;
  om_mode?: 'design' | 'render';
  om_dropPlaceholder?: ReactNode;
  om_designOpen?: boolean;
  om_getDesignContainer?: () => HTMLElement;
  om_designLayer?: number;
  om_onDesignClose?: () => void;
  om_renderDesignFrame?: (content: ReactNode) => ReactNode;
  om_runtimeWrites?: Readonly<Record<string, number>>;
  om_setRuntimeState?: (state: Record<string, unknown>) => void;
  om_setContextActions?: (values: Record<string, unknown>) => void;
  [key: string]: unknown;
};

export type MaterialRegistry = Record<string, ComponentType | LazyExoticComponent<ComponentType>>;
