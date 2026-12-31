import { modeLabel } from '@/preview/request-session';
import { RequestSetup } from './request-setup';
import { useWorkbench } from '@/store/workbench';
import { ToolbarIconButton, ToolbarTooltip } from '../workspace/toolbar/toolbar-icon-button';
import { useErrorToast } from '@/hooks/use-error-toast';
import { usePreviewRepair, type PreviewRepairAgent } from './use-preview-repair';
import { PreviewDiagnostics } from './preview-diagnostics';
import { Button } from '@origamix/ui';
import { EyeOff, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { usePreviewChannel, type PreviewChannelOptions } from './use-preview-channel';

interface PagePreviewFrameProps extends PreviewChannelOptions {
  pageName: string;
  readOnly?: boolean;
  repairAgent?: PreviewRepairAgent;
}
export const PagePreviewFrame = ({
  active,
  projectId,
  pageId,
  pageName,
  externalWorkingChange,
  theme,
  repairAgent,
  readOnly,
}: PagePreviewFrameProps): React.JSX.Element | null => {
  const { useWorkbenchStore } = useWorkbench();
  const changePageMode = useWorkbenchStore((state) => state.changePageMode);
  const mode = useWorkbenchStore(
    (state) => state.openPages.find((tab) => tab.id === pageId)?.mode ?? 'chat',
  );
  const previousMode = useRef<'chat' | 'edit'>('chat');

  useEffect(() => {
    if (mode !== 'preview') previousMode.current = mode;
  }, [mode]);

  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const {
    frameKey,
    setup,
    start,
    attachFrame,
    previewUrl,
    refresh,
    refreshing,
    error,
    displayedSnapshot,
    observation,
    renderDiagnostics,
    locate,
  } = usePreviewChannel({ active, projectId, pageId, externalWorkingChange, theme });
  const {
    repair,
    repairRun,
    repairedVersion,
    onRepairedSnapshot,
    replay,
    verified,
    verifiedReplay,
    repairError,
    repairSubmitting,
    submitRepair,
    setVerifiedReplay,
  } = usePreviewRepair(repairAgent, displayedSnapshot, observation.records);

  useErrorToast(frameKey !== null && showDiagnostics && repair ? repairError : undefined);
  useErrorToast(
    frameKey !== null && error
      ? `${error}。${displayedSnapshot ? '保留上次应用快照。' : '请重试。'}`
      : undefined,
  );

  if (frameKey === null) return null;
  if (setup)
    return (
      <div className='relative size-full'>
        {active && (
          <RequestSetup
            key={setup.snapshotId}
            snapshot={setup}
            application={setup.application}
            start={start}
            cancel={() => void changePageMode(pageId, previousMode.current)}
          />
        )}
      </div>
    );

  return (
    <div className='relative size-full bg-white dark:bg-zinc-950'>
      <iframe
        key={frameKey}
        ref={attachFrame}
        title={`${pageName} 预览`}
        className='size-full border-0 bg-white dark:bg-zinc-950'
        sandbox='allow-scripts'
        src={previewUrl}
      />
      {readOnly ? (
        <Button
          className='absolute top-3 right-3'
          disabled={refreshing}
          onClick={() => void refresh()}
        >
          {displayedSnapshot?.requests ? modeLabel(displayedSnapshot) : '刷新只读预览'}
        </Button>
      ) : (
        <>
          <div className='absolute top-3 right-3 z-50 flex items-center gap-2'>
            {displayedSnapshot?.requests && (
              <Button
                size='sm'
                variant='secondary'
                aria-label='切换请求模式'
                onClick={() => void refresh()}
              >
                {modeLabel(displayedSnapshot)}
              </Button>
            )}
            <ToolbarTooltip
              label={showDiagnostics ? '隐藏运行诊断' : '打开运行诊断'}
              trigger={
                <Button
                  size='sm'
                  variant='secondary'
                  aria-pressed={showDiagnostics}
                  onClick={() => setShowDiagnostics((open) => !open)}
                >
                  运行诊断
                </Button>
              }
            />
            <ToolbarIconButton
              variant='secondary'
              className='shadow-md'
              label='刷新页面预览'
              disabled={refreshing}
              onClick={() => void refresh()}
            >
              <RefreshCw size={17} className={refreshing ? 'animate-spin' : undefined} />
            </ToolbarIconButton>
            <ToolbarIconButton
              variant='secondary'
              className='shadow-md'
              label='退出预览'
              onClick={() => void changePageMode(pageId, previousMode.current)}
            >
              <EyeOff size={17} />
            </ToolbarIconButton>
          </div>
          {showDiagnostics && (
            <PreviewDiagnostics
              key={displayedSnapshot?.snapshotId ?? frameKey}
              records={observation.records}
              dropped={observation.dropped}
              snapshot={displayedSnapshot}
              diagnostics={renderDiagnostics}
              onRepair={
                repairAgent
                  ? (evidence, version) => void submitRepair(evidence, version)
                  : undefined
              }
              repairDisabled={repairSubmitting || refreshing || repairAgent?.activity !== 'idle'}
              repairStatus={
                repair && (
                  <div className='my-3 space-y-2 rounded-md border border-border p-3'>
                    <p role='status'>
                      {verified
                        ? '已验证'
                        : repairedVersion
                          ? '草稿已更新 · 待复验'
                          : repairSubmitting
                            ? '正在提交修复请求…'
                            : repairRun?.status === 'completed'
                              ? '分析完成 · 请查看 Agent 结论'
                              : repairRun &&
                                  ['failed', 'cancelled', 'interrupted'].includes(repairRun.status)
                                ? '修复未完成'
                                : '请在 Agent 对话查看修复进度'}
                    </p>
                    <p className='break-all text-muted-foreground'>
                      流程 {repair.flowId} · 节点 {repair.nodeId}
                      {verified ? ` · 复验 #${verifiedReplay?.executionId}` : ''}
                    </p>
                    <div className='flex flex-wrap gap-2'>
                      <Button
                        size='sm'
                        variant='secondary'
                        onClick={() => void changePageMode(pageId, 'chat')}
                      >
                        查看 Agent 对话
                      </Button>
                      {repairedVersion && !onRepairedSnapshot && !verified && (
                        <Button
                          size='sm'
                          variant='secondary'
                          disabled={refreshing}
                          onClick={() => void refresh()}
                        >
                          加载修复后的预览
                        </Button>
                      )}
                    </div>
                    {repairedVersion &&
                      displayedSnapshot &&
                      displayedSnapshot.workingVersion > repairedVersion && (
                        <p className='text-muted-foreground'>
                          草稿已有后续修改。请在当前草稿重新采集故障记录。
                        </p>
                      )}
                    {onRepairedSnapshot && !verified && (
                      <p className='text-muted-foreground'>
                        请用相同输入重现交互并检查预期结果。有副作用的操作请使用测试环境或模拟请求。
                      </p>
                    )}
                    {replay !== undefined && !verified && displayedSnapshot && (
                      <Button
                        size='sm'
                        variant='secondary'
                        onClick={() =>
                          setVerifiedReplay({
                            evidence: repair,
                            snapshotId: displayedSnapshot.snapshotId,
                            executionId: replay,
                          })
                        }
                      >
                        确认本次结果符合预期
                      </Button>
                    )}
                  </div>
                )
              }
              locate={(elementId) => {
                if (locate(elementId)) setShowDiagnostics(false);
              }}
            />
          )}
          {displayedSnapshot &&
            !error &&
            !renderDiagnostics.length &&
            !displayedSnapshot.schema.layout.structure[displayedSnapshot.schema.layout.root]
              ?.length && (
              <p
                role='status'
                className='pointer-events-none absolute inset-0 grid place-items-center text-sm text-muted-foreground'
              >
                当前页面暂无内容
              </p>
            )}
          {renderDiagnostics.length > 0 && !showDiagnostics && (
            <Button
              size='sm'
              className='absolute bottom-4 left-4 z-40 max-w-[90%] whitespace-normal'
              variant='secondary'
              onClick={() => setShowDiagnostics(true)}
            >
              {renderDiagnostics[0]?.safeMessage} · 查看运行诊断
            </Button>
          )}
          {error && (
            <div className='absolute top-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-lg bg-popover p-2 shadow-sm'>
              <span role='alert' className='text-sm'>
                {error}
              </span>
              <Button
                size='icon-sm'
                variant='secondary'
                aria-label='重试预览'
                disabled={refreshing}
                onClick={() => void refresh()}
              >
                <RefreshCw size={15} />
              </Button>
            </div>
          )}
        </>
      )}{' '}
    </div>
  );
};
