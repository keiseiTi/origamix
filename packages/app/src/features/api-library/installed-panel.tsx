import { useEffect, useRef } from 'react';
import type { RequestClient } from '@origamix/runtime';
import { DebugRequest } from '../api-center/debug';
import { Button } from '@origamix/ui';
import type { ApiChangeRequest, ApiSnapshot } from '@origamix/shared';
import { inspectApiDocument } from '@origamix/api-core';

type Props = {
  snapshot: ApiSnapshot | null;
  editable: boolean;
  preview: (change: ApiChangeRequest) => void;
};
export const InstalledPanel = ({ snapshot, editable, preview }: Props) => {
  const sessionRef = useRef<RequestClient | undefined>(undefined);
  useEffect(
    () => () => {
      sessionRef.current?.dispose();
      sessionRef.current = undefined;
    },
    [snapshot],
  );
  if (!snapshot?.services.length)
    return (
      <p className='py-10 text-center text-sm text-muted-foreground'>
        此应用尚未关联接口。去「API 项目」选择要关联的操作。
      </p>
    );
  return (
    <section className='space-y-4'>
      <h2 className='font-semibold'>已安装的服务 · 修订 {snapshot.revision}</h2>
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
            {service.operations.map(({ apiId, pointer }) => {
              const op = operations.get(pointer);
              return (
                <div
                  key={snapshot.snapshotId + apiId}
                  className='flex flex-wrap gap-3 break-all px-4 py-3 font-mono text-sm'
                >
                  <strong>{op?.method}</strong>
                  {op?.path ?? pointer}
                  {op && (
                    <div className='w-full font-sans'>
                      <DebugRequest
                        doc={snapshot}
                        op={{
                          apiId,
                          serviceId: service.serviceId,
                          path: op.path,
                          method: op.method,
                        }}
                        sessionRef={sessionRef}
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
