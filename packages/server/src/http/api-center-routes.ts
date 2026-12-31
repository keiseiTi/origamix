import { ApiCenterCommands as commands } from '@origamix/shared';
import { Check } from '@sinclair/typebox/value';
import type { Static, TObject } from '@sinclair/typebox';
import { EmptyBodySchema } from './body-schemas';
import type { RouteRegistrationContext } from './types';

export const registerApiCenterRoutes = ({ server, input, route }: RouteRegistrationContext) => {
  const center = input.apiCenter;
  if (!center) return;
  const post = <S extends TObject>(
    path: string,
    body: S,
    handle: (data: Static<S>) => Promise<unknown>,
  ) => {
    server.post(
      '/api/v1/' + path,
      {
        schema: { body },
        // Business success codes distinguish 0, "0" and false. Never coerce request values.
        validatorCompiler: () => (value) =>
          Check(body, value) ? { value } : { error: new Error('API 中心请求格式无效') },
      },
      route<Static<S>>((request) => handle(request.body)),
    );
  };
  post('api-center/scenarios', commands.scenarios, center.scenarios);
  post('api-center/scenario', commands.scenario, center.scenario);
  post('api-center/scenario/edit', commands.editScenario, center.editScenario);
  post('api-center/export', commands.export, center.export);
  post('api-center/list', EmptyBodySchema, center.list);
  post('api-center/create', commands.create, ({ name, requestId }) =>
    center.create(name, requestId),
  );
  post('api-center/read', commands.read, ({ apiProjectId }) => center.read(apiProjectId));
  post('projects/api/references', commands.references, ({ projectId, snapshotId }) =>
    center.references(projectId, snapshotId),
  );
  post('projects/api/installed', commands.installed, ({ projectId }) =>
    center.installed(projectId),
  );
  post('api-center/preview', commands.preview, ({ change }) => center.preview(change));
  post('api-center/confirm', commands.confirm, async ({ change, confirmation, requestId }) => {
    const commit = () => center.confirm(change, confirmation, requestId);
    if (!('projectId' in change)) return commit();
    let receipt;
    await input.projectAgent.withIdleProject(change.projectId, async () => {
      receipt = await commit();
    });
    return receipt;
  });
  post('api-center/receipt', commands.receipt, ({ scope, requestId }) =>
    center.receipt(scope, requestId),
  );
};
