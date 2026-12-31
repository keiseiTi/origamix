import { useEffect, useState } from 'react';
import { compileInstallation } from '@origamix/api-core';
import type { ApiBindingDescription } from '@origamix/shared';
import { useBackendServices } from '@/services/context';
import { useErrorToast } from '@/hooks/use-error-toast';

export const useProjectApi = (projectId: string, active = true) => {
  const backend = useBackendServices();
  const [result, setResult] = useState<{
    backend: typeof backend;
    projectId: string;
    doc?: ApiBindingDescription;
    error?: string;
  }>();

  useEffect(() => {
    if (!active) return;
    let generation = 0;
    const load = () => {
      const request = ++generation;
      void backend.apiLibrary
        .installed(projectId)
        .then(async (snapshot) => {
          const document = snapshot ? (await compileInstallation(snapshot)).bindings : undefined;
          if (request === generation) setResult({ backend, projectId, doc: document });
        })
        .catch(() => {
          if (request === generation)
            setResult({ backend, projectId, error: '项目接口读取失败，请重新打开编辑器' });
        });
    };
    load();
    const unsubscribe = backend.subscribeProjectPagesChanged(projectId, load);
    return () => {
      generation++;
      unsubscribe();
    };
  }, [backend, projectId, active]);

  const current =
    result?.backend === backend && result.projectId === projectId ? result : undefined;
  useErrorToast(active ? current?.error : undefined);
  return current?.doc;
};
