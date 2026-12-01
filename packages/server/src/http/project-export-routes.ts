import type { Static } from '@sinclair/typebox';
import { ProjectScopeSchema } from './body-schemas';
import type { RouteRegistrationContext } from './types';

export const registerProjectExportRoutes = ({ server, input }: RouteRegistrationContext) => {
  if (input.host !== 'web') return;
  const exportProject = input.exportProject;
  if (!exportProject) return;
  server.post<{ Body: Static<typeof ProjectScopeSchema> }>(
    '/api/v1/projects/export/zip',
    { schema: { body: ProjectScopeSchema } },
    async ({ body }, reply) => {
      const archive = await exportProject(body.projectId);
      return reply
        .type('application/zip')
        .header('Content-Disposition', `attachment; filename="${archive.code}.zip"`)
        .header('Cache-Control', 'private, no-store')
        .send(archive.body);
    },
  );
};
