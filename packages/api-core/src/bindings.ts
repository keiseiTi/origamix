import {
  apiCallIssue,
  type ApiBindingDescription,
  type ApiCallIssue,
  type ApiCallLocation,
} from '@origamix/shared';

type Output = { status: string; mediaType?: string; path: string };
export type ApiUsage = {
  location: ApiCallLocation;
  props: unknown;
  outputs?: Output[];
};

type BindingIssue = {
  location: ApiCallLocation;
  code: ApiCallIssue['code'] | 'MISSING_OUTPUT';
  pointer: string;
  message: string;
  output?: Output;
};

export const checkApiBindings = (bindings: ApiBindingDescription, usages: ApiUsage[]) => {
  const issues: BindingIssue[] = [];
  for (const { location, props, outputs = [] } of usages) {
    const issue = apiCallIssue(props, location, bindings);
    if (issue) issues.push({ location, ...issue });

    // An upgrade can rename both an input and a result field. Show both in one review.
    if (!props || typeof props !== 'object' || !('apiId' in props)) continue;
    const op = bindings.operations.find((item) => item.apiId === props.apiId);
    if (!op) continue;
    for (const output of outputs) {
      const branch = op.responses.find(
        (response) => response.status === output.status && response.mediaType === output.mediaType,
      );
      if (!branch?.fields.some((field) => field.path === output.path)) {
        issues.push({
          location,
          code: 'MISSING_OUTPUT',
          pointer: output.path,
          output,
          message: '响应分支中没有该字段',
        });
      }
    }
  }
  return issues;
};
