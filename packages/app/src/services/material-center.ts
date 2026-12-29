import type { MaterialPackage, MaterialQuery, MaterialList } from '@origamix/shared';
import type { HttpClient } from './request';
export const createMaterialCenter = ({ readRequest, request }: HttpClient) => {
  const path = '/extensions/materials/';
  const listeners = new Set<(project: string) => void>();
  return {
    list: (filter: MaterialQuery = {}) => readRequest<MaterialList>(path + 'list', filter),
    get: async (key: string) =>
      (await readRequest<{ item: MaterialPackage | null }>(path + 'get', { key })).item,
    publish: (item: MaterialPackage) => request(path + 'publish', { item }),
    remove: (item: MaterialPackage) => request(path + 'remove', { item }),
    installed: (projectId: string) =>
      readRequest<MaterialPackage[]>(path + 'installed', { projectId }),
    install: async (projectId: string, item: MaterialPackage) => {
      await request(path + 'install', { projectId, item });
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
