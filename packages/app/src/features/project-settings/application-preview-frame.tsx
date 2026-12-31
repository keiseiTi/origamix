import { errorMessage } from '@/lib/error-message';
import { useWorkbench } from '@/store/workbench';
import { useBackendServices } from '@/services/context';
import { ToolbarTooltip } from '../workspace/toolbar/toolbar-icon-button';
import { useEffect, useRef, useState } from 'react';
import { Button, Spinner } from '@origamix/ui';
import { WorkbenchToolbar } from '../workspace/toolbar/workbench-toolbar';
import { modeLabel } from '@/preview/request-session';
import { RequestSetup } from '../preview/request-setup';
import type { PagePreviewSnapshot } from '@origamix/shared';
import { EyeOff, House } from 'lucide-react';
import {
  authenticatedHomePage,
  applicationIssue,
  defaultProjectShell,
  isPagePreviewReport,
  projectShellIssue,
  type ProjectSettings,
} from '@origamix/shared';
import { loadPagePreviewSnapshot } from '@/preview/load-page-preview';
import type { HostToPreviewMessage } from '@/preview/protocol';
import {
  acceptPreviewPort,
  closePreviewPort,
  readPreviewFrameMessage,
} from '@/preview/frame-channel';
import { usePreferencesStore } from '@/store/preferences';

