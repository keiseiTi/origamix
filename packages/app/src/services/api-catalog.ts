import {
  isProjectApiDocument,
  type ProjectApiDocument,
  type ApiImportPreview,
  type ApiReview,
} from '@origamix/shared';
import type { HttpClient } from './request';

const checked = (document: unknown, projectId: string) => {
  if (!isProjectApiDocument(document) || document.projectId !== projectId)
    throw new Error('API 文档无效，请重新打开');
  return document;
};
export const createApiCatalog = ({ readRequest, request }: HttpClient) => ({
  load: async (projectId: string) => {
    const { document, preferenceKey } = await readRequest<{
      document: unknown;
      preferenceKey: string;
    }>('/projects/api/catalog', { projectId });
    if (!/^[\da-f]{64}$/.test(preferenceKey)) throw new Error('无法读取个人环境配置');
    return {
      document: checked(document, projectId),
      preferenceKey: 'origamix:api:' + preferenceKey,
    };
  },
  apply: async (projectId: string, revision: number) =>
    checked(await request('/projects/api/apply', { projectId, revision }), projectId),
  parse: (projectId: string, text: string) =>
    readRequest<ApiImportPreview>('/projects/api/parse', { projectId, text }),
  review: (document: ProjectApiDocument) =>
    readRequest<ApiReview>('/projects/api/review', { projectId: document.projectId, document }),
  save: async (document: ProjectApiDocument, confirmation: string) =>
    checked(
      await request('/projects/api/update', {
        projectId: document.projectId,
        document,
        confirmation,
      }),
      document.projectId,
    ),
});

// Public documents only. Use the browser's origin/CORS checks, never the authenticated API client.
export const readSpecUrl = async (input: string) => {
  const url = new URL(input);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    url.search ||
    url.origin === window.location.origin
  )
    throw new Error('请使用其他站点的公开 HTTPS 文档地址，不含账号、查询参数或片段');
  try {
    const response = await fetch(url, {
      credentials: 'omit',
      mode: 'cors',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok || !response.body) throw new Error();
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let bytes = 0,
      text = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.length;
      if (bytes > 1048576) {
        await reader.cancel();
        throw new Error();
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    throw new Error('无法获取文档，请检查跨域权限、大小（1 MB 内）和地址，或改用文件导入');
  }
};
