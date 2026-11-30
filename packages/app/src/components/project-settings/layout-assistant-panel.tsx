import { useEffect, useRef, useState } from 'react';
import { Button, toast } from '@origamix/ui';
import { Plus } from 'lucide-react';
import { equalJson, type ProjectSettings } from '@origamix/shared';
import { ChatComposer } from '@/components/agent-chat/chat-composer';
import { usePreferencesStore } from '@/store/preferences';
import type { useProjectSettingsSession } from './use-project-settings-session';

const layoutNames = { side: '左侧菜单', top: '顶部菜单', mix: '混合布局' };
const routingNames = { browser: 'Browser', hash: 'Hash' };

const changeSummary = (before: ProjectSettings, after: ProjectSettings) => {
  const changes: string[] = [];
  const compare = (label: string, previous: string, next: string) => {
    if (previous !== next) changes.push(`${label}：${previous} → ${next}`);
  };
  const pageName = (id?: string, fallback = '未设置') =>
    id ? (after.pages.find((page) => page.pageId === id)?.name ?? id) : fallback;

  compare(
    '应用布局',
    before.layout.enabled ? '开启' : '关闭',
    after.layout.enabled ? '开启' : '关闭',
  );
  compare(
    '布局样式',
    layoutNames[before.layout.initialVariant],
    layoutNames[after.layout.initialVariant],
  );
  compare('标题', before.shell.title || '项目名称', after.shell.title || '项目名称');
  compare('Logo', before.shell.logo || '未设置', after.shell.logo || '未设置');
  compare(
    '首页',
    pageName(before.shell.homePageId, '模板默认'),
    pageName(after.shell.homePageId, '模板默认'),
  );
  compare('登录页', pageName(before.shell.loginPageId), pageName(after.shell.loginPageId));
  compare(
    '404 页面',
    pageName(before.shell.notFoundPageId, '模板默认'),
    pageName(after.shell.notFoundPageId, '模板默认'),
  );
  compare('路由模式', routingNames[before.routing.mode], routingNames[after.routing.mode]);
  compare('部署前缀', before.routing.basePath, after.routing.basePath);
  for (const { pageId, name } of after.pages) {
    const wasStandalone = before.shell.standalonePageIds.includes(pageId);
    const isStandalone = after.shell.standalonePageIds.includes(pageId);
    if (wasStandalone !== isStandalone)
      changes.push(`${name}：${isStandalone ? '独立显示' : '使用应用布局'}`);
  }
  const previousItems = before.shell.navigation ?? [];
  const items = after.shell.navigation ?? [];
  const previousById = new Map(previousItems.map((item) => [item.id, item]));
  const byId = new Map(items.map((item) => [item.id, item]));
  for (const previous of previousItems)
    if (!byId.has(previous.id))
      changes.push(`移除菜单「${previous.title || pageName(previous.pageId)}」`);
  const menuName = (item: (typeof items)[number]) => item.title || pageName(item.pageId);
  const groupName = (parentId?: string) => {
    const group = parentId && (byId.get(parentId) ?? previousById.get(parentId));
    return group ? menuName(group) : '顶级菜单';
  };
  for (const item of items) {
    const previous = previousById.get(item.id);
    const name = menuName(item);
    if (!previous) {
      changes.push(`在「${groupName(item.parentId)}」添加菜单「${name}」`);
      continue;
    }
    compare('菜单标题', menuName(previous), name);
    if (previous.parentId !== item.parentId)
      changes.push(
        `移动「${name}」：${groupName(previous.parentId)} → ${groupName(item.parentId)}`,
      );
    if (previous.hidden !== item.hidden)
      changes.push(`${item.hidden ? '隐藏' : '显示'}菜单「${name}」`);
    if (previous.pageId !== item.pageId)
      changes.push(`「${name}」关联页面：${pageName(previous.pageId)} → ${pageName(item.pageId)}`);
  }
  const remaining = (ids: string[], other: Map<string, unknown>) =>
    ids.filter((id) => other.has(id));
  if (
    !equalJson(
      remaining(
        previousItems.map(({ id }) => id),
        byId,
      ),
      remaining(
        items.map(({ id }) => id),
        previousById,
      ),
    )
  )
    changes.push('调整菜单顺序');
  return changes;
};

type Turn = { message: string; answer: string; changes: string[] };

