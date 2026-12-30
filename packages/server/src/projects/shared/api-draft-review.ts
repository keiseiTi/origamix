import {
  checkApiBindings,
  compareApiSnapshots,
  compileApiSnapshot,
  type ApiDraft,
  type ApiHost,
  type ApiUsage,
} from '@origamix/api-core';
import { equalJson, type ApiSnapshot } from '@origamix/shared';

// Only the preview comes from the client. The service supplies the authorized source,
// installed baseline, active bindings and target capabilities at the write boundary.
export const reviewApiDraft = async (
  draft: ApiDraft,
  host: ApiHost,
  preview: unknown,
  previous?: ApiSnapshot,
  usages: ApiUsage[] = [],
) => {
  const compiled = await compileApiSnapshot(draft, host);
  if (!equalJson(compiled, preview)) throw new Error('接口预览与服务端复核结果不一致，请重新预览');
  const changes = previous ? compareApiSnapshots(previous, compiled.snapshot) : [];
  const issues = checkApiBindings(compiled.bindings, usages);
  return {
    compiled,
    changes,
    issues,
    requiresAuthorization: changes.some((change) => change.impact === 'reauthorize'),
  };
};
