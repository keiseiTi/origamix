import { isApiResultEnvelope } from '@origamix/shared';
import { type HttpClient, ApiRequestError } from './request';

export const createProjectExportService = (client: HttpClient) => {
  const downloadProjectZip = async (projectId: string) => {
    const { response, blob } = await client.download('/projects/export/zip', { projectId });
    if (!response.ok) {
      const result: unknown = await blob
        .text()
        .then((text) => JSON.parse(text))
        .catch(() => undefined);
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

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return { downloadProjectZip };
};
