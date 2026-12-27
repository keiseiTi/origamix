import type { MaterialPackage } from '@origamix/shared';
import type { HttpClient } from './request';
export const createMaterialCenter = ({ readRequest, request }: HttpClient) => {
  const path = '/extensions/materials/';
  const listeners = new Set<(project: string) => void>();
  return {
    list: () =>
      readRequest<{ builtin: MaterialPackage[]; items: MaterialPackage[] }>(path + 'list'),
    publish: (item: MaterialPackage) => request(path + 'publish', { item }),
    remove: (key: string) => request(path + 'remove', { key }),
    installed: (projectId: string) =>
      readRequest<MaterialPackage[]>(path + 'installed', { projectId }),
    install: async (projectId: string, key: string) => {
      await request(path + 'install', { projectId, key });
      for (const notify of listeners) notify(projectId);
    },
    subscribe: (notify: (projectId: string) => void) => {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
  };
};
