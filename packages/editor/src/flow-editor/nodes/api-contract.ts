import type { FlowNodeProps } from '@origamix/shared';

export type Contract = NonNullable<FlowNodeProps<'interfaceRequest'>['apiContract']>;
export type Source = { url: string; method: string; contract: Contract };
