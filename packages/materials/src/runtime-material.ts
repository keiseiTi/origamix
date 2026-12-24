export type { RuntimeMaterialProps } from '@origamix/runtime';

/** Material events carry serializable business data instead of native control events. */
export type MaterialEventProps<Props, Events extends keyof Props> = Omit<Props, Events> & {
  [Event in Events]?: (payload: Record<string, unknown>) => void;
};

import type { RuntimeMaterialProps } from '@origamix/runtime';
// Leaf controls must not pass platform callbacks or Form metadata to the DOM.
export const controlProps = <T extends object>(props: T & RuntimeMaterialProps) => {
  const {
    fieldName,
    fieldRequired,
    fieldLabel,
    om_mode,
    om_readonly,
    om_dropPlaceholder,
    om_setContextActions,
    ...rest
  } = props;
  return rest;
};
