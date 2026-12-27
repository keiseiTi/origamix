import { createApiCatalog } from './api-catalog';
import type { ProjectNavigationInfo } from '@origamix/shared';
import {
  type ProjectSettings,
  type ProjectSettingsUpdate,
  type OpenProjectResult,
  type PageRecord,
  type ProjectRecord,
  type ProjectWithPages,
  validateResolvedProjectStack,
  type ProjectStack,
} from '@origamix/shared';

import { type HttpClient } from './request';

type WorkbenchProject = Omit<ProjectRecord, 'path'> & { path?: string };
type WorkbenchProjectWithPages = WorkbenchProject &
  Pick<ProjectWithPages, 'pages'> & {
    navigation?: ProjectNavigationInfo;
    manifestMissing?: boolean;
  };

export const createProjectsService = (
  client: HttpClient,
  notifyProjectPagesChanged: (projectId: string) => void,
) => {
  const { readRequest, request } = client;
  const projectsService = {
    apiCatalog: createApiCatalog(client),
    settings: (projectId: string): Promise<ProjectSettings> =>
      readRequest('/projects/settings/get', { projectId }),
    updateSettings: (input: ProjectSettingsUpdate): Promise<ProjectSettings> =>
      request('/projects/settings/update', input),
    navigation: (projectId: string): Promise<ProjectNavigationInfo> =>
      readRequest('/projects/navigation/get', { projectId }),
    stack: async (projectId: string): Promise<ProjectStack> =>
      validateResolvedProjectStack(
        await readRequest<unknown>('/projects/stack/get', { projectId }),
      ),
    list: (): Promise<WorkbenchProjectWithPages[]> =>
      readRequest<WorkbenchProjectWithPages[]>('/projects/list'),
    create: (input: {
      layoutEnabled: boolean;
      name: string;
      code: string;
      pageDirectory: string;
      directoryGrantId?: string;
    }): Promise<WorkbenchProject> => request<WorkbenchProject>('/projects/create', input),
    open: (input: {
      name?: string;
      code?: string;
      directoryGrantId: string;
      pageDirectory?: string;
      initializeIfNeeded?: boolean;
    }): Promise<OpenProjectResult> => request<OpenProjectResult>('/projects/open', input),
    rename: (projectId: string, name: string): Promise<WorkbenchProject> =>
      request<WorkbenchProject>('/projects/rename', { projectId, name }),
    delete: (projectId: string): Promise<{ deleted: true }> =>
      request<{ deleted: true }>('/projects/delete', { projectId }),
    pages: (projectId: string): Promise<PageRecord[]> =>
      readRequest<PageRecord[]>('/pages/list', { projectId }),
    createPage: async (
      projectId: string,
      input: { name: string; slug: string },
    ): Promise<PageRecord> => {
      try {
        return await request<PageRecord>('/pages/create', { projectId, ...input });
      } finally {
        notifyProjectPagesChanged(projectId);
      }
    },
    renamePage: async (projectId: string, pageId: string, name: string): Promise<PageRecord> => {
      const page = await request<PageRecord>('/pages/rename', { projectId, pageId, name });
      notifyProjectPagesChanged(projectId);
      return page;
    },
    duplicatePage: async (projectId: string, pageId: string): Promise<PageRecord> => {
      const page = await request<PageRecord>('/pages/duplicate', { projectId, pageId });
      notifyProjectPagesChanged(projectId);
      return page;
    },
    checkPageDeletion: (projectId: string, pageId: string) =>
      readRequest<{ allowed: true }>('/pages/delete/check', { projectId, pageId }),
    deletePage: async (projectId: string, pageId: string): Promise<{ deleted: true }> => {
      try {
        return await request<{ deleted: true }>('/pages/delete', {
          projectId,
          pageId,
        });
      } finally {
        notifyProjectPagesChanged(projectId);
      }
    },
  };

  return { projectsService };
};
