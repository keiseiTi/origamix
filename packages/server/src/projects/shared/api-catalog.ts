import type { ProjectApiDocument } from '@origamix/shared';
import { actorKey } from '../../actor';
import { hashJson } from '../../infrastructure/json-hash';
import { parseApiSpec } from './api-import';

export const createApiCatalog = (read: (projectId: string) => Promise<ProjectApiDocument>) => ({
  load: async (projectId: string) => ({
    document: await read(projectId),
    preferenceKey: hashJson([actorKey(), projectId]),
  }),
  parse: async (projectId: string, text: string) => {
    await read(projectId);
    return parseApiSpec(text);
  },
});
