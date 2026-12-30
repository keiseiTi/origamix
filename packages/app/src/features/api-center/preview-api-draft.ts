import {
  checkApiBindings,
  compareApiSnapshots,
  compileApiSnapshot,
  type ApiDraft,
  type ApiHost,
  type ApiUsage,
} from '@origamix/api-core';
import type { ApiSnapshot } from '@origamix/shared';

// Compile the unsaved selection. The caller keeps its own draft and discards stale previews.
export const previewApiDraft = async (
  draft: ApiDraft,
  host: ApiHost,
  previous?: ApiSnapshot,
  usages: ApiUsage[] = [],
) => {
  const preview = await compileApiSnapshot(draft, host);
  return {
    preview,
    changes: previous ? compareApiSnapshots(previous, preview.snapshot) : [],
    issues: checkApiBindings(preview.bindings, usages),
  };
};
