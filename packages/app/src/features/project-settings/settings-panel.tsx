import { ApplicationFlowEditor } from '@origamix/editor';
import { ApplicationFields } from './application-fields';
import {
  authenticatedHomePage,
  type ApplicationProposal,
  defaultApplicationConfig,
} from '@origamix/shared';
import { ToolbarTooltip } from '../workspace/toolbar/toolbar-icon-button';
import { useErrorToast } from '@/hooks/use-error-toast';
import { ProjectAgentConversationActions } from '../project-agent/project-agent-conversation-actions';
import { useProjectAgent } from '../project-agent/use-project-agent';
import { ProjectAgentPanel } from '../project-agent/project-agent-panel';
import { useProjectSettingsSession } from './use-project-session';
import { useState } from 'react';
import { WorkbenchToolbar } from '../workspace/toolbar/workbench-toolbar';
import { usePreferencesStore } from '@/store/preferences';
import { LayoutEffect } from '@/preview/layout-effect';
import { LayoutOptions } from './layout-options';
import { ApplicationPreviewFrame } from './application-preview-frame';
import { type ProjectMenuItem } from '@origamix/shared';
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  Field,
  FieldLabel,
  Input,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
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
import { SettingsChoice } from './settings-choice';
import { SettingsMenu } from './settings-menu';
import { RoutingFields } from './routing-fields';