export const LayoutAssistantPanel = ({
  session,
  onConfigureModel,
}: {
  session: ReturnType<typeof useProjectSettingsSession>;
  onConfigureModel?: () => void;
}) => {
  const hasModelApiKey = usePreferencesStore((state) => state.hasModelApiKey);
  const configurationRequired = hasModelApiKey === false;
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState('');
  const submitted = useRef<symbol | null>(null);
  const messages = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (messages.current) messages.current.scrollTop = messages.current.scrollHeight;
  }, [turns, pending]);

  const submit = async () => {
    const message = input.trim();
    if (
      !message ||
      message.length > 4000 ||
      submitted.current ||
      session.busy ||
      session.stale ||
      configurationRequired
    )
      return;
    const token = Symbol();
    submitted.current = token;
    setInput('');
    setPending(message);
    try {
      const response = await session.runAssistant(
        message,
        turns.slice(-4).flatMap((turn) => [
          { role: 'user' as const, text: turn.message },
          { role: 'assistant' as const, text: turn.answer },
        ]),
      );
      if (submitted.current !== token) return;
      if (!response) {
        setInput(message);
        return;
      }
      const { result, before, after } = response;
      const changes = before && after ? changeSummary(before, after) : [];
      setTurns((current) => [...current, { message, answer: result.text, changes }]);
    } catch (error) {
      if (submitted.current !== token) return;
      setInput(message);
      toast.add({
        title: error instanceof Error ? error.message : '布局助手请求失败，请重试',
        type: 'error',
      });
    } finally {
      if (submitted.current === token) {
        submitted.current = null;
        setPending('');
      }
    }
  };

  return (
    <section
      aria-label='布局 AI 助手'
      className='flex h-full min-h-0 min-w-0 flex-col rounded-xl border border-border bg-card p-3'
    >
      <header className='flex shrink-0 items-center justify-between gap-2 border-b border-border pb-2'>
        <h2 className='text-sm font-medium'>布局助手</h2>
        <div className='flex gap-1'>
          {session.canUndoAssistantChange && (
            <Button type='button' variant='ghost' size='sm' onClick={session.undoAssistantChange}>
              撤销本轮修改
            </Button>
          )}
          <Button
            type='button'
            variant='ghost'
            size='icon-sm'
            aria-label='新建对话'
            disabled={session.assistantRunning || (!turns.length && !input)}
            onClick={() => {
              setTurns([]);
              setInput('');
            }}
          >
            <Plus size={16} />
          </Button>
        </div>
      </header>
      <div
        ref={messages}
        role='log'
        aria-label='布局对话'
        className='min-h-0 flex-1 space-y-4 overflow-auto py-3'
      >
        {!turns.length && !pending && (
          <p className='text-sm text-muted-foreground'>
            可以询问布局规则，或描述你想调整的菜单、首页和路由。
          </p>
        )}
        {turns.map((turn, index) => (
          <div key={index} className='space-y-2'>
            <p className='ml-auto w-fit max-w-[90%] rounded-lg bg-muted px-3 py-2 text-sm whitespace-pre-wrap wrap-break-word'>
              {turn.message}
            </p>
            <p className='text-sm whitespace-pre-wrap wrap-break-word'>{turn.answer}</p>
            {turn.changes.length > 0 && (
              <div className='rounded-lg border border-border p-2.5'>
                <h3 className='text-xs font-medium'>本轮草稿修改</h3>
                <ul className='mt-2 max-h-40 space-y-1 overflow-auto text-xs text-muted-foreground wrap-break-word'>
                  {turn.changes.map((change, changeIndex) => (
                    <li key={changeIndex}>{change}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ))}
        {pending && (
          <>
            <p className='ml-auto w-fit max-w-[90%] rounded-lg bg-muted px-3 py-2 text-sm whitespace-pre-wrap wrap-break-word'>
              {pending}
            </p>
            <p role='status' className='text-sm text-muted-foreground'>
              正在生成…
            </p>
          </>
        )}
      </div>
      <ChatComposer
        value={input}
        onChange={setInput}
        onSubmit={() => void submit()}
        onCancel={() => {
          submitted.current = null;
          session.stopAssistant();
          setInput(pending);
          setPending('');
        }}
        running={session.assistantRunning}
        disabled={
          session.assistantRunning || session.busy || session.stale || configurationRequired
        }
        configurationRequired={configurationRequired}
        onConfigureModel={onConfigureModel}
        placeholder='例如：改成左侧菜单，把工作台设为首页'
        contextLabel='布局配置'
        footerContent={input.trim().length > 4000 && <span role='status'>消息最多 4000 字</span>}
      />
    </section>
  );
};
