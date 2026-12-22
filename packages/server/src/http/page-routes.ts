import type { Static } from '@sinclair/typebox';
import { CreatePageSchema, RenamePageSchema } from '@origamix/shared';
import {
  PageScopeSchema,
  ProjectScopeSchema,
  withPageScope,
  withProjectScope,
} from './body-schemas';
import type { RouteRegistrationContext } from './types';

const CreatePageBodySchema = withProjectScope(CreatePageSchema);
const RenamePageBodySchema = withPageScope(RenamePageSchema);

export const registerPageRoutes = ({ server, input, route }: RouteRegistrationContext): void => {
  const { projectService } = input;
  server.post(
    '/api/v1/pages/list',
    { schema: { body: ProjectScopeSchema } },
    route<Static<typeof ProjectScopeSchema>>(({ body }) =>
      projectService.listPages(body.projectId),
    ),
  );
  server.post(
    '/api/v1/pages/create',
    { schema: { body: CreatePageBodySchema } },
    route<Static<typeof CreatePageBodySchema>>(
      ({ body: { projectId, ...page } }) => projectService.createPage(projectId, page),
      201,
    ),
  );
  server.post(
    '/api/v1/pages/rename',
    { schema: { body: RenamePageBodySchema } },
    route<Static<typeof RenamePageBodySchema>>(({ body }) =>
      projectService.renamePage(body.projectId, body.pageId, body.name),
    ),
  );
  server.post(
    '/api/v1/pages/duplicate',
    { schema: { body: PageScopeSchema } },
    route<Static<typeof PageScopeSchema>>(
      ({ body }) => projectService.duplicatePage(body.projectId, body.pageId),
      201,
    ),
  );
  server.post(
    '/api/v1/pages/delete/check',
    { schema: { body: PageScopeSchema } },
    route<Static<typeof PageScopeSchema>>(async ({ body }) => {
      await projectService.checkPageDeletion(body.projectId, body.pageId);
      return { allowed: true };
    }),
  );
  server.post(
    '/api/v1/pages/delete',
    { schema: { body: PageScopeSchema } },
    route<Static<typeof PageScopeSchema>>(async ({ body }) => {
      await projectService.deletePage(body.projectId, body.pageId);
      return { deleted: true as const };
    }),
  );
};
