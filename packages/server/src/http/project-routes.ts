import { Type, type Static } from '@sinclair/typebox';
import {
  ProjectSettingsUpdateSchema,
  ProjectApiDocumentSchema,
  MaterialImportSchema,
  ApiRequestReferenceSchema,
  CreateProjectSchema,
  OpenProjectSchema,
  RenameProjectSchema,
} from '@origamix/shared';
import { EmptyBodySchema, ProjectScopeSchema, withProjectScope } from './body-schemas';
import type { RouteRegistrationContext } from './types';

const CreateDatabaseProjectSchema = Type.Omit(CreateProjectSchema, ['directoryGrantId'], {
  additionalProperties: false,
});

const RenameProjectBodySchema = withProjectScope(RenameProjectSchema);

export const registerProjectRoutes = ({ server, input, route }: RouteRegistrationContext): void => {
  const { projectAgent, projectService } = input;
  const update = withProjectScope(Type.Object({ document: ProjectApiDocumentSchema }));
  const assets = withProjectScope(
    Type.Object({
      apiIds: Type.Array(ApiRequestReferenceSchema.properties.apiId, {
        maxItems: 5000,
        uniqueItems: true,
      }),
      materials: Type.Array(MaterialImportSchema, { maxItems: 100, uniqueItems: true }),
    }),
  );
  server.post(
    '/api/v1/projects/api/get',
    { schema: { body: ProjectScopeSchema } },
    route<Static<typeof ProjectScopeSchema>>(({ body }) =>
      projectService.getProjectApi(body.projectId),
    ),
  );
  server.post(
    '/api/v1/projects/api/update',
    { schema: { body: update } },
    route<Static<typeof update>>(({ body }) =>
      projectService.updateProjectApi(body.projectId, body.document),
    ),
  );
  server.post(
    '/api/v1/projects/assets/resolve',
    { schema: { body: assets } },
    route<Static<typeof assets>>(({ body }) => projectService.resolveAssets(body)),
  );
  server.post(
    '/api/v1/projects/settings/get',
    { schema: { body: ProjectScopeSchema } },
    route<Static<typeof ProjectScopeSchema>>(({ body }) =>
      projectService.getSettings(body.projectId),
    ),
  );
  server.post(
    '/api/v1/projects/settings/update',
    { schema: { body: ProjectSettingsUpdateSchema } },
    route<Static<typeof ProjectSettingsUpdateSchema>>(({ body }) =>
      projectService.updateSettings(body),
    ),
  );
  server.post(
    '/api/v1/projects/navigation/get',
    { schema: { body: ProjectScopeSchema } },
    route<Static<typeof ProjectScopeSchema>>(({ body }) =>
      projectService.getNavigation(body.projectId),
    ),
  );
  server.post(
    '/api/v1/projects/list',
    { schema: { body: EmptyBodySchema } },
    route(() => projectService.listProjects()),
  );
  server.post(
    '/api/v1/projects/stack/get',
    { schema: { body: ProjectScopeSchema } },
    route<Static<typeof ProjectScopeSchema>>(({ body }) => projectService.getStack(body.projectId)),
  );
  if (input.host === 'web') {
    const createDatabaseProject = input.createDatabaseProject;
    server.post(
      '/api/v1/projects/create',
      { schema: { body: CreateDatabaseProjectSchema } },
      route<Static<typeof CreateDatabaseProjectSchema>>(
        ({ body }) => createDatabaseProject(body),
        201,
      ),
    );
  } else {
    const desktop = input.projectService;
    server.post(
      '/api/v1/projects/create',
      { schema: { body: CreateProjectSchema } },
      route<Static<typeof CreateProjectSchema>>(({ body }) => desktop.createProject(body), 201),
    );
    server.post(
      '/api/v1/projects/open',
      { schema: { body: OpenProjectSchema } },
      route<Static<typeof OpenProjectSchema>>(({ body }) => desktop.openProject(body)),
    );
  }
  server.post(
    '/api/v1/projects/rename',
    { schema: { body: RenameProjectBodySchema } },
    route<Static<typeof RenameProjectBodySchema>>(({ body }) =>
      projectService.renameProject(body.projectId, body.name),
    ),
  );
  server.post(
    '/api/v1/projects/delete',
    { schema: { body: ProjectScopeSchema } },
    route<Static<typeof ProjectScopeSchema>>(async ({ body }) => {
      await projectAgent.withIdleProject(body.projectId, () =>
        projectService.deleteProject(body.projectId),
      );
      return { deleted: true as const };
    }),
  );
};
