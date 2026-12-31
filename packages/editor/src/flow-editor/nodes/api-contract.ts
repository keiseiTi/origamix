import type { FlowNodeProps } from '@origamix/shared';

export type Contract = NonNullable<
  Extract<FlowNodeProps<'interfaceRequest'>, { url: unknown }>['apiContract']
>;
export type Source = { url: string; method: string; contract: Contract };
