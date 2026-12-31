import { apiProjectionIssue, type ApiSnapshot } from '@origamix/shared';
import { compileApiSnapshot } from './compile.ts';
import { ApiDocumentError } from './document.ts';

const browser = {
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'],
  encodings: ['json', 'form', 'multipart'],
  queryString: true,
} as const;
export const browserApiHost = { debug: browser, execute: browser };

export const compileInstallation = async (snapshot: ApiSnapshot) => {
  const { bindings, manifest } = await compileApiSnapshot(snapshot, browserApiHost);
  // Validate the stored digest against the regenerated views, not just the regenerated snapshot.
  const issue = apiProjectionIssue(snapshot, bindings, manifest);
  if (issue) throw new ApiDocumentError(issue.pointer, '已安装接口与契约不一致，请重新核对');
  return { bindings, manifest };
};
