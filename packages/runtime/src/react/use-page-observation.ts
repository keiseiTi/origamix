import { useLayoutEffect, useMemo, useRef } from 'react';
import { createObservation } from '../core/observation';
import type { RuntimeDiagnostic } from './diagnostics';
import type { OrigamixPageProps } from './page';

export const usePageObservation = ({
  schema,
  materials,
  onObservation,
}: Pick<OrigamixPageProps, 'schema' | 'materials' | 'onObservation'>) => {
  const observationSink = useRef(onObservation);

  useLayoutEffect(() => {
    observationSink.current = onObservation;
  }, [onObservation]);

  const enabled = Boolean(onObservation);

  return useMemo(() => {
    if (!enabled) return null;
    const started = performance.now();
    const observer = createObservation((record) => observationSink.current?.(record));
    let status: 'ready' | 'degraded' | 'failed' | undefined;
    let durationMs: number | undefined;
    return {
      observer,
      report: (diagnostics: RuntimeDiagnostic[]) => {
        const renderDiagnostics = diagnostics.filter((entry) => entry.stage !== 'event');
        const next = renderDiagnostics.some(
          (entry) => !entry.elementId || entry.elementId === schema.layout.root,
        )
          ? 'failed'
          : renderDiagnostics.length
            ? 'degraded'
            : 'ready';
        if (next === status) return;
        status = next;
        durationMs ??= performance.now() - started;
        observer.emit({ kind: 'render', status, durationMs });
      },
    };
  }, [enabled, schema, materials]);
};
