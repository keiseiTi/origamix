import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import { withActor, currentActor } from '@/actor';
import { Type } from '@sinclair/typebox';
import { desktopServices, httpServices } from './services';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApplicationDatabase } from '@/database/database';
import { ProjectRepository } from '@/projects/desktop/project-repository';
import { ProjectService } from '@/projects/desktop/project-service';
import { createHttpServer } from '@/http/server';
import { openModelSettings } from '@/settings/model/service';
import { sqliteModelRepository } from '@/settings/model/repository';

const directories: string[] = [];
const templatePath = fileURLToPath(new URL('../../../template', import.meta.url));

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

describe('HTTP authentication and responses', () => {
  it('stores independent keys for sibling models and activates only the chosen one', async () => {
    const database = new ApplicationDatabase(':memory:');
    try {
      const repository = sqliteModelRepository(database);
      const options = { scope: 'local' as const, encryptionKey: Buffer.alloc(32, 19) };
      const settings = await openModelSettings(repository, options);
      const first = { provider: 'deepseek', model: 'deepseek-flash' };
      const second = { ...first, model: 'deepseek-v4-pro' };
      await settings.save({ ...first, apiKey: 'fake-first', activate: false });
      expect(settings.get().settings.hasApiKey).toBe(false);
      await settings.save(first);
      await expect(settings.save(second)).rejects.toThrow('请填写 API Key');
      const original = settings.getRunModel();
      await settings.save({ ...second, apiKey: 'fake-second', activate: false });
      expect(settings.getRunModel()).toBe(original);
      const restored = await openModelSettings(repository, options);
      expect(restored.get().settings).toMatchObject(first);
      expect(
        restored
          .get()
          .providers.find((p) => p.id === 'deepseek')
          ?.models.filter((m) => m.hasApiKey),
      ).toHaveLength(2);
      expect(JSON.stringify(restored.get())).not.toContain('fake-');
      await restored.save(second);
      expect(restored.getRunModel().modelRef).toBe('deepseek/deepseek-v4-pro');
      await restored.save(first);
      expect(restored.getRunModel().modelRef).toBe('deepseek/deepseek-flash');
      expect((await repository.get()).configs).toHaveLength(2);
    } finally {
      database.close();
    }
  });

  it('copies keys within a site and persists explicit removal without exposing the key', async () => {
    const db = new ApplicationDatabase(':memory:');
    try {
      const repo = sqliteModelRepository(db);
      const options = { scope: 'local' as const, encryptionKey: Buffer.alloc(32, 7) };
      const service = await openModelSettings(repo, options);
      const a = { provider: 'deepseek', model: 'deepseek-flash' };
      const b = { provider: 'deepseek', model: 'deepseek-v4-pro' };
      await service.save({ ...a, apiKey: 'fake-a' });
      await service.save({ ...b, reuse: a.model, activate: false, create: true });
      await expect(service.save({ ...b, reuse: a.model, create: true })).rejects.toThrow('已添加');
      await expect(service.save({ ...a, remove: true })).rejects.toThrow('停用');
      await service.save({ ...a, remove: true, confirmStop: true });
      const restored = await openModelSettings(repo, options);
      expect(restored.get().settings.hasApiKey).toBe(false);
      await restored.save(b);
      expect(restored.get().settings).toMatchObject(b);
      expect((await repo.get()).configs).toHaveLength(1);
      expect(JSON.stringify(restored.get())).not.toContain('fake-a');
      expect(restored.get().providers.map((p) => p.id)).toEqual(
        expect.arrayContaining(['moonshotai', 'moonshotai-cn', 'kimi-coding', 'openai', 'google']),
      );
      const models = openaiProvider().getModels();
      expect(
        restored
          .get()
          .providers.find((p) => p.id === 'openai')
          ?.models.map((m) => m.id),
      ).toEqual(models.filter((m) => m.reasoning === true).map((m) => m.id));
      for (const model of models.filter((m) => !m.reasoning))
        await expect(
          restored.save({ provider: 'openai', model: model.id, apiKey: 'fake' }),
        ).rejects.toThrow('不可用');
    } finally {
      db.close();
    }
  });
  it('keeps custom drafts inactive until the gateway proves reasoning and tool use', async () => {
    const db = new ApplicationDatabase(':memory:');
    try {
      const options = { scope: 'local' as const, encryptionKey: Buffer.alloc(32, 9) };
      const repo = sqliteModelRepository(db);
      const service = await openModelSettings(repo, options);
      const custom = {
        name: 'Company',
        baseUrl: 'https://models.example.com/v1',
        protocol: 'openai-completions',
        contextWindow: 64000,
        maxTokens: 8000,
        thinkingFormat: 'openai',
        vision: false,
      };
      const input = { provider: 'custom', model: 'demo', apiKey: 'fake-key', custom, create: true };
      await expect(
        service.save({ ...input, custom: { ...custom, baseUrl: 'https://127.0.0.1/v1' } }),
      ).rejects.toThrow('公网');
      await service.save({ ...input, draft: true, activate: false });
      const provider = service.get().providers.find((p) => p.name === 'Company')!.id;
      const choice = { provider, model: 'demo' };
      await expect(service.save(choice)).rejects.toThrow('验证');
      const network = vi.spyOn(globalThis, 'fetch');
      network.mockResolvedValueOnce(
        Response.json({ data: [{ id: 'demo' }, { id: 'no', reasoning: false }] }),
      );
      expect(await service.test({ ...input, discover: true })).toMatchObject({ models: ['demo'] });
      const reply = (thinking: boolean) => {
        const delta = {
          role: 'assistant',
          ...(thinking ? { reasoning_content: 'calculation' } : {}),
          tool_calls: [
            {
              index: 0,
              id: 'call_one',
              type: 'function',
              function: { name: 'check_result', arguments: '{"answer":323}' },
            },
          ],
        };
        const chunk = {
          id: 'test',
          object: 'chat.completion.chunk',
          model: 'demo',
          choices: [{ index: 0, delta, finish_reason: 'tool_calls' }],
        };
        return new Response('data: ' + JSON.stringify(chunk) + '\n\ndata: [DONE]\n\n', {
          headers: { 'Content-Type': 'text/event-stream' },
        });
      };
      network.mockResolvedValueOnce(reply(false));
      await expect(service.save({ ...choice, custom })).rejects.toThrow('推理');
      network.mockResolvedValueOnce(reply(true));
      await service.save({ ...choice, custom });
      expect(network.mock.calls.at(-1)?.[1]?.redirect).toBe('error');
      const restored = await openModelSettings(repo, options);
      expect(restored.get().settings).toMatchObject(choice);
      expect(restored.getRunModel().modelRef).toBe(provider + '/demo');
      expect(JSON.stringify(restored.get())).not.toContain('fake-key');
    } finally {
      vi.restoreAllMocks();
      db.close();
    }
  });
  it('protects Web model credentials and restores the saved setting without returning the Key', async () => {
    const database = new ApplicationDatabase(':memory:');
    const projects = new ProjectRepository(database);
    const storage = sqliteModelRepository(database);
    const repository = { ...storage, save: vi.fn(storage.save) };
    const options = {
      scope: 'development' as const,
      encryptionKey: Buffer.alloc(32, 17),
    };
    const modelSettings = await openModelSettings(repository, {
      ...options,
      fallbackApiKey: 'fake-fallback-key',
    });
    const extension = vi.fn(async () => {
      await Promise.resolve();
      return currentActor();
    });
    const identity = vi.fn(
      () => ({ subject: 'member' }) as { subject: string; workspaceId?: string } | undefined,
    );
    const accessPolicy = vi.fn(() => true);
    const server = createHttpServer({
      withActor,
      identity,
      accessPolicy,
      extensions: {
        routes: [({ post }) => post('sample/read', Type.Object({ id: Type.String() }), extension)],
      },
      host: 'web',
      desktopToken: 'web-token',
      serviceInstanceId: 'web-instance',
      ...httpServices(database),
      projectService: new ProjectService(projects, templatePath),
      createDatabaseProject: vi.fn(),
      modelSettings,
    });
    const headers = { authorization: 'Bearer web-token', 'x-origamix-service': 'web-instance' };
    const save = {
      method: 'POST' as const,
      url: '/api/v1/settings/model/save',
      payload: { provider: 'deepseek', model: 'deepseek-v4-pro', apiKey: 'fake-web-model-key' },
    };
    try {
      const sample = { ...save, url: '/api/v1/extensions/sample/read', payload: { id: 'one' } };
      expect((await server.inject(sample)).statusCode).toBe(401);
      expect((await server.inject({ ...sample, headers, payload: {} })).statusCode).toBe(400);
      expect(identity).not.toHaveBeenCalled();
      identity.mockReturnValueOnce(undefined);
      expect((await server.inject({ ...sample, headers })).statusCode).toBe(401);
      accessPolicy.mockReturnValueOnce(false);
      expect((await server.inject({ ...sample, headers })).statusCode).toBe(403);
      expect(accessPolicy).toHaveBeenCalledWith(
        expect.objectContaining({
          identity: { subject: 'member' },
          route: sample.url,
          body: sample.payload,
        }),
      );
      accessPolicy.mockReturnValueOnce(false);
      expect((await server.inject({ ...save, headers })).statusCode).toBe(403);
      expect(repository.save).not.toHaveBeenCalled();
      expect(extension).not.toHaveBeenCalled();
      expect((await server.inject({ ...sample, headers })).json()).toMatchObject({
        success: true,
        data: { subject: 'member', workspaceId: 'default' },
      });
      expect(extension).toHaveBeenCalledWith(
        expect.objectContaining({ identity: { subject: 'member' } }),
      );
      identity.mockReturnValueOnce({ subject: 'member', workspaceId: 'invalid/space' });
      expect((await server.inject({ ...sample, headers })).statusCode).toBe(401);
      const actors = [
        { subject: 'alice', workspaceId: 'one' },
        { subject: 'bob', workspaceId: 'two' },
      ];
      for (const actor of actors) identity.mockReturnValueOnce(actor);
      const results = await Promise.all(actors.map(() => server.inject({ ...sample, headers })));
      expect(results.map((response) => response.json().data)).toEqual(actors);
      expect(currentActor().subject).toBe('self-hosted');
      const denied = await server.inject(save);
      expect(denied.statusCode).toBe(401);
      expect(repository.save).not.toHaveBeenCalled();
      expect(modelSettings.getRunModel().modelRef).toBe('deepseek/deepseek-flash');

      repository.save.mockRejectedValueOnce(new Error('simulated write failure'));
      const failed = await server.inject({ ...save, headers });
      expect(failed.statusCode).toBe(500);
      expect(modelSettings.getRunModel().modelRef).toBe('deepseek/deepseek-flash');

      const saved = await server.inject({ ...save, headers });
      expect(saved.statusCode).toBe(200);
      expect(saved.json().data).toEqual({ hasApiKey: true });
      expect(modelSettings.getRunModel().modelRef).toBe('deepseek/deepseek-v4-pro');
      const unavailable = await openModelSettings(
        {
          ...repository,
          get: async () => ({
            ...(await repository.get()),
            selection: { provider: 'removed', model: 'unknown' },
          }),
        },
        { ...options, fallbackApiKey: 'fake-fallback' },
      );
      expect(unavailable.get().settings).toEqual({ provider: '', model: '', hasApiKey: false });
      expect(unavailable.get().providers.some((provider) => provider.id === 'removed')).toBe(false);
      const original = modelSettings.getRunModel();
      const alternative = {
        provider: 'qwen-token-plan-cn',
        model: 'qwen3.6-plus',
        apiKey: 'fake-alternative',
      };
      await expect(
        modelSettings.save({ ...alternative, model: 'unknown-model' }),
      ).rejects.toThrow();
      const withModel = modelSettings.captureModel();
      await modelSettings.save(alternative);
      await withModel(async () => {
        expect(modelSettings.getRunModel()).toBe(original);
      });
      expect(modelSettings.getRunModel().modelRef).toBe('qwen-token-plan-cn/qwen3.6-plus');
      await modelSettings.save({ ...alternative, apiKey: undefined });
      await modelSettings.save({ ...save.payload, apiKey: undefined });
      const reopened = await openModelSettings(repository, {
        ...options,
        fallbackApiKey: 'fake-fallback-key',
      });
      expect(reopened.get().providers.find((p) => p.id === alternative.provider)?.hasApiKey).toBe(
        true,
      );
      await expect(
        openModelSettings(repository, { ...options, scope: 'production' }),
      ).rejects.toThrow('无法解密');

      expect(reopened.get().settings).toEqual({
        provider: 'deepseek',
        model: 'deepseek-v4-pro',
        hasApiKey: true,
      });
      const response = await server.inject({
        method: 'POST',
        url: '/api/v1/settings/model/get',
        headers,
        payload: {},
      });
      expect(response.json().data).toEqual(reopened.get());
      const [persisted] = (await repository.get()).configs;
      expect(persisted?.encryptedApiKey).toEqual(expect.any(String));
      expect(persisted?.encryptedApiKey).not.toContain(save.payload.apiKey);
      expect(response.body).not.toContain(save.payload.apiKey);
      expect(response.body).not.toContain(persisted?.encryptedApiKey);
      await expect(
        openModelSettings(repository, { ...options, encryptionKey: Buffer.alloc(32, 18) }),
      ).rejects.toThrow('无法解密模型凭据');
    } finally {
      await server.close();
      database.close();
    }
  });

  it('allows desktop renderer preflights while enforcing origins and session authentication', async () => {
    const database = new ApplicationDatabase(':memory:');
    const projects = new ProjectRepository(database);
    const server = createHttpServer({
      host: 'desktop',
      desktopToken: 'desktop-token',
      serviceInstanceId: 'service-instance',
      ...desktopServices(database, projects),
      modelSettings: await openModelSettings(sqliteModelRepository(database), {
        scope: 'local',
        encryptionKey: Buffer.alloc(32, 42),
      }),
      projectService: new ProjectService(projects, templatePath),
    });
    try {
      const headers = {
        authorization: 'Bearer desktop-token',
        'x-origamix-service': 'service-instance',
      };
      const save = {
        method: 'POST' as const,
        url: '/api/v1/settings/model/save',
        payload: {
          provider: 'qwen-token-plan-cn',
          model: 'qwen3.6-plus',
          apiKey: 'fake-desktop',
        },
      };
      expect((await server.inject(save)).statusCode).toBe(401);
      expect(
        (
          await server.inject({
            ...save,
            headers,
            payload: { ...save.payload, baseURL: 'https://invalid.example' },
          })
        ).statusCode,
      ).toBe(400);
      expect((await server.inject({ ...save, headers })).statusCode).toBe(200);
      const settings = await server.inject({
        method: 'POST',
        url: '/api/v1/settings/model/get',
        headers,
        payload: {},
      });
      expect(settings.json().data.settings).toEqual({
        provider: save.payload.provider,
        model: save.payload.model,
        hasApiKey: true,
      });
      expect(settings.body).not.toContain(save.payload.apiKey);
      for (const origin of ['http://127.0.0.1:9685', 'http://localhost:9685', 'null']) {
        const preflight = await server.inject({
          method: 'OPTIONS',
          url: '/api/v1/health',
          headers: {
            origin,
            'access-control-request-method': 'GET',
            'access-control-request-headers': 'authorization,x-origamix-service',
          },
        });
        expect(preflight.statusCode).toBe(204);
        expect(preflight.headers['access-control-allow-origin']).toBe(origin);
        expect(preflight.headers.vary).toBe('Origin');
        expect(preflight.headers['access-control-allow-headers']).toContain('Authorization');
        expect(preflight.headers['access-control-allow-headers']).toContain('X-Origamix-Service');

        const denied = await server.inject({
          method: 'GET',
          url: '/api/v1/health',
          headers: { origin },
        });
        expect(denied.statusCode).toBe(401);
        expect(denied.headers['access-control-allow-origin']).toBe(origin);
        expect(denied.json()).toEqual({
          success: false,
          code: 401,
          data: null,
          message: '桌面会话无效',
        });

        const response = await server.inject({
          method: 'GET',
          url: '/api/v1/health',
          headers: {
            origin,
            authorization: 'Bearer desktop-token',
            'x-origamix-service': 'service-instance',
          },
        });
        expect(response.statusCode).toBe(200);
        expect(response.headers['access-control-allow-origin']).toBe(origin);
        expect(response.json()).toMatchObject({ success: true, code: 200 });
      }
      for (const origin of [
        'https://example.com',
        'http://127.0.0.1:5174',
        'http://localhost:9685.evil.example',
      ]) {
        for (const method of ['OPTIONS', 'GET'] as const) {
          const denied = await server.inject({
            method,
            url: '/api/v1/health',
            headers: {
              origin,
              authorization: 'Bearer desktop-token',
              'x-origamix-service': 'service-instance',
            },
          });
          expect(denied.statusCode).toBe(403);
          expect(denied.headers['access-control-allow-origin']).toBeUndefined();
          expect(denied.json()).toEqual({
            success: false,
            code: 403,
            data: null,
            message: '请求来源不受信任',
          });
        }
      }
    } finally {
      await server.close();
      database.close();
    }
  });

  it('requires the desktop session and serves the versioned API', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'origamix-http-'));
    directories.push(directory);
    const database = new ApplicationDatabase(join(directory, 'origamix.db'));
    const projects = new ProjectRepository(database);
    const timestamp = '2026-01-01T00:00:00.000Z';
    const project = {
      id: 'project_list',
      name: '列表项目',
      path: directory,
      status: 0,
      createdAt: timestamp,
      lastOpenedAt: timestamp,
    };
    const page = {
      id: 'page_list',
      projectId: project.id,
      name: '列表页面',
      slug: 'list-page',
      relativePath: 'src/pages/list-page/schema.json',
      status: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const emptyProject = { ...project, id: 'project_empty', path: join(directory, 'empty') };
    projects.reconcile(project, [page, { ...page, id: 'page_hidden', slug: 'hidden', status: 1 }]);
    projects.reconcile(emptyProject, []);
    projects.reconcile(
      { ...project, id: 'project_hidden', path: join(directory, 'hidden'), status: 1 },
      [],
    );
    const server = createHttpServer({
      host: 'desktop',
      desktopToken: 'desktop-token',
      serviceInstanceId: 'service-instance',
      ...desktopServices(database, projects),
      projectService: new ProjectService(projects, templatePath),
    });

    const denied = await server.inject({
      method: 'POST',
      url: '/api/v1/projects/list',
      payload: {},
    });
    expect(denied.statusCode).toBe(401);

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/projects/list',
      payload: {},
      headers: { authorization: 'Bearer desktop-token', 'x-origamix-service': 'service-instance' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      success: true,
      code: 200,
      data: expect.arrayContaining([
        { ...project, pages: [page], manifestMissing: true },
        { ...emptyProject, pages: [], manifestMissing: true },
      ]),
    });
    expect(response.json().data).toHaveLength(2);
    expect(response.headers['x-request-id']).toBeTruthy();
    await server.close();
    database.close();
  });

  it('uses REST status codes and the uniform failure envelope', async () => {
    const database = new ApplicationDatabase(':memory:');
    const projects = new ProjectRepository(database);
    const server = createHttpServer({
      host: 'desktop',
      desktopToken: 'desktop-token',
      serviceInstanceId: 'service-instance',
      ...desktopServices(database, projects),
      projectService: new ProjectService(projects, templatePath),
    });
    const headers = {
      authorization: 'Bearer desktop-token',
      'x-origamix-service': 'service-instance',
    };
    try {
      const malformed = await server.inject({
        method: 'POST',
        url: '/api/v1/projects/create',
        headers,
        payload: {},
      });
      expect(malformed.statusCode).toBe(400);
      expect(malformed.json()).toMatchObject({ success: false, code: 400, data: null });
      expect(malformed.json()).toHaveProperty('message');

      const missing = await server.inject({
        method: 'POST',
        url: '/api/v1/pages/working-state/get',
        headers,
        payload: { projectId: 'project_missing', pageId: 'page_missing' },
      });
      expect(missing.statusCode).toBe(404);
      expect(missing.json()).toEqual({
        success: false,
        code: 404,
        data: null,
        message: '页面不存在',
      });

      const invalidGrant = await server.inject({
        method: 'POST',
        url: '/api/v1/projects/create',
        headers,
        payload: {
          name: '测试项目',
          code: 'test-project',
          pageDirectory: 'pages',
          directoryGrantId: 'grant_missing',
        },
      });
      expect(invalidGrant.statusCode).toBe(422);
      expect(invalidGrant.json()).toEqual({
        success: false,
        code: 422,
        data: null,
        message: '目录授权已失效，请重新选择目录',
      });

      vi.spyOn(projects, 'listProjects').mockImplementation(() => {
        throw new Error('/private/user/project should not leak');
      });
      const unexpected = await server.inject({
        method: 'POST',
        url: '/api/v1/projects/list',
        payload: {},
        headers,
      });
      expect(unexpected.statusCode).toBe(500);
      expect(unexpected.json()).toEqual({
        success: false,
        code: 500,
        data: null,
        message: '服务器内部错误',
      });
    } finally {
      await server.close();
      database.close();
    }
  });
});
