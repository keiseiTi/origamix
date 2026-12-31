import type { WorkspaceService } from './workspaces';
import { createMaterialCenter } from './material-center';
import { createProjectPageEvents } from './project-page-events';
import { createApiLibrary } from './api-library';
import { defaultHttpClient, type HttpClient } from './request';
import { createProjectsService } from './projects';
import { createSchemaService } from './schema';
import { createProjectAgentService } from './project-agent';
import { createRuntimeService } from './runtime';
import { createAgentUsageService } from './agent-usage';
import { createModelSettingsService } from './model-settings';
import { createAgentService } from './agent';
import { createProjectExportService } from './project-export';

export const createBackendServices = (client: HttpClient) => {
  const events = createProjectPageEvents();
  return {
    ...events,
    client,
    apiLibrary: createApiLibrary(client),
    materialCenter: createMaterialCenter(client),
    ...createProjectsService(client, events.notifyProjectPagesChanged),
    ...createSchemaService(client),
    ...createProjectAgentService(client),
    ...createRuntimeService(client),
    ...createAgentUsageService(client),
    ...createModelSettingsService(client),
    ...createAgentService(client),
    ...createProjectExportService(client),
  };
};
export type BackendServices = ReturnType<typeof createBackendServices>;
export interface AppServices {
  workspaces?: WorkspaceService;
  backend: BackendServices;
}
export const defaultAppServices: AppServices = {
  backend: createBackendServices(defaultHttpClient),
};
