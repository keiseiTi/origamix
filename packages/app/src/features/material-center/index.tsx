import { useEffect, useState } from 'react';
import { isMaterialPackage, materialKey, type MaterialPackage } from '@origamix/shared';
import { Button, Input } from '@origamix/ui';
import { Boxes, Download, Trash2 } from 'lucide-react';
import { useWorkbench } from '@/store/workbench';
import { useBackendServices } from '@/services/context';

const download = (item: MaterialPackage) => {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(item, null, 2)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = materialKey(item) + '.json';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};
const message = (e: unknown) => (e instanceof Error ? e.message : '操作失败');
const selectStyle = 'rounded-md border border-border bg-background px-3 py-2 text-sm';
export const MaterialCenter = () => {
  const { workspace, useWorkspaceStore } = useWorkbench();
  const projects = useWorkspaceStore((s) => s.projects).filter(
    (p) => p.runtime !== 'external' && !p.manifestMissing,
  );
  const { materialCenter: api } = useBackendServices();
  const [cursors, page] = useState<string[]>([]);
  const after = cursors.at(-1);
  const [detail, inspect] = useState<MaterialPackage>();
  const [catalog, setCatalog] = useState<Awaited<ReturnType<typeof api.list>>>({
    next: null,
    builtin: [],
    items: [],
  });
  const [project, setProject] = useState('');
  const [installed, setInstalled] = useState<MaterialPackage[]>([]);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('全部');
  const [error, report] = useState('');
  const [notice, tell] = useState('');
  const [busy, lock] = useState(false);
  const [revision, refresh] = useState(0);
  const [source, setSource] = useState('');
  const [format, setFormat] = useState('package');
  const [upload, toggle] = useState(false);
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(
      () =>
        void api
          .list({
            query,
            after,
            includeBuiltin: !after && (tab === '全部' || tab === 'Schema'),
            kind: tab === 'UMD' ? 'umd' : tab === 'Schema' ? 'schema' : undefined,
          })
          .then((result) => {
            if (active) setCatalog(result);
          })
          .catch((e) => {
            if (active) report(message(e));
          }),
      query ? 180 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      active = false;
    };
  }, [api, revision, after, query, tab]);
  useEffect(() => {
    let active = true;
    if (project)
      api
        .installed(project)
        .then((items) => {
          if (active) setInstalled(items);
        })
        .catch((e) => {
          if (active) report(message(e));
        });
    return () => {
      active = false;
    };
  }, [api, revision, project]);
  const run = async (task: () => Promise<void>, success: string, reload = true) => {
    report('');
    tell('');
    lock(true);
    try {
      await task();
      tell(success);
      if (reload) {
        inspect(undefined);
        refresh((n) => n + 1);
      }
    } catch (e) {
      report(message(e));
    } finally {
      lock(false);
    }
  };
  const visible = (
    tab === '项目已安装' ? installed : [...catalog.items, ...catalog.builtin]
  ).filter(
    (item) =>
      (tab !== '我的物料' || catalog.items.includes(item)) &&
      (tab !== 'Schema' || item.kind === 'schema') &&
      (tab !== 'UMD' || item.kind === 'umd') &&
      [item.title, item.description, item.name, item.version]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const canInstall =
    projects.some((p) => p.id === project) &&
    workspace.permissions?.project(project).edit !== false;
  return (
    <main className='mx-auto max-w-6xl space-y-5 p-5 text-foreground'>
      <header className='flex flex-wrap items-center justify-between gap-3'>
        <div>
          <h1 className='text-xl font-semibold'>
            {workspace.kind === 'local'
              ? '本地物料'
              : workspace.kind === 'cloud'
                ? '账号物料库'
                : '我的物料库'}
          </h1>
          <p className='mt-1 text-sm text-muted-foreground'>
            跨项目管理物料。安装后在编辑器的「组合模块」中使用。
          </p>
        </div>
        <Button onClick={() => toggle(!upload)}>{upload ? '收起' : '导入物料'}</Button>
      </header>
      {upload && (
        <form
          className='space-y-3 rounded-xl border border-border p-4'
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            void run(async () => {
              const item: unknown =
                form.get('format') === 'package'
                  ? JSON.parse(source)
                  : format === 'schema'
                    ? {
                        kind: 'schema',
                        origin: 'upload',
                        name: form.get('name'),
                        version: form.get('version'),
                        title: form.get('title'),
                        description: form.get('description'),
                        block: {
                          id: form.get('name'),
                          title: form.get('title'),
                          description: form.get('description'),
                          parameters: [],
                          schema: JSON.parse(source),
                        },
                      }
                    : {
                        kind: 'umd',
                        adapter: 'react',
                        origin: 'upload',
                        name: form.get('name'),
                        version: form.get('version'),
                        title: form.get('title'),
                        description: form.get('description'),
                        source,
                        css: form.get('css'),
                        settings: form.get('settings'),
                      };
              if (format === 'umd' && !/\bregister\b/.test(source))
                throw Error('缺少 React register 适配入口，不能使用独立 mount');
              if (!isMaterialPackage(item)) throw Error('请检查名称、版本、物料包和 JSON 参数');
              await api.publish(item);
              setSource('');
              toggle(false);
              setTab('我的物料');
            }, '物料已加入中心');
          }}
        >
          <select
            className={selectStyle}
            name='format'
            value={format}
            onChange={(e) => setFormat(e.target.value)}
            aria-label='文件类型'
          >
            <option value='package'>物料包 JSON</option>
            <option value='schema'>页面 Schema</option>
            <option value='umd'>UMD 脚本</option>
          </select>
          <input
            className='ml-3 text-sm'
            aria-label='选择文件'
            type='file'
            accept='.json,.js,.umd'
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file)
                void file
                  .text()
                  .then(setSource)
                  .catch((e) => report(message(e)));
            }}
          />
          <textarea
            className='block min-h-24 w-full rounded-md border border-border bg-background p-3 font-mono text-xs'
            aria-label='物料内容'
            placeholder='粘贴物料包、页面 Schema 或 UMD 源码'
            value={source}
            onChange={(e) => setSource(e.target.value)}
            required
          />
          <p className='text-xs text-muted-foreground'>
            {format === 'package'
              ? '编辑 JSON 后请使用新版本号发布，已安装的版本保持不变。'
              : format === 'schema'
                ? '填写名称、标题和版本。可在物料包中继续配置参数。'
                : 'UMD 须通过 module.exports 暴露 register({ React, ReactDOM, dayjs }) 并返回 React 组件，不支持 mount。'}
          </p>
          <div className='grid gap-2 sm:grid-cols-3'>
            {format !== 'package' && (
              <>
                <Input name='name' placeholder='名称，如 sales-card' />
                <Input name='title' placeholder='显示标题' />
                <Input name='version' defaultValue='1.0.0' aria-label='版本' />
                <Input name='description' placeholder='用途说明' />
              </>
            )}
            {format === 'umd' && (
              <>
                <Input name='css' placeholder='组件 CSS（可选）' />
                <Input name='settings' defaultValue='{}' aria-label='默认参数 JSON' />
              </>
            )}
            <Button disabled={busy} type='submit'>
              确认导入
            </Button>
          </div>
        </form>
      )}
      <div className='flex flex-wrap items-center gap-2'>
        {['全部', '我的物料', 'Schema', 'UMD', '项目已安装'].map((t) => (
          <Button
            key={t}
            variant={tab === t ? 'default' : 'ghost'}
            onClick={() => {
              setTab(t);
              page([]);
              inspect(undefined);
            }}
          >
            {t}
          </Button>
        ))}
        <div className='ml-auto w-44'>
          <Input
            placeholder='搜索物料'
            maxLength={120}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              page([]);
            }}
          />
        </div>
        <select
          className={selectStyle}
          aria-label='目标项目'
          value={project}
          onChange={(e) => {
            setProject(e.target.value);
            setInstalled([]);
            tell('');
            report('');
          }}
        >
          <option value=''>选择目标项目</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      {error && (
        <p role='alert' className='text-sm text-destructive'>
          {error}
        </p>
      )}
      {notice && (
        <p role='status' className='text-sm'>
          {notice}
        </p>
      )}
      <div className='grid gap-4 md:grid-cols-2 xl:grid-cols-3'>
        {visible.map((summary) => {
          const key = materialKey(summary);
          const builtin = catalog.builtin.find((m) => m === summary);
          const item =
            builtin ??
            installed.find((m) => m === summary) ??
            (detail && materialKey(detail) === key ? detail : undefined);
          const exists = installed.some((m) => materialKey(m) === key);
          return (
            <article
              key={key}
              className='flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4'
            >
              <div className='flex items-center gap-2'>
                <Boxes size={18} />
                <strong className='truncate'>{summary.title}</strong>
                <span className='ml-auto rounded bg-muted px-2 py-1 text-xs'>
                  {summary.kind === 'schema' ? 'Schema' : 'UMD'}
                </span>
              </div>
              <code className='truncate text-xs text-muted-foreground'>{key}</code>
              <p className='text-xs text-muted-foreground'>
                {builtin
                  ? '内置物料'
                  : tab === '项目已安装'
                    ? '项目副本'
                    : workspace.kind === 'local'
                      ? '本地库'
                      : workspace.kind === 'cloud'
                        ? '账号资产'
                        : '我的物料'}
                {summary.origin === 'agent'
                  ? ' · AI 生成'
                  : summary.origin === 'upload'
                    ? ' · 用户导入'
                    : summary.origin === 'project'
                      ? ' · 项目提取'
                      : ''}
              </p>
              <p className='flex-1 text-sm break-words'>{summary.description}</p>
              {!item ? (
                <Button
                  size='sm'
                  variant='outline'
                  disabled={busy}
                  onClick={() =>
                    void run(
                      async () => {
                        const selected = await api.get(key);
                        if (!selected) throw new Error('此版本已移除，请刷新目录');
                        inspect(selected);
                      },
                      '',
                      false,
                    )
                  }
                >
                  查看版本与操作
                </Button>
              ) : (
                <>
                  {!builtin && (
                    <details className='min-w-0 text-sm'>
                      <summary>
                        {item.kind === 'schema'
                          ? '查看 Schema'
                          : item.tsx
                            ? '审查项目 TSX 源码'
                            : '审查 UMD 源码'}
                      </summary>
                      <pre className='max-h-60 overflow-auto'>
                        {item.kind === 'schema'
                          ? JSON.stringify(item.block, null, 2)
                          : (item.tsx ?? item.source)}
                      </pre>
                    </details>
                  )}
                  <div className='flex items-center gap-2'>
                    {builtin ? (
                      <span className='text-xs text-muted-foreground'>内置 · 全部项目可用</span>
                    ) : (
                      <Button
                        size='sm'
                        disabled={busy || !canInstall || exists}
                        onClick={() => {
                          if (
                            item.kind === 'umd' &&
                            item.tsx &&
                            !window.confirm(
                              '已审查 ' + key + ' 的 TSX 源码？安装后独立项目将直接运行此代码。',
                            )
                          )
                            return;
                          void run(
                            () => api.install(project, item),
                            '安装完成，已有页面保持原版本',
                          );
                        }}
                      >
                        {exists ? '已安装' : '安装到项目'}
                      </Button>
                    )}
                    {!builtin && (
                      <Button
                        variant='ghost'
                        size='sm'
                        onClick={() => {
                          setFormat('package');
                          setSource(JSON.stringify(item, null, 2));
                          toggle(true);
                        }}
                      >
                        编辑新版
                      </Button>
                    )}
                    <Button
                      className='ml-auto'
                      size='icon-sm'
                      variant='ghost'
                      aria-label={'下载 ' + key}
                      onClick={() => download(item)}
                    >
                      <Download />
                    </Button>
                    {catalog.items.includes(summary) && (
                      <Button
                        size='icon-sm'
                        variant='ghost'
                        disabled={busy}
                        aria-label={'删除 ' + key}
                        onClick={() => {
                          if (window.confirm('从中心删除 ' + key + '？已安装的项目不受影响。'))
                            void run(async () => {
                              await api.remove(item);
                            }, '已从中心删除');
                        }}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                </>
              )}
            </article>
          );
        })}
      </div>
      {tab !== '项目已安装' && (after || catalog.next) && (
        <div className='flex items-center justify-center gap-3'>
          <Button
            variant='outline'
            disabled={!after || busy}
            onClick={() => page(cursors.slice(0, -1))}
          >
            上一页
          </Button>
          <span>第 {cursors.length + 1} 页</span>
          <Button
            variant='outline'
            disabled={!catalog.next || busy}
            onClick={() => catalog.next && page([...cursors, catalog.next])}
          >
            下一页
          </Button>
        </div>
      )}
      {!visible.length && (
        <p className='p-10 text-center text-muted-foreground'>
          {tab === '项目已安装' && !project ? '请先选择目标项目' : '没有匹配的物料'}
        </p>
      )}
    </main>
  );
};
