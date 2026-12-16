import { defaultApplicationConfig, type ApplicationConfig } from '@origamix/shared';

// Never include values, header contents, runtime sessions or initialization scripts in model context.
export const applicationSummary = (config: ApplicationConfig = defaultApplicationConfig()) => ({
  variables: config.variables.map(({ name, type, description }) => ({ name, type, description })),
  request: {
    baseURL: config.request.baseURL,
    credentials: config.request.credentials,
    timeout: config.request.timeout,
    headerNames: config.request.headers.map(({ name }) => name),
  },
  auth: config.auth,
  initialization: config.onInit
    ? Object.values(config.onInit.flow.nodes).map((node) => node.type)
    : [],
});
