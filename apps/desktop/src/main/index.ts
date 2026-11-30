import { createBackendLifecycle } from './backend-lifecycle';
import { registerDevelopmentControl } from './development-control';
import { app, shell, BrowserWindow, ipcMain, screen, dialog, safeStorage } from 'electron';
import { join } from 'path';
import { resolveDesktopConfig } from './config';
import { installApplicationMenu } from './menu';
import { pathToFileURL } from 'node:url';
import { assertWorkbenchCaller, isTrustedWorkbenchUrl } from './workbench-security';
import { writeFile, readFile, rename, rm } from 'fs/promises';
import { randomUUID } from 'node:crypto';
import { defaultModelReference, modelProviders } from '@origamix/server/model-catalog';
import type { BackendStatus } from '@origamix/shared';

let desktopConfig: ReturnType<typeof resolveDesktopConfig>;
const workbenchEntryUrl = (): string =>
  desktopConfig.rendererUrl ?? pathToFileURL(desktopConfig.rendererPath).href;

let workbenchWindow: BrowserWindow | undefined;

const createWindow = (): BrowserWindow => {
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width, height } = primaryDisplay.workAreaSize;

  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: width,
    height: height,
    show: false,
    x: 0,
    y: 0,
    minWidth: 1280,
    minHeight: 768,
    resizable: true,
    title: 'OrigaMix',
    autoHideMenuBar: true,
    ...(process.platform === 'darwin'
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 12, y: 12 },
        }
      : {}),
    webPreferences: {
      preload: desktopConfig.preloadPath,
      sandbox: false,
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  mainWindow.on('ready-to-show', () => {
    // mainWindow.webContents.openDevTools();

    mainWindow.show();
  });
  mainWindow.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'warning',
      message: '当前有尚未确认写入的页面草稿',
      detail: '留在工作台可以等待提交完成，或在提交失败后重试。',
      buttons: ['留在工作台', '仍然离开'],
      defaultId: 0,
      cancelId: 0,
    });
    if (choice === 1) event.preventDefault();
  });
  mainWindow.on('closed', () => {
    if (workbenchWindow === mainWindow) workbenchWindow = undefined;
  });

  mainWindow.webContents.setWindowOpenHandler((details) => {
    const protocol = new URL(details.url).protocol;
    if (protocol === 'https:' || protocol === 'http:') void shell.openExternal(details.url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedWorkbenchUrl(url, workbenchEntryUrl())) event.preventDefault();
  });
  mainWindow.webContents.on('will-redirect', (event, url) => {
    if (!isTrustedWorkbenchUrl(url, workbenchEntryUrl())) event.preventDefault();
  });

  if (desktopConfig.rendererUrl) {
    void mainWindow.loadURL(desktopConfig.rendererUrl);
  } else {
    void mainWindow.loadFile(desktopConfig.rendererPath);
  }
  return mainWindow;
};

