import type { RuntimeRenderReport, RuntimeReportResult } from '@origamix/shared';
import { type HttpClient } from './request';

export const createRuntimeService = (client: HttpClient) => {
  const { request } = client;
  const runtimeService = {
    report: (
      projectId: string,
      pageId: string,
      report: Omit<RuntimeRenderReport, 'version' | 'projectId' | 'pageId'>,
    ): Promise<RuntimeReportResult> =>
      request<RuntimeReportResult>('/pages/runtime-reports/report', {
        version: '1',
        projectId,
        pageId,
        ...report,
        diagnostics: report.diagnostics.map((diagnostic) => ({
          ...diagnostic,
          pageId,
          revisionId: report.revisionId,
        })),
      }),
  };

  return { runtimeService };
};
