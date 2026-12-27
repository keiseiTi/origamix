import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopApi } from '@origamix/shared';

// Custom APIs for renderer
const api: DesktopApi = {
  platform: process.platform === 'darwin' ? 'darwin' : 'other',
  backend: {
    getConnection: (): Promise<{ baseUrl: string; token: string; serviceInstanceId: string }> =>
      ipcRenderer.invoke('backend:get-connection'),
    onStatusChanged: (listener) => {
      const receive = (_event: Electron.IpcRendererEvent, status: unknown) => {
        if (status === 'restarting' || status === 'ready' || status === 'unavailable')
          listener(status);
      };
      ipcRenderer.on('backend:status-changed', receive);
      return () => ipcRenderer.removeListener('backend:status-changed', receive);
    },
  },
  dialog: {
    chooseProjectParent: (): Promise<{ directoryGrantId: string; displayPath: string } | null> =>
      ipcRenderer.invoke('dialog:choose-project-parent'),
    chooseExistingProject: (): Promise<{ directoryGrantId: string; displayPath: string } | null> =>
      ipcRenderer.invoke('dialog:choose-existing-project'),
  },
  settings: {
    getProfile: (): Promise<{ name: string; iconBackground: string }> =>
      ipcRenderer.invoke('settings:profile:get'),
    saveProfile: (input: {
      name: string;
      iconBackground: string;
    }): Promise<{ name: string; iconBackground: string }> =>
      ipcRenderer.invoke('settings:profile:save', input),
  },
};

if (process.isMainFrame) contextBridge.exposeInMainWorld('api', api);
