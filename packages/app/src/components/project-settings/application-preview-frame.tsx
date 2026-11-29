import { useEffect, useRef, useState } from 'react';
import { Button, Spinner } from '@origamix/ui';
import { EditorToolbar } from '@origamix/editor';
import { EyeOff } from 'lucide-react';
import { projectShellIssue, type ProjectSettings } from '@origamix/shared';
import { loadPagePreviewSnapshot } from '@/preview/load-page-preview';
import { isPreviewToHostMessage, type HostToPreviewMessage } from '@/preview/protocol';
import { usePreferencesStore } from '@/store/preferences';
import { flushEditor } from '@/store/workspace';

export const ApplicationPreviewFrame = ({
  settings,
  initialPageId,
  onExit,
}: {
  settings: ProjectSettings;
  initialPageId: string;
  onExit: () => void;
}) => {
  const { projectId, pages, shell, layout } = settings;
  const [requestedPageId, requestPage] = useState(initialPageId);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ pageId: string; attempt: number; error?: string }>();
  const [page, setPage] = useState<HostToPreviewMessage>();
  const frame = useRef<HTMLIFrameElement>(null);
  const port = useRef<MessagePort | null>(null);
  const current = useRef<HostToPreviewMessage | undefined>(undefined);
  const activeRequest = useRef(false);
  const busy = result?.pageId !== requestedPageId || result.attempt !== attempt;
  const issue = projectShellIssue(shell, pages);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (
        !frame.current ||
        event.source !== frame.current.contentWindow ||
        event.origin !== 'null' ||
        !isPreviewToHostMessage(event.data) ||
        event.data.type !== 'origamix.preview.ready' ||
        event.data.projectId !== projectId ||
        event.data.pageId !== initialPageId ||
        event.ports.length !== 1 ||
        port.current
      )
        return;
      const channel = event.ports[0];
      port.current = channel;
      channel.onmessage = ({ data }: MessageEvent) => {
        if (
          port.current !== channel ||
          activeRequest.current ||
          data?.type !== 'origamix.preview.navigate' ||
          data.snapshotId !== current.current?.snapshot.snapshotId ||
          data.pageId === current.current?.pageId ||
          !pages.some((page) => page.pageId === data.pageId)
        )
          return;
        activeRequest.current = true;
        requestPage(data.pageId);
      };
      if (current.current) channel.postMessage(current.current);
    };
    window.addEventListener('message', receive);
    return () => {
      window.removeEventListener('message', receive);
      port.current?.close();
      port.current = null;
    };
  }, [initialPageId, pages, projectId]);

  useEffect(() => {
    if (issue) return;
    let discarded = false;
    activeRequest.current = true;
    void (async () => {
      try {
        await flushEditor(requestedPageId);
        if (discarded) return;
        const snapshot = await loadPagePreviewSnapshot(
          projectId,
          requestedPageId,
          usePreferencesStore.getState().theme,
        );
        if (discarded) return;
        const next: HostToPreviewMessage = {
          type: 'origamix.preview.snapshot',
          projectId,
          pageId: requestedPageId,
          snapshot,
          layout: {
            title: settings.name,
            shell,
            enabled: layout.enabled,
            variant: layout.initialVariant,
            pages: pages.map(({ pageId, name }) => ({ pageId, name })),
          },
        };
        current.current = next;
        port.current?.postMessage(next);
        setPage(next);
        setResult({ pageId: requestedPageId, attempt });
      } catch (reason) {
        if (!discarded)
          setResult({
            pageId: requestedPageId,
            attempt,
            error: reason instanceof Error ? reason.message : '无法读取页面预览',
          });
      } finally {
        if (!discarded) activeRequest.current = false;
      }
    })();
    return () => {
      discarded = true;
    };
  }, [attempt, issue, layout, pages, projectId, requestedPageId, settings.name, shell]);

  const previewUrl = new URL('preview.html', document.baseURI);
  previewUrl.search = new URLSearchParams({
    projectId,
    pageId: initialPageId,
    application: '1',
  }).toString();

  return (
    <section className='flex min-h-0 min-w-0 flex-1 flex-col bg-background'>
      <EditorToolbar>
        <span className='min-w-0 truncate text-sm font-medium text-muted-foreground'>
          {settings.name} / 应用预览
        </span>
        <div className='flex shrink-0 items-center gap-1'>
          {requestedPageId !== initialPageId && (
            <Button
              size='sm'
              variant='ghost'
              onClick={() => requestPage(initialPageId)}
              disabled={busy}
            >
              返回起始页
            </Button>
          )}
          <Button size='sm' variant='secondary' className='px-2 text-xs' onClick={onExit}>
            <EyeOff size={15} />
            退出预览
          </Button>
        </div>
      </EditorToolbar>
      <div className='relative min-h-0 flex-1 bg-background'>
        {page && (
          <iframe
            ref={frame}
            title='应用布局和页面预览'
            className='block size-full border-0'
            sandbox='allow-scripts'
            src={previewUrl.toString()}
          />
        )}
        {(issue || busy || result?.error) && (
          <div className='absolute inset-0 grid place-content-center gap-3 bg-background/95 p-5 text-center'>
            {issue || result?.error ? (
              <>
                <p role='alert' className='text-sm text-destructive'>
                  {issue || result?.error}
                </p>
                {!issue && (
                  <Button
                    size='sm'
                    variant='outline'
                    onClick={() => setAttempt((value) => value + 1)}
                  >
                    重试读取
                  </Button>
                )}
              </>
            ) : (
              <Spinner aria-label='读取页面' className='m-auto' />
            )}
          </div>
        )}
      </div>
    </section>
  );
};
