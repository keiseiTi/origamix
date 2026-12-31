import { useErrorToast } from '@/hooks/use-error-toast';
import { Spinner } from '@origamix/ui';
import { RuntimePreview } from '@/preview/runtime-preview';
import { LayoutEffect } from './layout-effect';
import { PageApiSession, PreviewSession } from './preview-session';
import { useEffect, useState, useRef } from 'react';
import {
  isHostToPreviewMessage,
  type HostToPreviewMessage,
  type PreviewToHostMessage,
} from './protocol';

const postToHost = (message: PreviewToHostMessage): void => {
  const target = location.protocol === 'file:' ? '*' : location.origin;
  window.parent.postMessage(message, target);
};

export const PreviewApp = (): React.JSX.Element | null => {
  const params = new URLSearchParams(window.location.search);
  const projectId = params.get('projectId') ?? '';
  const pageId = params.get('pageId') ?? '';
  const application = params.get('application') === '1';
  const [message, setMessage] = useState<HostToPreviewMessage>();
  const observationPort = useRef<MessagePort | null>(null);
  const reportSequence = useRef(0);
  useEffect(() => {
    if (!projectId || !pageId) return;
    const channel = new MessageChannel();
    observationPort.current = channel.port1;
    let currentSnapshotId: string | undefined;
    channel.port1.onmessage = (event: MessageEvent): void => {
      if (
        event.data?.type === 'origamix.preview.locate' &&
        event.data.snapshotId === currentSnapshotId &&
        typeof event.data.elementId === 'string' &&
        event.data.elementId.length <= 128
      ) {
        const element = document.querySelector(
          `[data-element-id="${CSS.escape(event.data.elementId)}"]`,
        );
        element?.scrollIntoView({ block: 'center', inline: 'nearest' });
        element?.animate(
          [{ outline: '3px solid #2563eb' }, { outline: '3px solid transparent' }],
          1400,
        );
        return;
      }
      if (!isHostToPreviewMessage(event.data)) return;
      if (
        event.data.projectId !== projectId ||
        application !== Boolean(event.data.layout) ||
        (!application && event.data.pageId !== pageId)
      )
        return;
      const next = event.data;
      currentSnapshotId = next.snapshot.snapshotId;
      setMessage((current) =>
        current?.snapshot.snapshotId === next.snapshot.snapshotId
          ? { ...current, snapshot: { ...current.snapshot, theme: next.snapshot.theme } }
          : next,
      );
      document.documentElement.dataset.theme = event.data.snapshot.theme;
      document.documentElement.classList.toggle('dark', event.data.snapshot.theme === 'dark');
    };
    const target = location.protocol === 'file:' ? '*' : location.origin;
    window.parent.postMessage({ type: 'origamix.preview.ready', projectId, pageId }, target, [
      channel.port2,
    ]);
    return () => {
      observationPort.current = null;
      channel.port1.close();
    };
  }, [application, pageId, projectId]);

  useErrorToast(!projectId || !pageId ? '预览缺少项目或页面标识' : undefined);

  if (!projectId || !pageId) return null;
  if (!message)
    return (
      <div className='grid h-screen place-items-center'>
        <Spinner aria-label='读取页面' />
      </div>
    );

  const { snapshot, layout } = message;
  const runtime = (
    <RuntimePreview
      stack={snapshot.stack}
      theme={snapshot.theme}
      schema={snapshot.schema}
      installedMaterials={snapshot.installedMaterials}
      pageId={snapshot.pageId}
      revisionId={`${snapshot.snapshotId}:${snapshot.pageId}`}
      onObservation={
        layout
          ? undefined
          : (record) =>
              observationPort.current?.postMessage({
                type: 'origamix.preview.observation',
                snapshotId: snapshot.snapshotId,
                record,
              })
      }
      onOutcome={({ outcome, diagnostics }) => {
        const message = {
          type: 'origamix.preview.outcome' as const,
          projectId,
          pageId: snapshot.pageId,
          report: {
            snapshotId: snapshot.snapshotId,
            pageId: snapshot.pageId,
            pageHash: snapshot.hash,
            reportSequence: ++reportSequence.current,
            outcome,
            diagnostics,
          },
        };
        if (layout) observationPort.current?.postMessage(message);
        else postToHost(message);
      }}
    />
  );
  if (layout) {
    const navigate = (targetPageId: string) =>
      observationPort.current?.postMessage({
        type: 'origamix.preview.navigate',
        snapshotId: snapshot.snapshotId,
        pageId: targetPageId,
      });
    return (
      <div className='h-screen overflow-auto bg-background text-foreground'>
        <PreviewSession
          snapshot={snapshot}
          layout={layout}
          pageId={snapshot.pageId}
          navigate={navigate}
          fail={() =>
            observationPort.current?.postMessage({
              type: 'origamix.preview.failure',
              snapshotId: snapshot.snapshotId,
            })
          }
        >
          <LayoutEffect
            mode={snapshot.theme}
            config={layout.shell}
            title={layout.title}
            enabled={layout.enabled && !layout.shell.standalonePageIds.includes(snapshot.pageId)}
            variant={layout.variant}
            pages={layout.pages}
            currentPageId={snapshot.pageId}
            onNavigate={navigate}
          >
            {runtime}
          </LayoutEffect>
        </PreviewSession>
      </div>
    );
  }
  return (
    <main className='flex h-screen flex-col bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100'>
      <div className='min-h-0 flex-1 overflow-auto'>
        {snapshot.api || snapshot.application ? (
          <PageApiSession key={snapshot.snapshotId} snapshot={snapshot}>
            {runtime}
          </PageApiSession>
        ) : (
          runtime
        )}
      </div>
    </main>
  );
};
