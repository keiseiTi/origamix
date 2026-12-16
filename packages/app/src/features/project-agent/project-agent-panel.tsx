import { ProjectRunHistory } from './project-run-history';
import { useLayoutEffect, useRef } from 'react';
import { Button } from '@origamix/ui';
import { toast } from '@/lib/workbench-toast';
import { ChatComposer } from '@/components/chat/chat-composer';
import { ChatWelcome } from '@/components/chat/chat-welcome';
import { MessageMarkdown } from '@/components/chat/message-markdown';
import { useWorkspaceStore } from '@/store/workspace';
import { ProjectAgentRunSteps } from './project-agent-run-steps';
import type { useProjectAgent } from './use-project-agent';

export const ProjectAgentPanel = ({
  projectId,
  visible,
  projectAgent,
  onConfigureModel,
  onOpenLayout,
  onProposal,
  onSelectPage,
}: {
  projectId: string;
  visible: boolean;
  projectAgent: ReturnType<typeof useProjectAgent>;
  onConfigureModel?: () => void;
  onOpenLayout: () => void;
  onProposal: (proposal: import('@origamix/shared').ApplicationProposal) => void;
  onSelectPage: (pageId: string) => void;
}) => {
  const project = useWorkspaceStore((state) => state.projects.find(({ id }) => id === projectId));
  const {
    runs,
    activeRun,
    input,
    setInput,
    configurationRequired,
    submit,
    loading,
    sending,
    failure,
  } = projectAgent;
  const messages = useRef<HTMLDivElement>(null);
  const scrollAnchor = useRef<{ id: string; height: number; top: number } | null>(null);
  const last = runs.at(-1);
  useLayoutEffect(() => {
    const element = messages.current;
    if (!element) return;
    const anchor = scrollAnchor.current;
    if (anchor) {
      if (loading) return;
      scrollAnchor.current = null;
      if (anchor.id === last?.runId) {
        element.scrollTop = anchor.top + element.scrollHeight - anchor.height;
        return;
      }
    }
    element.scrollTop = element.scrollHeight;
  }, [last?.runId, last?.updatedAt, sending, loading]);
  const openPage = async (pageId: string) => {
    try {
      const hasPage = () =>
        useWorkspaceStore
          .getState()
          .projects.find((project) => project.id === projectId)
          ?.pages.some((page) => page.id === pageId);
      if (!hasPage()) {
        if (!(await projectAgent.refreshPages())) return;
        if (!hasPage()) {
          toast.add({ type: 'error', title: '页面已不存在，请刷新项目后重试' });
          return;
        }
      }
      onSelectPage(pageId);
    } catch {
      toast.add({ type: 'error', title: '无法读取项目页面，请重试' });
    }
  };

  return (
    <section aria-label='项目助手' className='flex h-full min-h-0 min-w-0 flex-col'>
      <div className='flex justify-end px-3'>
        <ProjectRunHistory
          key={projectId}
          projectId={projectId}
          onOpenPage={(id) => void openPage(id)}
        />
      </div>
      <div ref={messages} className='agent-chat-scrollbar min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto min-h-full w-[min(780px,calc(100%-40px))] space-y-4 py-8 pb-7 sm:w-[min(780px,calc(100%-64px))]'>
          <ChatWelcome
            title={project ? `聊聊“${project.name}”` : '聊聊当前项目'}
            description='可以询问项目的页面、导航和路由，或梳理一项需求涉及哪些改动。'
          />
          <div role='log' aria-label='项目对话' className='space-y-4'>
            {loading && <p role='status'>正在加载项目对话…</p>}
            {failure && (
              <div role='alert' className='space-y-2 text-destructive'>
                <p>{failure}</p>
                {activeRun ? (
                  <Button size='sm' variant='outline' onClick={projectAgent.retryStatus}>
                    重新查询
                  </Button>
                ) : projectAgent.retrySubmit ? (
                  <Button
                    size='sm'
                    variant='outline'
                    disabled={sending}
                    onClick={() => void projectAgent.retrySubmit?.()}
                  >
                    重试原请求
                  </Button>
                ) : (
                  !runs.length &&
                  !input && (
                    <Button size='sm' variant='outline' onClick={projectAgent.retryLoad}>
                      重新加载
                    </Button>
                  )
                )}
              </div>
            )}
            {projectAgent.loadEarlier && (
              <div className='flex justify-center'>
                <Button
                  variant='ghost'
                  size='sm'
                  disabled={loading || sending}
                  onClick={() => {
                    const element = messages.current;
                    if (element && last)
                      scrollAnchor.current = {
                        id: last.runId,
                        height: element.scrollHeight,
                        top: element.scrollTop,
                      };
                    void projectAgent.loadEarlier?.();
                  }}
                >
                  加载更早的消息
                </Button>
              </div>
            )}
            {runs.map((turn) => (
              <div key={turn.runId} className='space-y-2'>
                <p className='ml-auto w-fit max-w-[82%] rounded-2xl bg-zinc-100 px-4 py-2.5 whitespace-pre-wrap wrap-break-word text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100'>
                  {turn.message}
                </p>
                {turn.result && (
                  <div className='max-w-[88%] min-w-0 wrap-break-word text-zinc-700 dark:text-zinc-200'>
                    <MessageMarkdown content={turn.result.text} />
                  </div>
                )}
                {turn.status !== 'completed' && (
                  <p role='status' className='text-sm text-muted-foreground'>
                    {turn.error ??
                      {
                        running: '正在执行…',
                        failed: '任务未完成',
                        interrupted: '执行已中断',
                        cancelled: '已停止',
                        awaiting_confirmation: '等待确认删除',
                        awaiting_clarification: '等待你的补充',
                      }[turn.status]}
                  </p>
                )}
                <ProjectAgentRunSteps
                  run={turn}
                  visible={visible}
                  pages={project?.pages ?? []}
                  disabled={projectAgent.conversationActionsDisabled}
                  onDecide={(operationId, decision) =>
                    void projectAgent.decide(turn.runId, operationId, decision)
                  }
                  onResume={(selection) => void projectAgent.resume(turn.runId, selection)}
                  onOpenPage={(pageId) => void openPage(pageId)}
                />
                <div className='flex flex-wrap gap-2'>
                  {turn.status === 'completed' && turn.result?.proposal && (
                    <Button
                      size='sm'
                      variant='outline'
                      onClick={() => onProposal(turn.result!.proposal!)}
                    >
                      审阅应用配置
                    </Button>
                  )}
                  {turn.result?.actions?.map((action, actionIndex) => {
                    if (action.kind === 'layout')
                      return (
                        <Button
                          key={actionIndex}
                          size='sm'
                          variant='outline'
                          onClick={onOpenLayout}
                        >
                          打开布局配置
                        </Button>
                      );
                    const page = project?.pages.find(({ id }) => id === action.pageId);
                    return (
                      page && (
                        <Button
                          key={actionIndex}
                          size='sm'
                          variant='outline'
                          onClick={() => onSelectPage(page.id)}
                        >
                          打开{page.name}
                        </Button>
                      )
                    );
                  })}
                </div>
              </div>
            ))}
            {sending && (
              <p role='status' className='text-sm text-muted-foreground'>
                正在提交…
              </p>
            )}
          </div>
        </div>
      </div>
      <div className='mx-auto w-[min(780px,calc(100%-40px))] shrink-0 sm:w-[min(780px,calc(100%-64px))]'>
        <ChatComposer
          value={input}
          onChange={setInput}
          onSubmit={() => void submit()}
          onCancel={() => void projectAgent.cancel()}
          running={Boolean(activeRun)}
          disabled={Boolean(activeRun) || sending || loading || configurationRequired}
          configurationRequired={configurationRequired}
          onConfigureModel={onConfigureModel}
          placeholder='例如：这个项目有哪些页面？首页在哪里设置？'
          contextLabel='项目'
          footerContent={input.trim().length > 4000 && <span role='status'>消息最多 4000 字</span>}
        />
      </div>
    </section>
  );
};
