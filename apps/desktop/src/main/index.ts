import {
  readModelSettings,
  decryptModelApiKey,
  readModelApiKey,
  saveModelSettings,
} from './settings/model-settings';
import { readUserProfile, saveUserProfile } from './settings/user-profile';
import { createBackendLifecycle } from './backend-lifecycle';
import { registerDevelopmentControl } from './development-control';
import { app, shell, BrowserWindow, ipcMain, screen, dialog } from 'electron';
import { join } from 'path';
import { resolveDesktopConfig } from './config';
import { installApplicationMenu } from './menu';
import { pathToFileURL } from 'node:url';
import { assertWorkbenchCaller, isTrustedWorkbenchUrl } from './workbench-security';
import { modelProviders } from '@origamix/server/model-catalog';
import type { BackendStatus } from '@origamix/shared';

if (!app.isPackaged) {
  // The terminal runner can close its output pipes before Electron finishes quitting.
  const handleOutputError = (error: NodeJS.ErrnoException): void => {
    if (error.code !== 'EPIPE') throw error;
  };
  process.stdout.on('error', handleOutputError);
  process.stderr.on('error', handleOutputError);
}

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
    if (!app.isPackaged) console.info('[Origamix Desktop] 工作台窗口已关闭');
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

const openWorkbench = async (): Promise<void> => {
  const window = createWindow();
  workbenchWindow = window;
  try {
    if (desktopConfig.rendererUrl) {
      await reloadDevelopmentWorkbench();
    } else {
      await window.loadFile(desktopConfig.rendererPath);
    }
    window.show();
  } catch (error) {
    if (!window.isDestroyed()) window.destroy();
    throw error;
  }
};

const reportStartupFailure = (error: unknown): void => {
  const message = error instanceof Error ? error.message : '启动失败';
  console.error(message);
  dialog.showErrorBox('Origamix 无法启动', message);
  app.quit();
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

    await openWorkbench();
    if (!app.isPackaged && process.env.ORIGAMIX_DEVELOPMENT_CONTROL === '1') {
      const dispose = await registerDevelopmentControl({
        pauseBackend: lifecycle.pauseBackend,
        resumeBackend: lifecycle.resumeBackend,
        reloadWorkbench: reloadDevelopmentWorkbench,
        disconnect: () => {
          console.info('[Origamix Desktop] 开发控制管道已关闭，正在退出');
          app.quit();
        },
      });
      app.once('will-quit', dispose);
    }

    app.on('activate', () => {
      // On macOS it's common to re-create a window in the app when the
      // dock icon is clicked and there are no other windows open.
      if (!workbenchWindow || workbenchWindow.isDestroyed()) {
        void openWorkbench().catch(reportStartupFailure);
      }
    });
  })
  .catch(reportStartupFailure);

if (!app.isPackaged) {
  app.on('render-process-gone', (_event, contents, details) => {
    if (contents !== workbenchWindow?.webContents || details.reason === 'clean-exit') return;
    console.error(
      `[Origamix Desktop] 工作台渲染进程退出，reason=${details.reason}，code=${details.exitCode}`,
    );
  });
  app.on('child-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    console.error(
      `[Origamix Desktop] 子进程退出，type=${details.type}，reason=${details.reason}，code=${details.exitCode}`,
    );
  });
  process.on('SIGTERM', () => {
    console.info('[Origamix Desktop] 收到 SIGTERM，正在退出');
    app.quit();
  });
}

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
