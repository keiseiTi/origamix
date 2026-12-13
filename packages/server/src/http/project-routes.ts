import { Type, type Static } from '@sinclair/typebox';
import {
  ProjectAgentStartSchema,
  ProjectAgentRunQuerySchema,
  ProjectAgentResumeSchema,
  ProjectAgentDecisionSchema,
  ProjectAgentHistorySchema,
  ProjectAgentConversationQuerySchema,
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
  const projectAgent = input.projectAgent;
  if (projectAgent) {
    server.addHook('preClose', projectAgent.shutdown);
    const RunList = Type.Pick(ProjectAgentConversationQuerySchema, ['projectId', 'before'], {
      additionalProperties: false,
    });
    server.post(
      '/api/v1/projects/agent/runs/list',
      { schema: { body: RunList } },
      route<Static<typeof RunList>>(({ body }) =>
        projectAgent.listProjectRuns(body.projectId, body.before),
      ),
    );
    server.post(
      '/api/v1/projects/agent/runs/start',
      { schema: { body: ProjectAgentStartSchema } },
      route<Static<typeof ProjectAgentStartSchema>>(({ body }) => projectAgent.start(body)),
    );
    server.post(
      '/api/v1/projects/agent/runs/decide',
      { schema: { body: ProjectAgentDecisionSchema } },
      route<Static<typeof ProjectAgentDecisionSchema>>(({ body }) => projectAgent.decide(body)),
    );
    server.post(
      '/api/v1/projects/agent/runs/resume',
      { schema: { body: ProjectAgentResumeSchema } },
      route<Static<typeof ProjectAgentResumeSchema>>(({ body }) => projectAgent.resume(body)),
    );
    server.post(
      '/api/v1/projects/agent/runs/get',
      { schema: { body: ProjectAgentRunQuerySchema } },
      route<Static<typeof ProjectAgentRunQuerySchema>>(({ body }) =>
        projectAgent.getRun(body.projectId, body.runId),
      ),
    );
    server.post(
      '/api/v1/projects/agent/runs/cancel',
      { schema: { body: ProjectAgentRunQuerySchema } },
      route<Static<typeof ProjectAgentRunQuerySchema>>(({ body }) =>
        projectAgent.cancel(body.projectId, body.runId),
      ),
    );
    server.post(
      '/api/v1/projects/agent/conversations/list',
      { schema: { body: ProjectAgentHistorySchema } },
      route<Static<typeof ProjectAgentHistorySchema>>(({ body }) =>
        projectAgent.listConversations(body.projectId, body),
      ),
    );
    server.post(
      '/api/v1/projects/agent/conversations/get',
      { schema: { body: ProjectAgentConversationQuerySchema } },
      route<Static<typeof ProjectAgentConversationQuerySchema>>(({ body }) =>
        projectAgent.getConversation(body.projectId, body.conversationId, {
          limit: body.limit,
          before: body.before,
          runIds: body.runIds,
          includeRunning: body.includeRunning,
        }),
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
      if (projectAgent) await projectAgent.deleteProject(body.projectId, remove);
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
    '/api/v1/pages/delete/check',
    { schema: { body: PageScopeSchema } },
    route<Static<typeof PageScopeSchema>>(async ({ body }) => {
      await input.projectService.checkPageDeletion(body.projectId, body.pageId);
      return { allowed: true };
    }),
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
