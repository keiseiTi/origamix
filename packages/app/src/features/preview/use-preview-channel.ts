import { useWorkbench } from '@/store/workbench';
import { useBackendServices } from '@/services/context';
import type { RuntimeObservation } from '@origamix/runtime';
import { parsePreviewObservation } from '@/preview/observation-protocol';
import { nanoid } from 'nanoid';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { equalJson, type PagePreviewReport, type PagePreviewSnapshot } from '@origamix/shared';
import type { HostToPreviewMessage } from '@/preview/protocol';
import {
  acceptPreviewPort,
  closePreviewPort,
  readPreviewFrameMessage,
} from '@/preview/frame-channel';

import { loadPagePreviewSnapshot } from '@/preview/load-page-preview';
import type { AppTheme } from '@/store/preferences';

export interface PreviewChannelOptions {
  active: boolean;
  projectId: string;
  pageId: string;
  externalWorkingChange: number | symbol | null;
  theme: AppTheme;
}

type ObservationLog = { records: RuntimeObservation[]; dropped: number };
const appendObservation = (
  current: ObservationLog,
  record: RuntimeObservation,
  gap: number,
): ObservationLog => {
  // The validated field lengths bound each entry by a fixed worst-case JSON size.
  const records = [...current.records, record];
  const excess = Math.max(0, records.length - 100);
  if (excess) {
    // Preserve the latest render status while keeping intervening records for trace checks.
    const preserveFirst =
      records[0]?.kind === 'render' &&
      !records.some((entry, index) => index > 0 && entry.kind === 'render');
    records.splice(preserveFirst ? 1 : 0, excess);
  }
  return { records, dropped: current.dropped + gap + excess };
};
export const usePreviewChannel = ({
  active,
  projectId,
  pageId,
  externalWorkingChange,
  theme,
}: PreviewChannelOptions) => {
  const { workspace } = useWorkbench();
  const backend = useBackendServices();
  const { runtimeService } = backend;
  const [frameKey, setFrameKey] = useState<string | null>(active ? '' : null);
  if (active && frameKey === null) setFrameKey('');
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [observation, setObservation] = useState<ObservationLog>({ records: [], dropped: 0 });
  const [renderDiagnostics, setRenderDiagnostics] = useState<PagePreviewReport['diagnostics']>([]);
  const [displayedSnapshot, setDisplayedSnapshot] = useState<PagePreviewSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const generation = useRef(0);
  const currentSnapshot = useRef<PagePreviewSnapshot | null>(null);
  const reportSequence = useRef(0);
  const observedAt = useRef(0);
  const snapshotPort = useRef<MessagePort | null>(null);

  const attachFrame = useCallback((frame: HTMLIFrameElement | null) => {
    if (frame !== iframeRef.current) {
      closePreviewPort(snapshotPort);
    }
    iframeRef.current = frame;
  }, []);

  useEffect(
    () => () => {
      generation.current += 1;
      currentSnapshot.current = null;
    },
    [projectId, pageId],
  );
  const previewUrl = useMemo(() => {
    const url = new URL('preview.html', document.baseURI);
    url.search = new URLSearchParams({ projectId, pageId }).toString();
    return url.toString();
  }, [pageId, projectId]);

  const publishSnapshot = useCallback(
    (next: PagePreviewSnapshot): void => {
      snapshotPort.current?.postMessage({
        type: 'origamix.preview.snapshot',
        projectId,
        pageId,
        snapshot: next,
      } satisfies HostToPreviewMessage);
    },
    [pageId, projectId],
  );

  const replaceSnapshot = useCallback(
    (next: PagePreviewSnapshot): void => {
      const hasRetainedSnapshot = currentSnapshot.current !== null;
      currentSnapshot.current = next;
      reportSequence.current = 0;
      setObservation({ records: [], dropped: 0 });
      setRenderDiagnostics([]);
      setDisplayedSnapshot(next);
      if (hasRetainedSnapshot) {
        // Ignore messages from the old frame while React mounts its replacement.
        iframeRef.current = null;
        closePreviewPort(snapshotPort);
        setFrameKey(next.snapshotId);
      } else {
        publishSnapshot(next);
      }
    },
    [publishSnapshot],
  );

  useEffect(() => {
    const hot = import.meta.hot;
    if (!hot) return;
    const reload = () => {
      const retained = currentSnapshot.current;
      if (retained) replaceSnapshot({ ...retained, snapshotId: nanoid() });
    };
    hot.on('origamix:preview-updated', reload);
    return () => hot.off?.('origamix:preview-updated', reload);
  }, [replaceSnapshot]);

  const readSnapshot = useCallback(
    async (apply: (next: PagePreviewSnapshot) => void): Promise<void> => {
      const requestGeneration = ++generation.current;
      setRefreshing(true);
      try {
        const next = await loadPagePreviewSnapshot(backend, projectId, pageId, theme, workspace);
        if (requestGeneration !== generation.current) return;
        apply(next);
        setError(null);
      } catch (reason) {
        if (requestGeneration !== generation.current) return;
        const message = reason instanceof Error ? reason.message : '无法读取页面';
        setError(message);
      } finally {
        if (requestGeneration === generation.current) setRefreshing(false);
      }
    },
    [backend, pageId, projectId, theme, workspace],
  );

  const refresh = () => readSnapshot(replaceSnapshot);

  const syncPreview = useCallback(
    () =>
      readSnapshot((next) => {
        const retained = currentSnapshot.current;
        if (
          retained &&
          retained.workingVersion === next.workingVersion &&
          retained.hash === next.hash &&
          retained.api?.revision === next.api?.revision &&
          retained.environmentId === next.environmentId &&
          equalJson(retained.application ?? null, next.application ?? null) &&
          equalJson(retained.stack, next.stack)
        ) {
          // Keep the runtime alive while updating the revision used for reports.
          currentSnapshot.current = { ...next, snapshotId: retained.snapshotId };
          return;
        }
        replaceSnapshot(next);
      }),
    [readSnapshot, replaceSnapshot],
  );

  const reportRender = useCallback(
    async (report: PagePreviewReport): Promise<void> => {
      const current = currentSnapshot.current;
      if (
        !current ||
        current.pageId !== report.pageId ||
        current.snapshotId !== report.snapshotId ||
        current.hash !== report.pageHash ||
        report.reportSequence <= reportSequence.current
      )
        return;
      reportSequence.current = report.reportSequence;
      setRenderDiagnostics(report.diagnostics);
      observedAt.current = Math.max(Date.now(), observedAt.current + 1);
      const isCurrent = () => {
        const latest = currentSnapshot.current;
        return (
          latest?.snapshotId === report.snapshotId &&
          latest.workingVersion === current.workingVersion &&
          latest.revisionId === current.revisionId &&
          reportSequence.current === report.reportSequence
        );
      };
      try {
        const result = await runtimeService.report(projectId, report.pageId, {
          revisionId: current.revisionId,
          workingVersion: current.workingVersion,
          workingHash: current.hash,
          previewId: report.snapshotId,
          reportSequence: report.reportSequence,
          outcome: report.outcome,
          observedAt: new Date(observedAt.current).toISOString(),
          diagnostics: report.diagnostics.map((diagnostic) => ({
            ...diagnostic,
            pageId: report.pageId,
            revisionId: current.revisionId,
          })),
        });
        if (isCurrent() && result.disposition === 'accepted' && report.outcome === 'success')
          setError(null);
      } catch (reason) {
        if (isCurrent())
          setError(reason instanceof Error ? reason.message : '无法记录页面渲染状态');
      }
    },
    [projectId, runtimeService],
  );

  useEffect(() => {
    const receive = (event: MessageEvent): void => {
      const message = readPreviewFrameMessage(event, iframeRef.current, { projectId, pageId });
      if (!message) return;
      if (message.type === 'origamix.preview.ready') {
        const port = acceptPreviewPort(event, snapshotPort.current);
        if (!port) return;
        snapshotPort.current = port;
        let lastSequence = 0;
        let runtimeSessionId: string | undefined;
        port.onmessage = ({ data }: MessageEvent<unknown>) => {
          const snapshot = currentSnapshot.current;
          if (snapshotPort.current !== port || !snapshot) return;
          const record = parsePreviewObservation(data, snapshot.snapshotId);
          if (
            !record ||
            (runtimeSessionId && record.runtimeSessionId !== runtimeSessionId) ||
            record.sequence <= lastSequence
          )
            return;
          if (
            record.kind === 'flow' &&
            (!Object.hasOwn(snapshot.schema.elements, record.elementId) ||
              !Object.hasOwn(snapshot.schema.flows, record.flowId))
          )
            return;
          runtimeSessionId = record.runtimeSessionId;
          const gap = record.sequence - lastSequence - 1;
          lastSequence = record.sequence;
          setObservation((current) => appendObservation(current, record, gap));
        };
        const retained = currentSnapshot.current;
        if (retained) publishSnapshot(retained);
      } else if (snapshotPort.current) {
        void reportRender(message.report);
      }
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [pageId, projectId, publishSnapshot, reportRender]);

  useEffect(() => {
    if (!active) return;
    const initial = window.setTimeout(() => void syncPreview(), 0);
    return () => {
      window.clearTimeout(initial);
      generation.current += 1;
    };
  }, [active, externalWorkingChange, syncPreview]);

  useEffect(() => {
    const retained = currentSnapshot.current;
    if (!retained || retained.theme === theme) return;
    const next = { ...retained, theme };
    currentSnapshot.current = next;
    publishSnapshot(next);
  }, [publishSnapshot, theme]);

  const locate = (elementId: string) => {
    const snapshot = currentSnapshot.current;
    if (!snapshot || !Object.hasOwn(snapshot.schema.elements, elementId)) return false;
    snapshotPort.current?.postMessage({
      type: 'origamix.preview.locate',
      snapshotId: snapshot.snapshotId,
      elementId,
    });
    return true;
  };
  return {
    frameKey,
    attachFrame,
    previewUrl,
    refresh,
    refreshing,
    error,
    displayedSnapshot,
    observation,
    renderDiagnostics,
    locate,
  };
};
