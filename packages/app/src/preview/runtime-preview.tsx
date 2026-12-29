import { errorMessage } from '@/lib/error-message';
import { useErrorToast } from '@/hooks/use-error-toast';
import { Button, Spinner } from '@origamix/ui';
import { loadRuntimeMaterials } from '@/materials/loaders';
import {
  type ProjectStack,
  type MaterialPackage,
  type OrigamixPageSchema,
  type PreviewRenderDiagnostic,
} from '@origamix/shared';
import { useEffect, useEffectEvent, useMemo, useState } from 'react';

import { OrigamixPage, type RuntimeOutcome, type RuntimeObservation } from '@origamix/runtime';
import type { OrigamixPageSchema as Schema } from '@origamix/shared';

type RenderOutcome =
  | { outcome: 'success'; diagnostics: PreviewRenderDiagnostic[] }
  | { outcome: 'failed'; diagnostics: PreviewRenderDiagnostic[] };

const toPreviewOutcome = (outcome: RuntimeOutcome): RenderOutcome => {
  const diagnostics = outcome.diagnostics
    .filter((diagnostic) => diagnostic.stage !== 'event')
    .map((diagnostic) => ({ ...diagnostic, severity: 'error' as const }));
  return { outcome: diagnostics.length ? 'failed' : 'success', diagnostics };
};

const PreviewRenderError = ({ error, retry }: { error: Error; retry: () => void }) => {
  useErrorToast(`应用渲染失败：${error.message}`);
  return (
    <div className='m-auto max-w-lg rounded-xl border border-border bg-popover p-5 text-sm'>
      <Button className='mt-4' size='sm' variant='secondary' onClick={retry}>
        重试渲染
      </Button>
    </div>
  );
};

export const RuntimePreview = ({
  schema,
  installedMaterials,
  stack,
  revisionId,
  theme,
  onOutcome,
  onObservation,
}: {
  schema: OrigamixPageSchema;
  installedMaterials?: MaterialPackage[];
  pageId: string;
  stack: ProjectStack;
  revisionId: string;
  theme: 'light' | 'dark';
  onObservation?: (record: RuntimeObservation) => void;
  onOutcome?: (outcome: RenderOutcome) => void;
}): React.JSX.Element => {
  const key = JSON.stringify(stack.materialSet);
  const [attempt, setAttempt] = useState(0);
  const scope = useMemo(() => ({ key, attempt }), [key, attempt]);
  const [loaded, setLoaded] = useState<{
    scope: typeof scope;
    materials?: Awaited<ReturnType<typeof loadRuntimeMaterials>>;
    error?: string;
  } | null>(null);
  useEffect(() => {
    let active = true;
    loadRuntimeMaterials(JSON.parse(scope.key) as ProjectStack['materialSet'])
      .then((materials) => {
        if (active) setLoaded({ scope, materials });
      })
      .catch((reason: unknown) => {
        if (active)
          setLoaded({
            scope,
            error: errorMessage(reason, '无法加载运行物料'),
          });
      });
    return () => {
      active = false;
    };
  }, [scope]);
  const current = loaded?.scope === scope ? loaded : null;
  const reportLoadFailure = useEffectEvent((message: string) =>
    onOutcome?.({
      outcome: 'failed',
      diagnostics: [
        {
          code: 'MATERIAL_LOAD_FAILED',
          stage: 'load',
          severity: 'error',
          safeMessage: message.slice(0, 2_000) || '无法加载运行物料',
        },
      ],
    }),
  );
  useEffect(() => {
    if (current?.error) reportLoadFailure(current.error);
  }, [current?.error, revisionId]);
  useErrorToast(current?.error ? `${current.error}。页面草稿已保留。` : undefined);

  const components = useMemo(
    () =>
      installedMaterials?.length
        ? current?.materials?.projectMaterials(installedMaterials)
        : current?.materials?.components,
    [current?.materials, installedMaterials],
  );
  if (current?.error)
    return (
      <div className='grid h-screen place-content-center gap-3 p-6 text-sm'>
        <Button variant='secondary' onClick={() => setAttempt((value) => value + 1)}>
          重试加载物料
        </Button>
      </div>
    );
  if (!current?.materials || !components)
    return (
      <div className='grid h-screen place-items-center'>
        <Spinner aria-label='加载运行物料' />
      </div>
    );
  const Provider = current.materials.Provider;
  return (
    <Provider mode={theme}>
      <div className='size-full overflow-auto bg-white dark:bg-zinc-950'>
        <OrigamixPage
          key={revisionId}
          schema={schema as Schema}
          installedMaterials={installedMaterials}
          materials={components}
          onObservation={onObservation}
          onOutcome={(outcome) => onOutcome?.(toPreviewOutcome(outcome))}
          renderError={(error, retry) => <PreviewRenderError error={error} retry={retry} />}
        />
      </div>
    </Provider>
  );
};
