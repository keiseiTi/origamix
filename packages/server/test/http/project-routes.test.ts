import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ApplicationDatabase } from '@/database/database';
import { ProjectRepository } from '@/projects/project-repository';
import { ProjectService } from '@/projects/project-service';
import { createHttpServer } from '@/http/server';
import { createLayoutAssistant } from '@/agent/layout-assistant';
import { DEFAULT_AGENT_RUN_BUDGET } from '@/agent/run-budget';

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
      projects,
      projectService: service,
      layoutAssistant: createLayoutAssistant({
        getSettings: service.getSettings,
        budget: DEFAULT_AGENT_RUN_BUDGET,
        getModel: async () => ({
          modelRef: 'fake/deterministic',
          engine: {
            run: async () => ({
              text: JSON.stringify({
                kind: 'proposal',
                text: '改成左侧菜单',
                operations: [{ kind: 'appearance', variant: 'side' }],
              }),
              usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
            }),
          },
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

    const createPage = await server.inject({
      method: 'POST',
      url: '/api/v1/pages/create',
      headers,
      payload: { projectId: project.id, name: '客户列表', slug: 'customer-list' },
    });
    expect(createPage.statusCode).toBe(201);
    const page = createPage.json().data as { id: string; slug: string };
    expect(page.slug).toBe('customer-list');
    const { shell, layout, routing } = await service.getSettings(project.id);
    const proposal = await server.inject({
      method: 'POST',
      url: '/api/v1/projects/layout-assistant/propose',
      headers,
      payload: {
        projectId: project.id,
        draft: { shell, layout, routing },
        message: '改成左侧菜单',
        history: [],
      },
    });
    expect(proposal.statusCode, proposal.body).toBe(200);
    expect(proposal.json().data.operations).toEqual([{ kind: 'appearance', variant: 'side' }]);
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
