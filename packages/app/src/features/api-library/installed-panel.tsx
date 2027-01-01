import { useEffect, useState } from 'react';
import { useBackendServices } from '@/services/context';
import { errorMessage } from '@/lib/error-message';
import { createPreviewClient, modes, type RequestPlan } from '@/preview/request-session';
import { RequestSetup } from '../preview/request-setup';
import type {
  ApiChangeRequest,
  ApiExecutionManifest,
  ApiSnapshot,
  ApplicationConfig,
} from '@origamix/shared';
import type { RequestClient } from '@origamix/runtime';
import { InstalledReview } from './installed-review';
import { DebugRequest } from '../api-center/debug';
import { Button } from '@origamix/ui';
import { compileInstallation, inspectApiDocument } from '@origamix/api-core';

type Props = {
  snapshot: ApiSnapshot | null;
  editable: boolean;
  canUpgrade: (id: string) => boolean;
  preview: (change: ApiChangeRequest) => void;
};
export const InstalledPanel = ({ snapshot, editable, preview, canUpgrade }: Props) => {
  const { projectsService } = useBackendServices();
  const [session, setSession] = useState<{ client: RequestClient; plan: RequestPlan }>();
  const [setup, setSetup] = useState<{
    api: ApiExecutionManifest;
    application?: ApplicationConfig;
  }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => () => session?.client.dispose(), [session]);
  const configure = async () => {
    if (!snapshot) return;
    setSession(undefined);
    setBusy(true);
    setError('');
    try {
      const { manifest } = await compileInstallation(snapshot);
      const { application } = await projectsService.settings(snapshot.projectId);
      setSetup({ api: manifest, application });
    } catch (reason) {
      setError(errorMessage(reason, '无法准备调试'));
    } finally {
      setBusy(false);
    }
  };
  if (!snapshot?.services.length)
    return (
      <p className='py-10 text-center text-sm text-muted-foreground'>
        此应用尚未关联接口。去「API 项目」选择要关联的操作。
      </p>
    );
  return (
    <section className='space-y-4'>
      <h2 className='font-semibold'>已安装的服务 · 修订 {snapshot.revision}</h2>
      {error && (
        <p role='alert' className='text-destructive'>
          {error}
        </p>
      )}
      {setup ? (
        <RequestSetup
          scope='debug'
          snapshot={{ api: setup.api, environmentId: 'preview' }}
          application={setup.application}
          start={(plan) => {
            // Never initialize application code in the trusted workbench.
            const client = createPreviewClient(
              setup.application,
              { api: setup.api, requests: plan, environmentId: 'preview' },
              location.origin,
            );
            setSession({ client, plan });
            setSetup(undefined);
          }}
          cancel={() => setSetup(undefined)}
        />
      ) : (
        <Button variant='outline' disabled={busy} onClick={() => void configure()}>
          {session ? '切换调试方式 · ' + modes[session.plan.mode] : '配置调试会话'}
        </Button>
      )}
      {snapshot.services.map((service) => {
        const { operations } = inspectApiDocument(service.document);
        return (
          <section key={service.serviceId} className='divide-y rounded-xl border'>
            <div className='flex flex-wrap items-center justify-between gap-3 p-4'>
              <div className='min-w-0'>
                <h3 className='break-all font-medium'>{service.name}</h3>
                <p className='break-all text-sm text-muted-foreground'>
                  {service.source ? '来源修订 ' + service.source.revision : '独立副本'} ·{' '}
                  {service.endpoints[0]?.baseUrl ?? '未配置地址'}
                </p>
              </div>
              {editable && service.source && (
                <Button
                  variant='outline'
                  size='sm'
                  onClick={() =>
                    preview({
                      kind: 'detach',
                      projectId: snapshot.projectId,
                      serviceId: service.serviceId,
                      installedRevision: snapshot.revision,
                    })
                  }
                >
                  解除关联
                </Button>
              )}
            </div>
            <InstalledReview
              snapshot={snapshot}
              service={service}
              canUpgrade={!!service.source && canUpgrade(service.source.apiProjectId)}
              editable={editable}
              preview={preview}
            />
            {service.operations.map(({ apiId, pointer }) => {
              const op = operations.get(pointer);
              return (
                <div
                  key={snapshot.snapshotId + apiId}
                  className='flex flex-wrap gap-3 break-all px-4 py-3 font-mono text-sm'
                >
                  <strong>{op?.method}</strong>
                  {op?.path ?? pointer}
                  <span className='text-xs text-muted-foreground'>{apiId}</span>
                  {op && session && (
                    <div className='w-full font-sans'>
                      <DebugRequest
                        doc={snapshot}
                        op={{
                          apiId,
                          serviceId: service.serviceId,
                          path: op.path,
                          method: op.method,
                        }}
                        session={session.client}
                        real={session.plan.routes.some(
                          (route) => route.apiId === apiId && route.target === 'http',
                        )}
                        environmentId='preview'
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        );
      })}
    </section>
  );
};
