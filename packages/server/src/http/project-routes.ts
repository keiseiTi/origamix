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
  const review = withProjectScope(Type.Object({ document: ProjectApiDocumentSchema }));
  const update = withProjectScope(
    Type.Object({
      document: ProjectApiDocumentSchema,
      confirmation: Type.Optional(Type.String({ pattern: '^[a-f0-9]{64}$' })),
    }),
  );
  const parse = withProjectScope(
    Type.Object({ text: Type.String({ minLength: 1, maxLength: 1048576 }) }),
  );
  server.post(
    '/api/v1/projects/api/catalog',
    { schema: { body: ProjectScopeSchema } },
    route<Static<typeof ProjectScopeSchema>>(({ body }) =>
      projectService.apiCatalog.load(body.projectId),
    ),
  );
  server.post(
    '/api/v1/projects/api/parse',
    { schema: { body: parse } },
    route<Static<typeof parse>>(({ body }) =>
      projectService.apiCatalog.parse(body.projectId, body.text),
    ),
  );
  server.post(
    '/api/v1/projects/api/review',
    { schema: { body: review } },
    route<Static<typeof review>>(({ body }) =>
      projectService.reviewProjectApi(body.projectId, body.document),
    ),
  );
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
      projectService.updateProjectApi(body.projectId, body.document, body.confirmation),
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
    const apply = withProjectScope(
      Type.Object({ revision: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }) }),
    );
    server.post(
      '/api/v1/projects/api/apply',
      { schema: { body: apply } },
      route<Static<typeof apply>>(({ body }) =>
        desktop.applyProjectApi(body.projectId, body.revision),
      ),
    );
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
