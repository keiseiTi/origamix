import { errorMessage } from '@/lib/error-message';
import { resolveInstalledMaterials } from '@origamix/shared';
import { useBackendServices } from '@/services/context';
import { useEffect, useMemo, useState } from 'react';
import type { EditorMaterialRegistration } from '@origamix/editor';

import { loadEditorMaterials, loadRuntimeMaterials } from './loaders';

export const useEditorMaterials = (projectId: string, enabled: boolean) => {
  const { projectsService, materialCenter } = useBackendServices();
  const [attempt, setAttempt] = useState(0);
  useEffect(
    () =>
      materialCenter.subscribe((id) => {
        if (id === projectId) setAttempt((n) => n + 1);
      }),
    [materialCenter, projectId],
  );
  const scope = useMemo(() => ({ projectId, attempt }), [projectId, attempt]);
  const [result, setResult] = useState<{
    scope: typeof scope;
    registration?: EditorMaterialRegistration;
    Provider?: Awaited<ReturnType<typeof loadRuntimeMaterials>>['Provider'];
    error?: string;
  } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    projectsService
      .stack(scope.projectId)
      .then((stack) =>
        Promise.all([
          loadEditorMaterials(stack.materialSet),
          loadRuntimeMaterials(stack.materialSet),
          materialCenter.installed(projectId),
        ]),
      )
      .then(async ([registration, runtime, items]) => {
        const code = items.length
          ? (await import('@origamix/materials/antd/editor')).projectEditorMaterials(items)
          : [];
        if (active)
          setResult({
            scope,
            registration: !items.length
              ? registration
              : {
                  ...registration,
                  catalog: {
                    ...registration.catalog,
                    materials: [...registration.catalog.materials, ...code.map((m) => m.manifest)],
                  },
                  groups: [
                    ...registration.groups,
                    { title: '项目代码物料', hidden: true, children: code },
                  ],
                  blocks: [...resolveInstalledMaterials(items), ...(registration.blocks ?? [])],
                },
            Provider: runtime.Provider,
          });
      })
      .catch((reason: unknown) => {
        if (active)
          setResult({
            scope,
            error: errorMessage(reason, '无法加载项目物料'),
          });
      });
    return () => {
      active = false;
    };
  }, [scope, enabled, projectsService, materialCenter, projectId]);

  return {
    registration: result?.scope === scope ? result.registration : undefined,
    Provider: result?.scope === scope ? result.Provider : undefined,
    error: result?.scope === scope ? result.error : undefined,
    retry: () => setAttempt((value) => value + 1),
  };
};
