import { patientApi } from '../fixtures/patients';
import { desktopServices } from './services';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ApplicationDatabase } from '@/database/database';
import { ProjectRepository } from '@/projects/desktop/project-repository';
import { ProjectService } from '@/projects/desktop/project-service';
import { createHttpServer } from '@/http/server';
import { createProjectAgent } from '@/agent/project/planning/project-agent';
import { createProjectAgentService } from '@/agent/project/project-agent-service';
import { sqliteProjectAgentRepository } from '@/agent/project/persistence/sqlite-project-agent-repository';
import { DEFAULT_AGENT_RUN_BUDGET } from '@/agent/model/run-budget';

const templatePath = fileURLToPath(new URL('../../../template', import.meta.url));

describe('Project and Schema HTTP flows', () => {
  it('creates projects and pages and accepts a typed visual edit', async ({ onTestFinished }) => {
    const directory = await mkdtemp(join(tmpdir(), 'origamix-project-'));
    const database = new ApplicationDatabase(join(directory, 'origamix.db'));
    const projects = new ProjectRepository(database);
    const service = new ProjectService(projects, templatePath);
    service.registerGrant('grant_project', directory);
    const server = createHttpServer({
      host: 'desktop',
      desktopToken: 'desktop-token',
      serviceInstanceId: 'service-instance',
      ...desktopServices(database, projects),
      projectService: service,
      projectAgent: createProjectAgentService({
        authorize: service.getSettings,
        repository: sqliteProjectAgentRepository(database),
        answer: createProjectAgent({
          getSettings: service.getSettings,
          budget: DEFAULT_AGENT_RUN_BUDGET,
          getModel: async () => ({
            modelRef: 'fake/deterministic',
            engine: {
              run: async () => ({
                text: JSON.stringify({
                  text: '可以在布局配置里改成左侧菜单。',
                  actions: [{ kind: 'layout' }],
                }),
                usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
              }),
            },
          }),
        }),
      }),
    });
    onTestFinished(async () => {
      await server.close();
      database.close();
      await rm(directory, { recursive: true });
    });
    const headers = {
      authorization: 'Bearer desktop-token',
      'x-origamix-service': 'service-instance',
    };
    const createProject = await server.inject({
      method: 'POST',
      url: '/api/v1/projects/create',
      headers,
      payload: {
        name: '客户控制台',
        code: 'customer-console',
        pageDirectory: 'screens',
        layoutEnabled: true,
        directoryGrantId: 'grant_project',
      },
    });
    expect(createProject.statusCode).toBe(201);
    const project = createProject.json().data as { id: string; path: string };
    expect(project.path).toBe(join(directory, 'customer-console'));

    const projectId = project.id;
    const updateApi = () =>
      server.inject({
        method: 'POST',
        url: '/api/v1/projects/api/update',
        headers,
        payload: { projectId, document: patientApi(projectId) },
      });
    expect((await updateApi()).statusCode).toBe(200);
    expect((await updateApi()).statusCode).toBe(409);
    const assets = await server.inject({
      method: 'POST',
      url: '/api/v1/projects/assets/resolve',
      headers,
      payload: { projectId, apiIds: ['detail'], materials: [] },
    });
    expect(assets.json().data.operations[0].path).toBe('/patients/{id}');
    const createPage = await server.inject({
      method: 'POST',
      url: '/api/v1/pages/create',
      headers,
      payload: { projectId: project.id, name: '客户列表', slug: 'customer-list' },
    });
    expect(createPage.statusCode).toBe(201);
    const page = createPage.json().data as { id: string; slug: string };
    expect(page.slug).toBe('customer-list');
    const api = (action: string, fields: Record<string, unknown> = {}) =>
      server.inject({
        method: 'POST',
        url: '/api/v1/projects/api/' + action,
        headers,
        payload: { projectId, ...fields },
      });
    const catalog = (await api('catalog')).json().data;
    expect(catalog.document.revision).toBe(1);
    const parsed = await api('parse', {
      text: JSON.stringify({
        openapi: '3.1.0',
        paths: {
          '/users/{id}': {
            get: {
              summary: '用户',
              responses: {
                200: { content: { 'application/json': { schema: { type: 'string' } } } },
              },
            },
          },
        },
      }),
    });
    expect(parsed.statusCode).toBe(200);
    const document = patientApi(projectId);
    document.revision = 1;
    document.operations[0] = {
      ...parsed.json().data.operations[0],
      apiId: document.operations[0]!.apiId,
      serviceId: 'users',
      source: 'test',
    };
    const preview = await api('review', { document });
    expect(preview.statusCode).toBe(200);
    const { confirmation } = preview.json().data;
    expect((await api('update', { document })).statusCode).toBe(409);
    expect((await api('update', { document, confirmation })).statusCode).toBe(200);
    expect((await api('get')).json().data.operations[0].responseSchema).toEqual({ type: 'string' });
    const { layout } = await service.getSettings(project.id);
    const chat = await server.inject({
      method: 'POST',
      url: '/api/v1/projects/agent/runs/start',
      headers,
      payload: {
        projectId: project.id,
        message: '改成左侧菜单',
        clientRequestId: 'first_request',
      },
    });
    expect(chat.statusCode, chat.body).toBe(200);
    expect(chat.json().data).toMatchObject({ runId: 'first_request', status: 'running' });
    await expect
      .poll(async () => {
        const response = await server.inject({
          method: 'POST',
          url: '/api/v1/projects/agent/runs/get',
          headers,
          payload: { projectId: project.id, runId: 'first_request' },
        });
        return response.json().data?.result;
      })
      .toMatchObject({ actions: [{ kind: 'layout' }] });
    const history = await server.inject({
      method: 'POST',
      url: '/api/v1/projects/agent/conversations/get',
      headers,
      payload: {
        projectId: project.id,
        conversationId: chat.json().data.conversationId,
        limit: 20,
      },
    });
    expect(history.json().data).toMatchObject([{ runId: 'first_request', projectId: project.id }]);
    const delivery = () =>
      server.inject({
        method: 'POST',
        url: '/api/v1/pages/delivery/check',
        headers,
        payload: { projectId: project.id, pageId: page.id },
      });
    expect((await delivery()).json().data).toEqual({ issues: [] });
    expect((await service.getSettings(project.id)).layout).toEqual(layout);

    expect(
      await readFile(join(project.path, 'src', 'screens', page.slug, 'index.tsx'), 'utf8'),
    ).toContain('OrigamixPage');
    const workingBeforeResponse = await server.inject({
      method: 'POST',
      url: '/api/v1/pages/working-state/get',
      headers,
      payload: { projectId: project.id, pageId: page.id },
    });
    expect(workingBeforeResponse.statusCode).toBe(200);
    const { workingVersion, schema } = workingBeforeResponse.json().data as {
      workingVersion: number;
      schema: { layout: { root: string } };
    };
    expect(schema.layout.root).toMatch(/^container_[A-Za-z0-9_-]{8}$/);
    const draftResponse = await server.inject({
      method: 'POST',
      url: '/api/v1/pages/working-operations/apply',
      headers,
      payload: {
        projectId: project.id,
        pageId: page.id,
        baseWorkingVersion: workingVersion,
        operations: [
          {
            operation: 'addElement',
            elementId: 'form_http',
            element: {
              type: 'form',
              props: { layout: 'horizontal', colon: true, preserve: true },
            },
            parentId: schema.layout.root,
          },
        ],
      },
    });
    expect(draftResponse.statusCode, draftResponse.body).toBe(200);
    expect((await delivery()).json().data.issues).toHaveLength(1);
    expect(draftResponse.json().data).toMatchObject({
      workingVersion: workingVersion + 1,
      schema: {
        elements: {
          form_http: { type: 'form', props: { layout: 'horizontal', colon: true, preserve: true } },
        },
      },
    });
  });
});
