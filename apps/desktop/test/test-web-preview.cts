/* eslint-disable @typescript-eslint/no-require-imports -- Electron loads this CommonJS entry through tsx/cjs. */
delete process.env.NODE_OPTIONS;
const { app, BrowserWindow } = require('electron') as typeof import('electron');
const { mkdtempSync, rmSync } = require('node:fs') as typeof import('node:fs');
const { join } = require('node:path') as typeof import('node:path');
const { tmpdir } = require('node:os') as typeof import('node:os');
const { seedPreviewPage, verifyPreview, waitFor } =
  require('./preview-isolation.cts') as typeof import('./preview-isolation.cts');

const { bindPatients, verifyPatients } =
  require('./patient-preview.cts') as typeof import('./patient-preview.cts');
const { verifyRequestEditor } =
  require('./request-editor.cts') as typeof import('./request-editor.cts');
const { verifyScenarios } =
  require('./verify-scenarios.cts') as typeof import('./verify-scenarios.cts');
const { verifyApiLibrary } = require('./api-library.cts') as typeof import('./api-library.cts');
const { verifyProjectExport } =
  require('./project-export.cts') as typeof import('./project-export.cts');

const state = mkdtempSync(join(tmpdir(), 'origamix-web-preview-'));
app.setPath('userData', state);
process.on('exit', () => rmSync(state, { recursive: true, force: true }));
const url = new URL(process.argv[2]);
const password = process.argv[3];
const projectId = process.argv[4];
if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1')
  throw new Error('Expected the local Web integration server');

const login = async (window: InstanceType<typeof BrowserWindow>) => {
  if (new URL(window.webContents.getURL()).pathname !== '/auth/login')
    throw new Error('Production workbench did not require login');
  await window.webContents.executeJavaScript(`(() => {
    document.querySelector('input[name="password"]').value = ${JSON.stringify(password)};
    document.querySelector('form').requestSubmit();
  })()`);
  await waitFor(() => new URL(window.webContents.getURL()).pathname === '/');
};

app
  .whenReady()
  .then(async () => {
    const window = new BrowserWindow({ show: false });
    window.webContents.on('console-message', (event) => {
      if (event.level === 'error') console.error(event.message);
    });
    if (password === 'standalone') {
      await window.loadURL(url.href);
      await verifyPatients(window.webContents.mainFrame);
      app.exit(0);
      return;
    }
    await window.loadURL(url.origin);
    if (password) await login(window);
    if (projectId) {
      await waitFor(() =>
        window.webContents.executeJavaScript(`(() => {
          const create = document.querySelector('button[aria-label="新建项目"]');
          if (!create || create.disabled) return false;
          create.click();
          return true;
        })()`),
      );
      await waitFor(() =>
        window.webContents.executeJavaScript(
          `Boolean(document.querySelector('[role="dialog"] #projectCode'))`,
        ),
      );
      const directoryVisible = await window.webContents.executeJavaScript(
        `Boolean(document.querySelector('[role="dialog"] #directory')?.getClientRects().length)`,
      );
      if (directoryVisible)
        throw new Error('Database project creation asked for a local directory');
      await window.webContents
        .executeJavaScript(`[...document.querySelectorAll('[role="dialog"] button')]
        .find((button) => button.textContent.trim() === '取消').click()`);
    }
    const fixture: { name: string; pageName: string; pageId: string } = await window.webContents
      .executeJavaScript(`(async () => {
    const baseUrl = location.origin + '/api/v1';
    const request = async (path, body = {}) => {
      const response = await fetch(baseUrl + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.message || 'Web smoke request failed');
      return result.data;
    };
    const projects = await request('/projects/list');
    const project = ${projectId ? `projects.find((item) => item.id === ${JSON.stringify(projectId)})` : 'projects[0]'};
    const pageName = 'Preview ' + project.id;
    const page = await request('/pages/create', { projectId: project.id, name: pageName, slug: 'home' });
    await (${seedPreviewPage.toString()})(request, project.id, baseUrl, page.id);
    return { name: project.name, pageName, pageId: page.id };
  })()`);
    if (projectId) {
      await verifyApiLibrary(window, projectId, process.argv[6]!);
      await bindPatients(window.webContents.mainFrame, projectId, fixture.pageId);
    }
    await window.loadURL(password ? new URL('/workspace/direct/', url).href : url.origin);
    const preview = await verifyPreview(
      window.webContents,
      fixture.pageName,
      projectId ? () => verifyScenarios(window.webContents, projectId, fixture.pageId) : undefined,
    );
    if (projectId) await verifyPatients(preview);
    if (projectId) {
      await window.webContents.executeJavaScript(
        `document.querySelector('button[aria-label="退出预览"]').click()`,
      );
      await waitFor(() =>
        window.webContents.executeJavaScript(`(() => {
          const edit = document.querySelector('button[aria-label="编辑"]');
          if (!edit || edit.disabled || !edit.getClientRects().length) return false;
          edit.click();
          return true;
        })()`),
      );
      await waitFor(() =>
        window.webContents.executeJavaScript(`(() => {
          const save = [...document.querySelectorAll('button')].find((button) =>
            button.getClientRects().length && !button.disabled && button.getAttribute('aria-label') === '保存',
          );
          if (!save) return false;
          save.click();
          return true;
        })()`),
      );
      await waitFor(() =>
        window.webContents.executeJavaScript(`(async () => {
          const response = await fetch('/api/v1/pages/working-state/get', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(${JSON.stringify({ projectId, pageId: fixture.pageId })}),
          });
          const result = await response.json();
          if (!result.success) throw new Error('Unable to verify the saved preview page');
          const { workingHash, savedSchemaHash, schema } = result.data;
          return Boolean(workingHash && workingHash === savedSchemaHash && schema.elements.preview_button);
        })()`),
      );
    }
    if (projectId) await verifyRequestEditor(window);
    if (projectId)
      await verifyProjectExport(
        window.webContents,
        projectId,
        process.argv[5] ?? join(state, 'export.zip'),
        fixture.name,
      );
    if (password) {
      await window.webContents.session.cookies.remove(url.origin, 'origamix-loopback-session');
      const checkSession = () =>
        window.webContents.executeJavaScript("window.dispatchEvent(new Event('focus')); void 0");
      const loginLink = () =>
        window.webContents.executeJavaScript(
          `Boolean(document.querySelector('[role="status"] a[href="/auth/login"]'))`,
        );
      await checkSession();
      await waitFor(loginLink);

      const reauth = new BrowserWindow({ show: false });
      await reauth.loadURL(new URL('/auth/login', url).href);
      await login(reauth);
      reauth.destroy();
      await checkSession();
      await waitFor(async () => !(await loginLink()));
      if (new URL(window.webContents.getURL()).pathname !== '/workspace/direct/')
        throw new Error('Reauthentication moved the current workbench');
      await window.webContents.executeJavaScript(
        `document.querySelector('[aria-label="退出登录"]').click()`,
      );
      await waitFor(() => new URL(window.webContents.getURL()).pathname === '/auth/login');
    }
    app.exit(0);
  })
  .catch((error: unknown) => {
    console.error(error);
    app.exit(1);
  });
