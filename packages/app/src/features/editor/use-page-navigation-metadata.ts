import { errorMessage } from '@/lib/error-message';
import { useBackendServices } from '@/services/context';
import { useEffect, useState } from 'react';
import type { PageNavigationMetadata } from '@origamix/shared';

export const usePageNavigationMetadata = (projectId: string, active: boolean) => {
  const { projectsService, subscribeProjectPagesChanged } = useBackendServices();
  const [result, setResult] = useState<{
    projectId: string;
    value?: PageNavigationMetadata;
    error?: string;
  }>();

  useEffect(() => {
    if (!active) return;
    let current = true,
      sequence = 0;
    const load = () => {
      const identity = ++sequence;
      void projectsService
        .navigation(projectId)
        .then((info) => {
          if (current && sequence === identity)
            setResult({
              projectId,
              value:
                info.runtime === 'origamix'
                  ? { pages: info.pages, appVariables: info.appVariables }
                  : undefined,
            });
        })
        .catch((reason: unknown) => {
          if (current && sequence === identity)
            setResult({
              projectId,
              error: errorMessage(reason, '无法读取项目页面列表'),
            });
        });
    };
    load();
    const unsubscribe = subscribeProjectPagesChanged(projectId, load);
    return () => {
      current = false;
      unsubscribe();
    };
  }, [projectId, active, projectsService, subscribeProjectPagesChanged]);

  return result?.projectId === projectId ? result : undefined;
};