const examplePages = [
  { pageId: 'page_example_home', name: '工作台' },
  { pageId: 'page_example_users', name: '用户管理' },
];
const exampleMenu: ProjectMenuItem[] = [
  { id: 'example_home', title: '', pageId: 'page_example_home', hidden: false },
  { id: 'example_system', title: '系统管理', hidden: false },
  {
    id: 'example_users',
    parentId: 'example_system',
    title: '',
    pageId: 'page_example_users',
    hidden: false,
  },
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
  const theme = usePreferencesStore((state) => state.theme);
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
  const application = draft?.application ?? defaultApplicationConfig();
  const [previewPageId, setSelectedPage] = useState('');
  const [applicationPreviewPage, setApplicationPreviewPage] = useState<string>();
  const pageOptions = (draft?.pages ?? []).map((page) => ({
    value: page.pageId,
    label: page.name,
  }));
  const pageItems = [{ value: '', label: '模板默认' }, ...pageOptions];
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
  const previewHasLayout = Boolean(
    draft?.layout.enabled && !draft.shell.standalonePageIds.includes(selectedPage?.pageId ?? ''),
  );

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
            : 'flex min-h-0 min-w-0 flex-1 flex-col text-foreground bg-white'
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
            <div className='grid min-h-0 flex-1 gap-4 overflow-auto bg-muted/35 p-3 sm:p-4 @3xl:grid-cols-[minmax(0,1fr)_minmax(320px,380px)] @3xl:grid-rows-[minmax(0,1fr)] @3xl:overflow-hidden'>
              <section
                aria-label='布局预览'
                className='flex min-h-72 min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card @3xl:min-h-0'
              >
                <div className='flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3'>
                  <h3 className='text-sm font-medium'>布局预览</h3>
                  {!previewHasLayout && (
                    <span className='rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground'>
                      {draft.layout.enabled ? '当前页面独立显示' : '应用布局已关闭'}
                    </span>
                  )}
                </div>
                <div className='min-h-0 flex-1 overflow-auto'>
                  <LayoutEffect
                    mode={theme}
                    config={{ ...draft.shell, navigation: draft.shell.navigation ?? exampleMenu }}
                    title={draft.name}
                    enabled={previewHasLayout}
                    showFooter={false}
                    variant={draft.layout.initialVariant}
                    pages={previewPages}
                    currentPageId={selectedPage?.pageId}
                    onNavigate={setSelectedPage}
                  >
                    <div className='grid min-h-72 place-content-center gap-2 bg-muted/25 p-6 text-center'>
                      <p className='text-sm font-medium'>{selectedPage?.name ?? '暂无页面'}</p>
                    </div>
                  </LayoutEffect>
                </div>
              </section>
              <div className='min-h-0 min-w-0'>
                <Tabs
                  value={section}
                  onValueChange={setSection}
                  className='h-full min-h-0 min-w-0 gap-0 overflow-hidden rounded-lg border border-border bg-card'
                >
                  <div className='shrink-0 border-b border-border p-3'>
                    <Button
                      variant='outline'
                      className='mb-2 w-full'
                      disabled={locked}
                      onClick={() => setEditingInit(true)}
                    >
                      应用初始化{application.onInit ? '（已配置）' : ''}
                    </Button>
                    <Dialog open={editingInit} onOpenChange={setEditingInit}>
                      <DialogContent className='flex h-[90vh] w-[96vw] flex-col sm:max-w-none'>
                        <DialogHeader>
                          <DialogTitle>应用初始化</DialogTitle>
                          <p className='text-xs text-muted-foreground'>
                            首次进入或刷新应用时，在加载页面前执行。可通过接口请求与自定义 JS
                            恢复会话。完成后请保存项目配置。
                          </p>
                        </DialogHeader>
                        {editingInit && (
                          <ApplicationFlowEditor
                            initial={application.onInit}
                            variables={application.variables}
                            theme={theme}
                            onConfirm={(onInit) => {
                              const next = { ...application };
                              if (onInit) next.onInit = onInit;
                              else delete next.onInit;
                              setDraft({ ...draft, application: next });
                              setEditingInit(false);
                            }}
                            onCancel={() => setEditingInit(false)}
                          />
                        )}
                      </DialogContent>
                    </Dialog>
                    <TabsList aria-label='项目配置' className='grid h-16 w-full grid-cols-3 gap-1'>
                      <TabsTrigger value='appearance'>外观</TabsTrigger>
                      <TabsTrigger value='navigation'>导航菜单</TabsTrigger>
                      <TabsTrigger value='routing'>页面与路由</TabsTrigger>
                      <TabsTrigger value='variables'>全局变量</TabsTrigger>
                      <TabsTrigger value='request'>接口请求</TabsTrigger>
                      <TabsTrigger value='auth'>身份认证</TabsTrigger>
                    </TabsList>
                  </div>
                  <TabsContent value='appearance' className='min-h-0 overflow-y-auto p-4'>
                    <fieldset disabled={locked} className='grid min-w-0 gap-5 disabled:opacity-60'>
                      <LayoutOptions
                        value={draft.layout.initialVariant}
                        onChange={(initialVariant) =>
                          setDraft({ ...draft, layout: { ...draft.layout, initialVariant } })
                        }
                      />
                      <Field>
                        <FieldLabel htmlFor='shell-title'>标题</FieldLabel>
                        <Input
                          id='shell-title'
                          maxLength={80}
                          placeholder={draft.name}
                          value={draft.shell.title}
                          onChange={(event) =>
                            setDraft({
                              ...draft,
                              shell: { ...draft.shell, title: event.target.value },
                            })
                          }
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor='shell-logo'>Logo 地址</FieldLabel>
                        <Input
                          id='shell-logo'
                          placeholder='/logo.png 或 https://…'
                          value={draft.shell.logo}
                          onChange={(event) =>
                            setDraft({
                              ...draft,
                              shell: { ...draft.shell, logo: event.target.value },
                            })
                          }
                        />
                      </Field>
                    </fieldset>
                  </TabsContent>
                  <TabsContent value='navigation' className='min-h-0 overflow-y-auto p-4'>
                    <fieldset disabled={locked} className='min-w-0 disabled:opacity-60'>
                      <SettingsMenu
                        disabled={locked}
                        navigation={draft.shell.navigation}
                        pages={draft.pages}
                        onChange={(navigation) =>
                          setDraft(
                            (current) =>
                              current && {
                                ...current,
                                shell: { ...current.shell, navigation },
                              },
                          )
                        }
                      />
                    </fieldset>
                  </TabsContent>
                  <TabsContent value='routing' className='min-h-0 overflow-y-auto p-4'>
                    <fieldset disabled={locked} className='grid min-w-0 gap-4 disabled:opacity-60'>
                      <SettingsChoice
                        label='首页'
                        value={draft.shell.homePageId ?? ''}
                        items={pageItems}
                        onChange={(homePageId) =>
                          setDraft({
                            ...draft,
                            shell: { ...draft.shell, homePageId: homePageId || undefined },
                          })
                        }
                      />
                      <SettingsChoice
                        label='登录页'
                        value={draft.shell.loginPageId ?? ''}
                        items={[{ value: '', label: '未设置' }, ...pageOptions]}
                        onChange={(loginPageId) =>
                          setDraft({
                            ...draft,
                            shell: { ...draft.shell, loginPageId: loginPageId || undefined },
                          })
                        }
                      />
                      <SettingsChoice
                        label='404 页面'
                        value={draft.shell.notFoundPageId ?? ''}
                        items={pageItems}
                        onChange={(notFoundPageId) =>
                          setDraft({
                            ...draft,
                            shell: { ...draft.shell, notFoundPageId: notFoundPageId || undefined },
                          })
                        }
                      />
                      <p className='text-xs text-muted-foreground'>
                        未知地址保留原路径，显示指定页面；未选择时使用模板默认 404。
                      </p>
                      <section className='grid gap-2 border-y border-border py-4'>
                        <h3 className='text-sm font-medium'>页面使用应用布局</h3>
                        {draft.pages.length ? (
                          <div className='divide-y divide-border rounded-md border border-border'>
                            {draft.pages.map((page) => (
                              <Field
                                key={page.pageId}
                                orientation='horizontal'
                                className='items-center gap-2 px-3 py-2'
                              >
                                <FieldLabel
                                  htmlFor={`page-layout-${page.pageId}`}
                                  className='min-w-0 flex-1'
                                  title={page.name}
                                >
                                  <span className='truncate'>{page.name}</span>
                                </FieldLabel>
                                <Button
                                  size='icon-sm'
                                  variant='ghost'
                                  type='button'
                                  aria-label={`预览${page.name}`}
                                  aria-pressed={selectedPage?.pageId === page.pageId}
                                  className='shrink-0 aria-pressed:bg-accent aria-pressed:text-accent-foreground'
                                  title='查看效果'
                                  onClick={() => setSelectedPage(page.pageId)}
                                >
                                  <Eye size={15} aria-hidden='true' />
                                </Button>
                                <Switch
                                  id={`page-layout-${page.pageId}`}
                                  className='shrink-0'
                                  checked={!draft.shell.standalonePageIds.includes(page.pageId)}
                                  onCheckedChange={(enabled) =>
                                    setDraft({
                                      ...draft,
                                      shell: {
                                        ...draft.shell,
                                        standalonePageIds: enabled
                                          ? draft.shell.standalonePageIds.filter(
                                              (id) => id !== page.pageId,
                                            )
                                          : [...draft.shell.standalonePageIds, page.pageId],
                                      },
                                    })
                                  }
                                />
                              </Field>
                            ))}
                          </div>
                        ) : (
                          <p className='rounded-md border border-dashed border-border px-3 py-4 text-xs text-muted-foreground'>
                            创建页面后可单独关闭页面布局。
                          </p>
                        )}
                      </section>
                      <RoutingFields
                        value={draft.routing}
                        onChange={(routing) => setDraft({ ...draft, routing })}
                        disabled={locked}
                      />
                    </fieldset>
                  </TabsContent>
                  {(['variables', 'request', 'auth'] as const).map((tab) => (
                    <TabsContent key={tab} value={tab} className='min-h-0 overflow-y-auto p-4'>
                      <fieldset
                        disabled={locked}
                        className='grid min-w-0 gap-4 disabled:opacity-60'
                      >
                        <ApplicationFields
                          tab={tab}
                          pages={draft.pages}
                          config={application}
                          onChange={(application) => setDraft({ ...draft, application })}
                        />
                      </fieldset>
                    </TabsContent>
                  ))}
                </Tabs>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
};
