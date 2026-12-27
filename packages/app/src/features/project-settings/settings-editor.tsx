import { Eye } from 'lucide-react';
import { defaultApplicationConfig, type ProjectSettings } from '@origamix/shared';
import type { useProjectSettingsSession } from './use-project-session';
import { ApplicationFlowEditor, ProjectApiContext } from '@origamix/editor';
import { useProjectApi } from '../api-center/use-project-api';
import { ApplicationFields } from './application-fields';
import { usePreferencesStore } from '@/store/preferences';
import { LayoutEffect } from '@/preview/layout-effect';
import { LayoutOptions } from './layout-options';
import { type ProjectMenuItem } from '@origamix/shared';
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from '@origamix/ui';
import { SettingsChoice } from './settings-choice';
import { SettingsMenu } from './settings-menu';
import { RoutingFields } from './routing-fields';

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

type PreviewPage = Pick<ProjectSettings['pages'][number], 'pageId' | 'name'>;
interface SettingsEditorProps {
  draft: ProjectSettings;
  setDraft: ReturnType<typeof useProjectSettingsSession>['setDraft'];
  locked: boolean;
  section: string;
  setSection: (section: string) => void;
  editingInit: boolean;
  setEditingInit: (open: boolean) => void;
  selectedPage: PreviewPage | undefined;
  previewPages: PreviewPage[];
  setSelectedPage: (pageId: string) => void;
}
export const SettingsEditor = ({
  draft,
  setDraft,
  locked,
  section,
  setSection,
  editingInit,
  setEditingInit,
  selectedPage,
  previewPages,
  setSelectedPage,
}: SettingsEditorProps) => {
  const api = useProjectApi(draft.projectId);
  const theme = usePreferencesStore((state) => state.theme);
  const application = draft.application ?? defaultApplicationConfig();
  const pageOptions = draft.pages.map((page) => ({
    value: page.pageId,
    label: page.name,
  }));
  const pageItems = [{ value: '', label: '模板默认' }, ...pageOptions];
  const previewHasLayout = Boolean(
    draft.layout.enabled && !draft.shell.standalonePageIds.includes(selectedPage?.pageId ?? ''),
  );

  return (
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
                  <ProjectApiContext.Provider value={api}>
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
                  </ProjectApiContext.Provider>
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
                                  ? draft.shell.standalonePageIds.filter((id) => id !== page.pageId)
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
              <fieldset disabled={locked} className='grid min-w-0 gap-4 disabled:opacity-60'>
                <ApplicationFields
                  api={api}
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
  );
};
