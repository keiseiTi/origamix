import { errorMessage } from '@/lib/error-message';
import { useState } from 'react';
import { emptyProjectApi, type ProjectApiDocument } from '@origamix/shared';
import { Button, DialogHeader, DialogTitle, DialogFooter } from '@origamix/ui';
import { ImportForm } from '@/features/api-center/import-form';
import { useBackendServices } from '@/services/context';

export const InitialApiImport = ({
  projectId,
  finish,
  busy,
  setBusy,
}: {
  projectId: string;
  finish: () => void;
  busy: boolean;
  setBusy: (value: boolean) => void;
}) => {
  const {
    projectsService: { apiCatalog },
  } = useBackendServices();
  const [error, setError] = useState('');
  const [review, setReview] = useState<{ next: ProjectApiDocument; confirmation: string }>();
  const [doc] = useState<ProjectApiDocument>(() => ({
    ...emptyProjectApi(projectId),
    environments: [{ environmentId: 'env_default', name: '默认环境' }],
    services: [
      {
        serviceId: 'svc_default',
        name: '应用服务',
        endpoints: [{ environmentId: 'env_default', baseUrl: '/' }],
      },
    ],
  }));
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e, '接口导入失败，请重试'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>选择接口文档（可选）</DialogTitle>
      </DialogHeader>
      <p className='text-sm text-muted-foreground'>
        项目已创建。接口默认使用同源地址
        /，可以在项目的「接口调试」中调整。进入项目后，发送需求生成计划。
      </p>
      <fieldset disabled={busy} hidden={!!review} className='min-w-0 text-sm'>
        <ImportForm
          doc={doc}
          serviceId='svc_default'
          error={setError}
          review={(next) =>
            void run(async () => {
              const { confirmation } = await apiCatalog.review(next);
              setReview({ next, confirmation });
            })
          }
        />
      </fieldset>
      {review && (
        <section className='space-y-2 text-sm'>
          <strong>将新增 {review.next.operations.length} 个接口</strong>
          <ul className='max-h-56 overflow-auto'>
            {review.next.operations.map((o) => (
              <li className='break-all' key={o.apiId}>
                {o.method} {o.path} · {o.name}
              </li>
            ))}
          </ul>
        </section>
      )}
      {error && (
        <p role='alert' className='text-sm text-destructive'>
          {error}
        </p>
      )}
      <DialogFooter>
        {review ? (
          <>
            <Button
              variant='outline'
              disabled={busy}
              onClick={() => {
                setReview(undefined);
                setError('');
              }}
            >
              返回选择
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await apiCatalog.save(review.next, review.confirmation);
                  finish();
                })
              }
            >
              确认导入并进入项目
            </Button>
          </>
        ) : (
          <Button variant='outline' disabled={busy} onClick={finish}>
            跳过导入，进入项目
          </Button>
        )}
      </DialogFooter>
    </>
  );
};
