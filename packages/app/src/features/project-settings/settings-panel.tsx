import { SettingsEditor } from './settings-editor';
import { authenticatedHomePage, type ApplicationProposal } from '@origamix/shared';
import { ToolbarTooltip } from '../workspace/toolbar/toolbar-icon-button';
import { useErrorToast } from '@/hooks/use-error-toast';
import { ProjectAgentConversationActions } from '../project-agent/project-agent-conversation-actions';
import { useProjectAgent } from '../project-agent/use-project-agent';
import { ProjectAgentPanel } from '../project-agent/project-agent-panel';
import { useProjectSettingsSession } from './use-project-session';
import { useState } from 'react';
import { WorkbenchToolbar } from '../workspace/toolbar/workbench-toolbar';
import { ApplicationPreviewFrame } from './application-preview-frame';
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@origamix/ui';
import {
  Eye,
  LoaderCircle,
  MessageSquare,
  PanelTopClose,
  PanelTopOpen,
  PanelsTopLeft,
  RefreshCw,
  Save,
} from 'lucide-react';
const examplePages = [
  { pageId: 'page_example_home', name: '工作台' },
  { pageId: 'page_example_users', name: '用户管理' },
];
const proposalSections = (patch: ApplicationProposal['patch']) => {
  const ops = patch.layoutOperations ?? [];
  const sections = new Map<string, string>();
  if (ops.some((op) => op.kind.endsWith('MenuItem'))) sections.set('navigation', '导航菜单');
  if (ops.some((op) => op.kind === 'appearance')) sections.set('appearance', '外观');
  if (
    patch.loginPageId !== undefined ||
    patch.homePageId !== undefined ||
    patch.notFoundPageId !== undefined ||
    ops.some((op) => ['routing', 'pageSlot', 'pageLayout'].includes(op.kind))
  )
    sections.set('routing', '页面与路由');
  if (patch.variables || patch.removeVariables) sections.set('variables', '全局变量');
  if (patch.request) sections.set('request', '接口请求');
  if (patch.auth) sections.set('auth', '身份认证');
  return sections;
};
export const SettingsPanel = ({
  projectId,
  active,
  onConfigureModel,
  onSelectPage,
}: {
  projectId: string;
  active: boolean;
  onConfigureModel?: () => void;
  onSelectPage: (
    pageId: string,
    destination?: import('@/hooks/project-page-task').PageDestination,
  ) => void;
}) => {
  const session = useProjectSettingsSession(projectId);
  const projectAgent = useProjectAgent(projectId, active);
  const { draft, setDraft, error, busy, save } = session;
  const [mode, setMode] = useState<'chat' | 'layout'>('chat');
  const locked = busy;
  const [proposal, setProposal] = useState<ApplicationProposal>();
  const [proposalError, setProposalError] = useState('');

  const acceptProposal = async () => {
    if (!proposal || !draft || busy) return;
    try {
      if (!(await session.adoptProposal(proposal))) return;
      setSection(proposalSections(proposal.patch).keys().next().value ?? 'appearance');
      setEditingInit(Boolean(proposal.patch.onInit || proposal.patch.appendInit));
      setMode('layout');
      setProposal(undefined);
    } catch (reason) {
      setProposalError(reason instanceof Error ? reason.message : '配置建议无效');
    }
  };

  const [editingInit, setEditingInit] = useState(false);
  const [previewPageId, setSelectedPage] = useState('');
  const [applicationPreviewPage, setApplicationPreviewPage] = useState<string>();
  const previewPages = draft
    ? [...draft.pages, ...(draft.shell.navigation === undefined ? examplePages : [])]
    : [];
  const layoutPages = draft?.pages.filter(
    (page) => !draft.shell.standalonePageIds.includes(page.pageId),
  );

  const selectedPage =
    previewPages.find((page) => page.pageId === previewPageId) ??
    (draft?.layout.enabled
      ? (layoutPages?.find((page) => page.pageId === draft.shell.homePageId) ??
        layoutPages?.[0] ??
        previewPages.find((page) => page.pageId === draft.shell.homePageId) ??
        previewPages[0])
      : draft?.pages[0]);

  const [section, setSection] = useState('appearance');
  const initialPageId = !draft?.layout.enabled
    ? draft?.pages[0]?.pageId
    : (draft.pages.find((page) => page.pageId === selectedPage?.pageId)?.pageId ??
      draft?.shell.homePageId ??
      draft?.pages[0]?.pageId);

  const previewSettings = mode === 'chat' ? session.baseline : draft;
  const previewStartPage =
    mode === 'layout'
      ? initialPageId
      : previewSettings?.application?.auth.enabled
        ? (authenticatedHomePage(previewSettings.pages, previewSettings.shell) ??
          previewSettings.pages[0]?.pageId)
        : ((previewSettings?.layout.enabled ? previewSettings.shell.homePageId : undefined) ??
          previewSettings?.pages[0]?.pageId);
  const layoutToggleLabel = draft?.layout.enabled ? '关闭布局' : '启用布局';
  const showingPreview = Boolean(previewSettings && applicationPreviewPage);

  useErrorToast(mode === 'layout' && draft ? error : undefined);
  useErrorToast(!draft ? error : undefined);

  return (
    <>
      {previewSettings && applicationPreviewPage && (
        <ApplicationPreviewFrame
          key={projectId + ':' + previewSettings.manifestHash}
          settings={previewSettings}
          initialPageId={applicationPreviewPage}
          onExit={() => setApplicationPreviewPage(undefined)}
        />
      )}
      <div
        hidden={showingPreview}
        className={
          showingPreview
            ? 'hidden'
            : 'flex min-h-0 min-w-0 flex-1 flex-col text-foreground bg-white dark:bg-background'
        }
      >
        <WorkbenchToolbar>
          <div className='flex w-full min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1'>
            <div className='ml-auto flex shrink-0 flex-wrap items-center gap-1'>
              {active && mode === 'chat' && !showingPreview && (
                <ProjectAgentConversationActions projectAgent={projectAgent} />
              )}
              {mode === 'chat' && (
                <ToolbarTooltip
                  label='项目配置'
                  trigger={
                    <Button
                      size='icon-sm'
                      variant='ghost'
                      aria-label='项目配置'
                      onClick={() => setMode('layout')}
                    >
                      <PanelsTopLeft aria-hidden='true' />
                    </Button>
                  }
                />
              )}
              {mode === 'layout' && (
                <>
                  {draft && session.stale && (
                    <ToolbarTooltip
                      label='读取最新配置并核对草稿'
                      disabled={locked}
                      trigger={
                        <Button
                          size='icon-sm'
                          variant='ghost'
                          aria-label='读取最新配置并核对草稿'
                          disabled={locked}
                          onClick={() => void session.reviewLatest()}
                        >
                          <RefreshCw aria-hidden='true' />
                        </Button>
                      }
                    />
                  )}
                  {draft && (
                    <ToolbarTooltip
                      label={layoutToggleLabel}
                      disabled={locked}
                      trigger={
                        <Button
                          size='icon-sm'
                          variant='ghost'
                          aria-label={layoutToggleLabel}
                          disabled={locked}
                          onClick={() =>
                            setDraft(
                              (current) =>
                                current && {
                                  ...current,
                                  layout: { ...current.layout, enabled: !current.layout.enabled },
                                },
                            )
                          }
                        >
                          {draft.layout.enabled ? (
                            <PanelTopClose aria-hidden='true' />
                          ) : (
                            <PanelTopOpen aria-hidden='true' />
                          )}
                        </Button>
                      }
                    />
                  )}
                  <ToolbarTooltip
                    label={busy ? '正在保存项目配置…' : '保存项目配置'}
                    disabled={!session.dirty || locked || session.stale}
                    trigger={
                      <Button
                        size='icon-sm'
                        variant='ghost'
                        aria-label='保存项目配置'
                        aria-busy={busy}
                        disabled={!session.dirty || locked || session.stale}
                        onClick={() => void save()}
                      >
                        {busy ? (
                          <LoaderCircle className='motion-safe:animate-spin' aria-hidden='true' />
                        ) : (
                          <Save aria-hidden='true' />
                        )}
                      </Button>
                    }
                  />
                  <ToolbarTooltip
                    label='返回项目对话'
                    trigger={
                      <Button
                        size='icon-sm'
                        variant='ghost'
                        aria-label='返回项目对话'
                        onClick={() => setMode('chat')}
                      >
                        <MessageSquare aria-hidden='true' />
                      </Button>
                    }
                  />
                </>
              )}
              <ToolbarTooltip
                label={
                  locked
                    ? '正在保存，请稍后预览'
                    : !previewStartPage
                      ? '添加页面后可预览应用'
                      : '预览应用'
                }
                disabled={!previewStartPage || locked}
                trigger={
                  <Button
                    size='icon-sm'
                    variant='ghost'
                    aria-label='预览应用'
                    className='text-zinc-500 dark:text-zinc-400'
                    disabled={!previewStartPage || locked}
                    onClick={() => setApplicationPreviewPage(previewStartPage)}
                  >
                    <Eye aria-hidden='true' />
                  </Button>
                }
              />
            </div>
          </div>
        </WorkbenchToolbar>
        {session.latest && session.conflicts && draft && mode === 'layout' && (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open) session.dismissReview();
            }}
          >
            <DialogContent className='max-h-[85vh] overflow-auto sm:max-w-3xl'>
              <DialogHeader>
                <DialogTitle>核对项目配置冲突</DialogTitle>
              </DialogHeader>
              <p>
                以下设置在两边都已修改：{session.conflicts.join('、')}
                。其余修改会合并到草稿，核对后再保存。
              </p>
              <div className='grid min-w-0 gap-4 sm:grid-cols-2'>
                {[
                  { label: '我的草稿', value: draft },
                  { label: '项目最新配置', value: session.latest },
                ].map(({ label, value }) => (
                  <div key={label} className='min-w-0'>
                    <p className='mb-2 font-medium'>{label}</p>
                    <pre className='max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted p-3 text-xs'>
                      {JSON.stringify(
                        {
                          shell: value.shell,
                          layout: value.layout,
                          routing: value.routing,
                          application: value.application,
                        },
                        null,
                        2,
                      )}
                    </pre>
                  </div>
                ))}
              </div>
              <DialogFooter>
                <Button variant='outline' onClick={session.dismissReview}>
                  稍后核对
                </Button>
                <Button variant='outline' onClick={() => session.resolveReview(false)}>
                  冲突项使用最新配置
                </Button>
                <Button onClick={() => session.resolveReview(true)}>冲突项保留我的草稿</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
        {proposal?.projectId === projectId && (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open && !busy) setProposal(undefined);
            }}
          >
            <DialogContent>
              <DialogHeader>
                <DialogTitle>审阅应用配置建议</DialogTitle>
                <p className='text-sm text-muted-foreground'>
                  涉及
                  {[
                    ...proposalSections(proposal.patch).values(),
                    proposal.patch.appendInit
                      ? '追加应用初始化'
                      : proposal.patch.onInit === null
                        ? '清除应用初始化'
                        : proposal.patch.onInit
                          ? '设置应用初始化（覆盖原流程）'
                          : undefined,
                  ]
                    .filter(Boolean)
                    .join('、')}
                  。采用后只更新配置草稿，保存后才写入项目。
                </p>
              </DialogHeader>
              <pre className='max-h-[50vh] overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-3 text-xs'>
                {JSON.stringify(proposal.patch, null, 2)}
              </pre>
              {proposalError && (
                <p role='alert' className='text-sm text-destructive'>
                  {proposalError}
                </p>
              )}
              <DialogFooter>
                <Button variant='outline' disabled={busy} onClick={() => setProposal(undefined)}>
                  取消
                </Button>
                <Button disabled={busy || !draft} onClick={acceptProposal}>
                  采用并检查草稿
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
        <div hidden={mode !== 'chat'} className='min-h-0 flex-1 overflow-hidden'>
          <ProjectAgentPanel
            projectAgent={projectAgent}
            projectId={projectId}
            visible={active && mode === 'chat' && !showingPreview}
            onConfigureModel={onConfigureModel}
            onProposal={(value) => {
              setProposalError('');
              setProposal(value);
            }}
            onOpenLayout={() => setMode('layout')}
            onSelectPage={onSelectPage}
          />
        </div>
        <div className={mode === 'layout' ? '@container flex min-h-0 flex-1 flex-col' : 'hidden'}>
          {!draft ? (
            <div className='grid justify-items-start gap-3 p-8'>
              {error ? (
                <>
                  <Button variant='outline' onClick={session.reload}>
                    重试读取
                  </Button>
                </>
              ) : (
                <p role='status'>正在读取项目设置…</p>
              )}
            </div>
          ) : (
            <SettingsEditor
              draft={draft}
              setDraft={setDraft}
              locked={locked}
              section={section}
              setSection={setSection}
              editingInit={editingInit}
              setEditingInit={setEditingInit}
              selectedPage={selectedPage}
              previewPages={previewPages}
              setSelectedPage={setSelectedPage}
            />
          )}
        </div>
      </div>
    </>
  );
};
