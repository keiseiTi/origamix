import { isApiResultEnvelope } from '@origamix/shared';
import { ApiRequestError } from './request';
import { observeWebSession } from './web-session';

export const downloadProjectZip = async (projectId: string) => {
  const response = await fetch('/api/v1/projects/export/zip', {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId }),
  });
  observeWebSession(response);
  if (!response.ok) {
    const result: unknown = await response.json().catch(() => undefined);
    if (isApiResultEnvelope(result) && !result.success)
      throw new ApiRequestError(
        result.message ?? '导出失败，请重试。',
        result.code,
        response.status,
        result.details,
      );
    throw new Error('导出失败，请重试。');
  }

  const filename = response.headers
    .get('Content-Disposition')
    ?.match(/^attachment; filename="([a-z0-9-]+\.zip)"$/i)?.[1];
  if (response.headers.get('Content-Type') !== 'application/zip' || !filename)
    throw new Error('服务返回的导出文件无效，请重试。');

  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};