const reloadDevelopmentWorkbench = async (): Promise<void> => {
  const window = workbenchWindow;
  for (let attempt = 0; ; attempt += 1) {
    if (!window || window.isDestroyed() || workbenchWindow !== window)
      throw new Error('工作台窗口已关闭');
    try {
      await window.loadURL(workbenchEntryUrl());
      return;
    } catch (error) {
      // Vite may reload the document while its dependency optimizer settles.
      const navigationAborted =
        error instanceof Error &&
        (('code' in error && error.code === 'ERR_ABORTED') ||
          ('errno' in error && error.errno === -3));
      if (!navigationAborted || attempt >= 3) throw error;
      await new Promise<void>((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
    }
  }
};

let backend: ReturnType<typeof createBackendLifecycle> | undefined;
const notifyBackendStatus = (status: BackendStatus): void => {
  const contents = workbenchWindow?.webContents;
  if (
    contents &&
    !contents.isDestroyed() &&
    isTrustedWorkbenchUrl(contents.getURL(), workbenchEntryUrl())
  )
    contents.send('backend:status-changed', status);
};

interface StoredModelSettings {
  provider: string;
  model: string;
  encryptedApiKeys: Record<string, string>;
}

const isSupportedModel = (provider: unknown, model: unknown): boolean =>
  modelProviders.some(
    (entry) => entry.id === provider && entry.models.some(({ id }) => id === model),
  );

interface UserProfileSettings {
  name: string;
  iconBackground: string;
}

const allowedIconBackgrounds = new Set([
  '#2563eb',
  '#7c3aed',
  '#db2777',
  '#dc2626',
  '#d97706',
  '#059669',
  '#475569',
]);

const modelSettingsPath = (): string => {
  return join(app.getPath('userData'), 'model-settings.json');
};

const userProfileSettingsPath = (): string => {
  return join(app.getPath('userData'), 'user-profile.json');
};

const readUserProfile = async (): Promise<UserProfileSettings> => {
  try {
    const value = JSON.parse(
      await readFile(userProfileSettingsPath(), 'utf8'),
    ) as UserProfileSettings;
    return {
      name: value.name?.trim().slice(0, 40) || 'Origamix 用户',
      iconBackground: allowedIconBackgrounds.has(value.iconBackground)
        ? value.iconBackground
        : '#2563eb',
    };
  } catch {
    return { name: 'Origamix 用户', iconBackground: '#2563eb' };
  }
};

const saveUserProfile = async (input: {
  name: string;
  iconBackground: string;
}): Promise<UserProfileSettings> => {
  const name = input.name?.trim();
  if (!name || name.length > 40) throw new Error('用户名称应为 1–40 个字符');
  if (!allowedIconBackgrounds.has(input.iconBackground)) throw new Error('不支持该头像背景色');
  const profile = { name, iconBackground: input.iconBackground };
  await writeFile(userProfileSettingsPath(), `${JSON.stringify(profile, null, 2)}\n`, {
    mode: 0o600,
  });
  return profile;
};

const readModelSettings = async (): Promise<StoredModelSettings> => {
  const encryptedApiKeys: Record<string, string> = {};
  try {
    const value = JSON.parse(
      await readFile(modelSettingsPath(), 'utf8'),
    ) as Partial<StoredModelSettings> & {
      encryptedApiKey?: unknown;
    };
    for (const { id } of modelProviders) {
      const key = value.encryptedApiKeys?.[id];
      if (typeof key === 'string' && key) encryptedApiKeys[id] = key;
    }
    if (!encryptedApiKeys.deepseek && typeof value.encryptedApiKey === 'string')
      encryptedApiKeys.deepseek = value.encryptedApiKey;
    if (value.provider && value.model && isSupportedModel(value.provider, value.model))
      return { provider: value.provider, model: value.model, encryptedApiKeys };
  } catch {
    // A missing or malformed settings file starts with the default model.
  }
  return { ...defaultModelReference, encryptedApiKeys };
};

const decryptModelApiKey = (encryptedKey?: string): string | undefined => {
  if (!encryptedKey || !safeStorage.isEncryptionAvailable()) return undefined;
  try {
    return safeStorage.decryptString(Buffer.from(encryptedKey, 'base64'));
  } catch {
    return undefined;
  }
};

const readModelApiKey = async (provider?: string): Promise<string | undefined> => {
  if (!provider || !modelProviders.some(({ id }) => id === provider)) return undefined;
  const { encryptedApiKeys } = await readModelSettings();
  return decryptModelApiKey(encryptedApiKeys[provider]);
};

let pendingModelSave: Promise<unknown> = Promise.resolve();

const saveModelSettings = (input: unknown): Promise<{ hasApiKey: boolean }> => {
  const save = pendingModelSave.then(async () => {
    if (!input || typeof input !== 'object') throw new Error('暂不支持该模型配置');
    const { provider, model, apiKey: rawKey } = input as Record<string, unknown>;
    if (
      typeof provider !== 'string' ||
      typeof model !== 'string' ||
      !isSupportedModel(provider, model)
    )
      throw new Error('暂不支持该模型配置');
    if (rawKey !== undefined && typeof rawKey !== 'string') throw new Error('API Key 格式无效');
    const apiKey = rawKey?.trim();
    const { encryptedApiKeys } = await readModelSettings();
    if (!apiKey && !decryptModelApiKey(encryptedApiKeys[provider]))
      throw new Error('请输入此站点的 API Key');
    if (apiKey && apiKey.length < 8) throw new Error('API Key 格式无效');
    if (apiKey && !safeStorage.isEncryptionAvailable())
      throw new Error('当前系统无法安全保存 API Key');
    if (apiKey) encryptedApiKeys[provider] = safeStorage.encryptString(apiKey).toString('base64');

    const path = modelSettingsPath();
    const temporaryPath = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(
        temporaryPath,
        `${JSON.stringify({ provider, model, encryptedApiKeys }, null, 2)}\n`,
        {
          mode: 0o600,
          flag: 'wx',
        },
      );
      await rename(temporaryPath, path);
    } finally {
      await rm(temporaryPath, { force: true });
    }
    return { hasApiKey: true };
  });
  pendingModelSave = save.catch(() => undefined);
  return save;
};

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app
  .whenReady()
  .then(async () => {
    // Set app user model id for windows
    app.setAppUserModelId('com.origamix');

    // Keep the existing data directory across the display-name change.
    const userDataPath = app.isPackaged
      ? join(app.getPath('appData'), 'origamix')
      : app.getPath('userData');
    app.setPath('userData', userDataPath);
    app.setName('OrigaMix');
    installApplicationMenu();

    desktopConfig = resolveDesktopConfig({
      packaged: app.isPackaged,
      mainDirectory: __dirname,
      resourcesPath: process.resourcesPath,
      userDataPath: app.getPath('userData'),
    });
    const lifecycle = createBackendLifecycle({
      config: desktopConfig,
      logDirectory: app.getPath('logs'),
      workbenchOrigin: new URL(workbenchEntryUrl()).origin,
      notifyStatus: notifyBackendStatus,
      readModelApiKey,
      readModelReference: async () => {
        const settings = await readModelSettings();
        return `${settings.provider}/${settings.model}`;
      },
    });
    backend = lifecycle;
    await lifecycle.ensureBackend();
    const handleWorkbench = (
      channel: string,
      listener: Parameters<typeof ipcMain.handle>[1],
    ): void => {
      ipcMain.handle(channel, (event, ...args) => {
        assertWorkbenchCaller(event, workbenchWindow?.webContents, workbenchEntryUrl());
        return listener(event, ...args);
      });
    };
    handleWorkbench('backend:get-connection', () => lifecycle.ensureBackend());
    handleWorkbench('dialog:choose-project-parent', async () => {
      const result = await dialog.showOpenDialog({
        properties: ['openDirectory', 'createDirectory'],
      });
      return result.canceled || !result.filePaths[0]
        ? null
        : lifecycle.grantDirectory(result.filePaths[0]);
    });
    handleWorkbench('dialog:choose-existing-project', async () => {
      const result = await dialog.showOpenDialog({ properties: ['openDirectory'] });
      return result.canceled || !result.filePaths[0]
        ? null
        : lifecycle.grantDirectory(result.filePaths[0]);
    });
    handleWorkbench('settings:model:get', async () => {
      const settings = await readModelSettings();
      return {
        provider: settings.provider,
        model: settings.model,
        hasApiKey: Boolean(decryptModelApiKey(settings.encryptedApiKeys[settings.provider])),
      };
    });
    handleWorkbench('settings:model:providers', async () => {
      const { encryptedApiKeys } = await readModelSettings();
      return modelProviders.map((provider) => ({
        ...provider,
        hasApiKey: Boolean(decryptModelApiKey(encryptedApiKeys[provider.id])),
      }));
    });
    handleWorkbench('settings:model:save', (_event, input) => saveModelSettings(input));
    handleWorkbench('settings:profile:get', () => readUserProfile());
    handleWorkbench('settings:profile:save', (_event, input) => saveUserProfile(input));

    workbenchWindow = createWindow();
    if (!app.isPackaged && process.env.ORIGAMIX_DEVELOPMENT_CONTROL === '1') {
      const dispose = registerDevelopmentControl({
        pauseBackend: lifecycle.pauseBackend,
        resumeBackend: lifecycle.resumeBackend,
        reloadWorkbench: reloadDevelopmentWorkbench,
        disconnect: () => app.quit(),
      });
      app.once('will-quit', dispose);
    }

    app.on('activate', () => {
      // On macOS it's common to re-create a window in the app when the
      // dock icon is clicked and there are no other windows open.
      if (!workbenchWindow || workbenchWindow.isDestroyed()) workbenchWindow = createWindow();
    });
  })
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : '本地服务启动失败';
    console.error(message);
    dialog.showErrorBox('Origamix 无法启动', message);
    app.quit();
  });

// Let the development supervisor use the normal backend shutdown lifecycle.
if (!app.isPackaged) process.on('SIGTERM', () => app.quit());

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

let backendShutdownComplete = false;
app.on('will-quit', (event) => {
  if (!backend || backendShutdownComplete) return;
  event.preventDefault();
  void backend.shutdown().then(() => {
    if (backendShutdownComplete) return;
    backendShutdownComplete = true;
    app.quit();
  });
});
