import { Type, type Static } from '@sinclair/typebox';
import {
  ProjectAssistantStartSchema,
  ProjectAssistantRunQuerySchema,
  ProjectAssistantResumeSchema,
  ProjectAssistantDecisionSchema,
  ProjectAssistantConversationQuerySchema,
  ProjectSettingsUpdateSchema,
  CreatePageSchema,
  CreateProjectSchema,
  OpenProjectSchema,
  RenamePageSchema,
  RenameProjectSchema,
} from '@origamix/shared';
import {
  EmptyBodySchema,
  PageScopeSchema,
  ProjectScopeSchema,
  withPageScope,
  withProjectScope,
} from './body-schemas';
import type { RouteRegistrationContext } from './types';

const CreateDatabaseProjectSchema = Type.Omit(CreateProjectSchema, ['directoryGrantId'], {
  additionalProperties: false,
});

const RenameProjectBodySchema = withProjectScope(RenameProjectSchema);
const CreatePageBodySchema = withProjectScope(CreatePageSchema);
const RenamePageBodySchema = withPageScope(RenamePageSchema);

export const registerProjectRoutes = ({ server, input, route }: RouteRegistrationContext): void => {
  const assistant = input.projectAssistant;
  if (assistant) {
    server.addHook('preClose', assistant.shutdown);
    server.post(
      '/api/v1/projects/assistant/runs/start',
      { schema: { body: ProjectAssistantStartSchema } },
      route<Static<typeof ProjectAssistantStartSchema>>(({ body }) => assistant.start(body)),
    );
    server.post(
      '/api/v1/projects/assistant/runs/decide',
      { schema: { body: ProjectAssistantDecisionSchema } },
      route<Static<typeof ProjectAssistantDecisionSchema>>(({ body }) => assistant.decide(body)),
    );
    server.post(
      '/api/v1/projects/assistant/runs/resume',
      { schema: { body: ProjectAssistantResumeSchema } },
      route<Static<typeof ProjectAssistantResumeSchema>>(({ body }) => assistant.resume(body)),
    );
    server.post(
      '/api/v1/projects/assistant/runs/get',
      { schema: { body: ProjectAssistantRunQuerySchema } },
      route<Static<typeof ProjectAssistantRunQuerySchema>>(({ body }) =>
        assistant.getRun(body.projectId, body.runId),
      ),
    );
    server.post(
      '/api/v1/projects/assistant/runs/cancel',
      { schema: { body: ProjectAssistantRunQuerySchema } },
      route<Static<typeof ProjectAssistantRunQuerySchema>>(({ body }) =>
        assistant.cancel(body.projectId, body.runId),
      ),
    );
    server.post(
      '/api/v1/projects/assistant/conversations/list',
      { schema: { body: ProjectScopeSchema } },
      route<Static<typeof ProjectScopeSchema>>(({ body }) =>
        assistant.listConversations(body.projectId),
      ),
    );
    server.post(
      '/api/v1/projects/assistant/conversations/get',
      { schema: { body: ProjectAssistantConversationQuerySchema } },
      route<Static<typeof ProjectAssistantConversationQuerySchema>>(({ body }) =>
        assistant.getConversation(body.projectId, body.conversationId),
      ),
    );
  }
  server.post(
    '/api/v1/projects/settings/get',
    { schema: { body: ProjectScopeSchema } },
    route<Static<typeof ProjectScopeSchema>>(({ body }) =>
      input.projectService.getSettings(body.projectId),
    ),
  );
  server.post(
    '/api/v1/projects/settings/update',
    { schema: { body: ProjectSettingsUpdateSchema } },
    route<Static<typeof ProjectSettingsUpdateSchema>>(({ body }) =>
      input.projectService.updateSettings(body),
    ),
  );
  server.post(
    '/api/v1/projects/navigation/get',
    { schema: { body: ProjectScopeSchema } },
    route<Static<typeof ProjectScopeSchema>>(({ body }) =>
      input.projectService.getNavigation(body.projectId),
    ),
  );
  server.post(
    '/api/v1/projects/list',
    { schema: { body: EmptyBodySchema } },
    route(async () => {
      const projects = await input.projects.listProjects();
      if (input.host === 'web') return projects;
      return Promise.all(
        projects.map(async (project) => {
          // A missing or invalid local project remains visible so it can be reopened or removed.
          const navigation = await input.projectService
            .getNavigation(project.id)
            .catch(() => undefined);
          return { ...project, navigation };
        }),
      );
    }),
  );
  server.post(
    '/api/v1/projects/stack/get',
    { schema: { body: ProjectScopeSchema } },
    route<Static<typeof ProjectScopeSchema>>((request) =>
      input.projectService.getStack(request.body.projectId),
    ),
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
  } else if (input.host === 'desktop') {
    server.post(
      '/api/v1/projects/create',
      { schema: { body: CreateProjectSchema } },
      route<Static<typeof CreateProjectSchema>>(
        ({ body }) => input.projectService.createProject!(body),
        201,
      ),
    );
    server.post(
      '/api/v1/projects/open',
      { schema: { body: OpenProjectSchema } },
      route<Static<typeof OpenProjectSchema>>(({ body }) =>
        input.projectService.openProject!(body),
      ),
    );
  }
  server.post(
    '/api/v1/projects/rename',
    { schema: { body: RenameProjectBodySchema } },
    route<Static<typeof RenameProjectBodySchema>>((request) =>
      input.projectService.renameProject(request.body.projectId, request.body.name),
    ),
  );
  server.post(
    '/api/v1/projects/delete',
    { schema: { body: ProjectScopeSchema } },
    route<Static<typeof ProjectScopeSchema>>(async ({ body }) => {
      const remove = () => input.projectService.deleteProject(body.projectId);
      if (assistant) await assistant.deleteProject(body.projectId, remove);
      else await remove();
      return { deleted: true as const };
    }),
  );
  server.post(
    '/api/v1/pages/list',
    { schema: { body: ProjectScopeSchema } },
    route<Static<typeof ProjectScopeSchema>>((request) =>
      input.projects.listPages(request.body.projectId),
    ),
  );
  server.post(
    '/api/v1/pages/create',
    { schema: { body: CreatePageBodySchema } },
    route<Static<typeof CreatePageBodySchema>>((request) => {
      const { projectId, ...body } = request.body;
      return input.projectService.createPage(projectId, body);
    }, 201),
  );
  server.post(
    '/api/v1/pages/rename',
    { schema: { body: RenamePageBodySchema } },
    route<Static<typeof RenamePageBodySchema>>((request) =>
      input.projectService.renamePage(
        request.body.projectId,
        request.body.pageId,
        request.body.name,
      ),
    ),
  );
  server.post(
    '/api/v1/pages/duplicate',
    { schema: { body: PageScopeSchema } },
    route<Static<typeof PageScopeSchema>>(
      (request) => input.projectService.duplicatePage(request.body.projectId, request.body.pageId),
      201,
    ),
  );
  server.post(
    '/api/v1/pages/delete',
    { schema: { body: PageScopeSchema } },
    route<Static<typeof PageScopeSchema>>(async (request) => {
      await input.projectService.deletePage(request.body.projectId, request.body.pageId);
      return { deleted: true as const };
    }),
  );
};