export const ApplicationPreviewFrame = ({
  settings,
  initialPageId,
  onExit,
}: {
  settings: ProjectSettings;
  initialPageId: string;
  onExit: () => void;
}) => {
  const { flushEditor, workspace } = useWorkbench();
  const backend = useBackendServices();
  const { projectId, pages, shell, layout } = settings;
  const [requestedPageId, requestPage] = useState(initialPageId);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ pageId: string; attempt: number; error?: string }>();
  const [page, setPage] = useState<HostToPreviewMessage>();
  const [renderResult, setRenderResult] = useState<{ snapshotId: string; error?: string }>();
  const frame = useRef<HTMLIFrameElement>(null);
  const port = useRef<MessagePort | null>(null);
  const current = useRef<HostToPreviewMessage | undefined>(undefined);
  const activeRequest = useRef(false);
  const busy = result?.pageId !== requestedPageId || result.attempt !== attempt;
  const [setup, setSetup] = useState<PagePreviewSnapshot>();
  const [permission, setPermission] = useState<{
    snapshotId?: string;
    requests: PagePreviewSnapshot['requests'];
  }>();
  const issue =
    projectShellIssue(shell, pages) ??
    (settings.application && applicationIssue(settings.application, pages, shell));
  const restart = () => {
    closePreviewPort(port);
    current.current = undefined;
    setPage(undefined);
    setRenderResult(undefined);
    setResult(undefined);
    setSetup(undefined);
    setPermission(undefined);
    requestPage(initialPageId);
    setAttempt((value) => value + 1);
  };

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      const message = readPreviewFrameMessage(event, frame.current, {
        projectId,
        pageId: initialPageId,
      });
      if (message?.type !== 'origamix.preview.ready') return;
      const channel = acceptPreviewPort(event, port.current);
      if (!channel) return;
      port.current = channel;
      channel.onmessage = ({ data }: MessageEvent) => {
        if (port.current !== channel) return;
        if (
          data?.type === 'origamix.preview.failure' &&
          current.current &&
          data.snapshotId === current.current.snapshot.snapshotId
        ) {
          setRenderResult({
            snapshotId: current.current.snapshot.snapshotId,
            error:
              '应用初始化或路由检查失败，请检查登录页、首页、变量及初始化接口。预览的真实请求需使用独立的 HTTP(S) 基础地址。',
          });
          return;
        }
        if (data?.type === 'origamix.preview.outcome' && isPagePreviewReport(data.report)) {
          const report = data.report;
          const snapshot = current.current?.snapshot;
          if (
            snapshot &&
            snapshot.snapshotId === report.snapshotId &&
            snapshot.hash === report.pageHash &&
            snapshot.pageId === report.pageId
          ) {
            setRenderResult({
              snapshotId: report.snapshotId,
              error:
                report.outcome === 'success'
                  ? undefined
                  : report.diagnostics[0]?.safeMessage || '页面渲染失败',
            });
          }
          return;
        }
        if (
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
      closePreviewPort(port);
    };
  }, [attempt, initialPageId, pages, projectId]);

  useEffect(() => {
    if (issue) return;
    let discarded = false;
    activeRequest.current = true;
    void (async () => {
      try {
        await flushEditor(requestedPageId);
        if (discarded) return;
        const snapshot = await loadPagePreviewSnapshot(
          backend,
          projectId,
          requestedPageId,
          usePreferencesStore.getState().theme,
          workspace,
          true,
        );
        if (discarded) return;
        const needsSetup =
          snapshot.api ||
          settings.application?.onInit ||
          Object.values(snapshot.schema.flows).some((flow) =>
            Object.values(flow.nodes).some((node) => node.type === 'interfaceRequest'),
          );
        if (needsSetup && !permission) {
          closePreviewPort(port);
          current.current = undefined;
          setPage(undefined);
          setSetup(snapshot);
          return;
        }
        if (permission && permission.snapshotId !== snapshot.api?.snapshotId) {
          closePreviewPort(port);
          setPage(undefined);
          throw new Error('应用接口已变化，请重新选择请求模式');
        }
        snapshot.requests = permission?.requests;
        const previous = current.current?.snapshot;
        if (
          previous &&
          (previous.api?.revision !== snapshot.api?.revision ||
            previous.environmentId !== snapshot.environmentId)
        ) {
          throw new Error('接口配置或调试环境已变更，请重新打开应用预览。');
        }
        const next: HostToPreviewMessage = {
          type: 'origamix.preview.snapshot',
          projectId,
          pageId: requestedPageId,
          snapshot,
          layout: {
            title: settings.name,
            application: settings.application,
            shell: settings.application?.auth.enabled
              ? { ...shell, homePageId: authenticatedHomePage(pages, shell) }
              : layout.enabled
                ? shell
                : defaultProjectShell(),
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
            error: errorMessage(reason, '无法读取页面预览'),
          });
      } finally {
        if (!discarded) activeRequest.current = false;
      }
    })();
    return () => {
      discarded = true;
    };
  }, [
    attempt,
    workspace,
    issue,
    layout,
    pages,
    projectId,
    requestedPageId,
    settings.name,
    shell,
    settings.application,
    permission,
    backend,
    flushEditor,
  ]);

  const snapshotId = page?.snapshot.snapshotId;
  const awaitingRender = Boolean(snapshotId && renderResult?.snapshotId !== snapshotId);
  const renderError = renderResult?.snapshotId === snapshotId ? renderResult?.error : undefined;
  const previewError = issue || result?.error || renderError;

  useEffect(() => {
    if (!snapshotId || !awaitingRender || busy || previewError) return;
    const timer = window.setTimeout(
      () => {
        if (current.current?.snapshot.snapshotId === snapshotId)
          setRenderResult({ snapshotId, error: '预览未在规定时间内完成渲染，请重试' });
      },
      10_000 + (settings.application?.onInit ? settings.application.request.timeout : 0),
    );
    return () => window.clearTimeout(timer);
  }, [snapshotId, awaitingRender, busy, previewError, settings.application]);

  const previewUrl = new URL('preview.html', document.baseURI);
  previewUrl.search = new URLSearchParams({
    projectId,
    pageId: initialPageId,
    application: '1',
  }).toString();

  return (
    <section className='flex min-h-0 min-w-0 flex-1 flex-col bg-background'>
      <WorkbenchToolbar>
        <span className='min-w-0 truncate text-sm font-medium text-muted-foreground'>
          {settings.name} / 应用预览
        </span>
        <div className='flex shrink-0 items-center gap-1'>
          {permission && (
            <Button size='sm' variant='outline' aria-label='切换请求模式' onClick={restart}>
              {modeLabel(page?.snapshot)}
            </Button>
          )}
          <Button size='sm' variant='outline' onClick={() => restart()}>
            重置预览
          </Button>
          {requestedPageId !== initialPageId && (
            <ToolbarTooltip
              label='返回应用起始页'
              disabled={busy}
              trigger={
                <Button
                  size='icon-sm'
                  variant='ghost'
                  aria-label='返回应用起始页'
                  onClick={() => requestPage(initialPageId)}
                  disabled={busy}
                >
                  <House aria-hidden='true' />
                </Button>
              }
            />
          )}
          <ToolbarTooltip
            label='退出应用预览'
            trigger={
              <Button size='icon-sm' variant='ghost' aria-label='退出应用预览' onClick={onExit}>
                <EyeOff aria-hidden='true' />
              </Button>
            }
          />
        </div>
      </WorkbenchToolbar>
      <div className='relative min-h-0 flex-1 bg-background'>
        {setup && (
          <RequestSetup
            key={setup.snapshotId}
            scope='application'
            snapshot={setup}
            application={settings.application}
            cancel={onExit}
            start={(requests) => {
              setPermission({ snapshotId: setup.api?.snapshotId, requests });
              setSetup(undefined);
            }}
          />
        )}
        {page && (
          <iframe
            key={attempt}
            ref={frame}
            title='应用布局和页面预览'
            className='block size-full border-0'
            sandbox='allow-scripts'
            src={previewUrl.toString()}
          />
        )}
        {!setup && (previewError || busy || awaitingRender) && (
          <div className='absolute inset-0 grid place-content-center gap-3 bg-background/95 p-5 text-center'>
            {previewError ? (
              <>
                <p role='alert' className='text-sm text-destructive'>
                  {previewError}
                </p>
                {!issue && (
                  <Button size='sm' variant='outline' onClick={restart}>
                    重试预览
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
