import { useState } from 'react';
import { Button, Input, Textarea } from '@origamix/ui';
import { checkApiContent, inspectApiDocument } from '@origamix/api-core';
import { errorMessage } from '@/lib/error-message';
import { ApplicationLinks } from './application-links';
import { DraftFields } from './draft-fields';
import { OperationRunner } from './operation-runner';
import { applyTab, openTab, pretty, schemaFromSample, type Context, type Tab } from './workspace';

const readDraft = (context: Context, tab: Tab) => {
  try {
    const change = applyTab(context, tab);
    const document = JSON.parse(change.text);
    const op = [...inspectApiDocument(document).operations.values()].find(
      (op) => op.path === tab.path && op.method === tab.method,
    );
    if (!op) throw new Error('请检查请求方法和路径');
    return { document, op };
  } catch (error) {
    return { error: errorMessage(error, '请检查草稿') };
  }
};
const OperationPreview = ({ context, tab, run }: { context: Context; tab: Tab; run: boolean }) => {
  const result = readDraft(context, tab);
  if (!result.op)
    return (
      <p role='alert' className='text-destructive'>
        {result.error}
      </p>
    );
  const { op, document } = result;
  if (run)
    return <OperationRunner service={context.service} pointer={op.pointer} document={document} />;
  const { summary, description, parameters, requestBody, responses, security } = op.definition;
  return (
    <div className='space-y-3 text-sm'>
      <h4 className='break-all font-semibold'>{String(summary ?? op.method + ' ' + op.path)}</h4>
      <p className='whitespace-pre-wrap break-words'>{String(description ?? '')}</p>
      {Object.entries({
        路径参数: op.pathItem.parameters,
        操作参数: parameters,
        请求体: requestBody,
        响应: responses,
        安全方案: security ?? document.security,
      }).map(
        ([label, value]) =>
          value !== undefined && (
            <div key={label}>
              <strong>{label}</strong>
              <pre className='mt-1 max-h-56 overflow-auto rounded bg-muted p-3 text-xs'>
                {pretty(value)}
              </pre>
            </div>
          ),
      )}
    </div>
  );
};

export const DraftEditor = ({ context, tab }: { context: Context; tab: Tab }) => {
  const { service, project, view, patch, preview, archived } = context;
  const [mode, setMode] = useState(
    tab.kind === 'operation' && !tab.key.startsWith('new:') && !tab.dirty ? '文档' : '编辑',
  );
  const [error, setError] = useState('');
  const [closing, setClosing] = useState(false);
  const [sample, setSample] = useState('');
  const current = openTab(context, tab.kind, tab.key);
  const stale = project.revision !== tab.revision;
  const update = (value: Partial<Tab>) => {
    setError('');
    patch({
      tabs: view.tabs.map((t) => (t.key === tab.key ? { ...t, ...value, dirty: true } : t)),
    });
  };
  const close = () => {
    const tabs = view.tabs.filter((t) => t.key !== tab.key);
    patch({ tabs, active: tabs.at(-1)?.key ?? '' });
  };
  const save = () => {
    try {
      preview(applyTab(context, tab), tab.key);
    } catch (e) {
      setError(errorMessage(e, '请检查输入'));
    }
  };
  const names = service.models.filter((m) =>
    service.operations.find((o) => o.operationKey === tab.key)?.modelIds.includes(m.modelId),
  );
  const references = service.operations.filter((o) => o.modelIds.includes(tab.key));
  return (
    <section className='min-w-0 space-y-3 text-sm'>
      <div className='flex flex-wrap items-center gap-1 border-b pb-2'>
        {(tab.kind === 'operation' ? ['文档', '编辑', '运行', '引用'] : ['编辑', '引用']).map(
          (item) => (
            <Button
              key={item}
              size='sm'
              variant={item === mode ? 'secondary' : 'ghost'}
              disabled={item === '运行' && !context.access.use}
              onClick={() => setMode(item)}
            >
              {item}
            </Button>
          ),
        )}
        <Button
          className='ml-auto'
          size='sm'
          variant='ghost'
          onClick={() => (tab.dirty ? setClosing(true) : close())}
        >
          关闭标签
        </Button>
      </div>
      {closing && (
        <div className='flex flex-wrap items-center gap-2'>
          放弃未保存的编辑？
          <Button variant='outline' onClick={() => setClosing(false)}>
            继续编辑
          </Button>
          <Button onClick={close}>放弃并关闭</Button>
        </div>
      )}
      {stale && (
        <div className='space-y-2 rounded-md border p-3'>
          <p>
            草稿基于 r{tab.revision}，当前为 r{project.revision}。请核对已有变更。
          </p>
          <details>
            <summary>查看当前版本</summary>
            <pre className='max-h-56 overflow-auto text-xs'>
              {current.method} {current.path}
              {'\n'}
              {current.text}
            </pre>
          </details>
          <Button variant='outline' onClick={() => update({ revision: project.revision })}>
            已比较，保留草稿
          </Button>
          <Button
            variant='ghost'
            onClick={() => patch({ tabs: view.tabs.map((t) => (t.key === tab.key ? current : t)) })}
          >
            载入当前版本
          </Button>
        </div>
      )}
      {mode === '引用' ? (
        <div className='space-y-2 break-all'>
          <ApplicationLinks context={context} tab={tab} />
          {tab.kind === 'operation' && (
            <p>依赖模型 {names.map((m) => m.pointer).join('、') || '无'}</p>
          )}
          {tab.kind === 'model' && (
            <p>直接或间接引用此模型的接口 {references.map((o) => o.pointer).join('、') || '无'}</p>
          )}
          <p>
            已保存服务 · {service.operations.length} 个接口 · {service.models.length}{' '}
            个模型。应用关联情况见接口列表。
          </p>
        </div>
      ) : mode !== '编辑' ? (
        <OperationPreview context={context} tab={tab} run={mode === '运行'} />
      ) : (
        <fieldset disabled={archived || !context.access.edit} className='min-w-0 space-y-3'>
          {tab.kind === 'operation' && (
            <div className='flex flex-wrap gap-2'>
              <Input
                className='w-24'
                aria-label='方法'
                value={tab.method}
                onChange={(e) => update({ method: e.target.value })}
              />
              <Input
                className='min-w-36 flex-1'
                aria-label='接口路径'
                value={tab.path}
                onChange={(e) => update({ path: e.target.value })}
              />
              {!tab.key.startsWith('new:') && (
                <select
                  className='max-w-full rounded border bg-background px-2'
                  aria-label='所在目录'
                  value={tab.folder}
                  onChange={(e) => update({ folder: e.target.value })}
                >
                  <option value=''>根目录</option>
                  {service.folders.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              )}
            </div>
          )}
          {tab.kind === 'model' && (
            <>
              <Input
                aria-label='模型名称'
                placeholder='模型名称'
                disabled={!tab.key.startsWith('new:')}
                value={tab.path}
                onChange={(e) => update({ path: e.target.value })}
              />
              <details>
                <summary className='cursor-pointer'>从脱敏 JSON 样例推导</summary>
                <Textarea
                  aria-label='模型样例'
                  value={sample}
                  onChange={(e) => setSample(e.target.value)}
                />
                <Button
                  variant='outline'
                  onClick={() => {
                    try {
                      const value = JSON.parse(sample);
                      checkApiContent(value);
                      update({ text: pretty(schemaFromSample(value)) });
                    } catch (e) {
                      setError(errorMessage(e, '样例无效'));
                    }
                  }}
                >
                  生成结构草稿
                </Button>
                <p>数组按首项推导。请核对必填、可空和枚举。</p>
              </details>
            </>
          )}
          <DraftFields tab={tab} update={update} />
          {tab.kind === 'settings' && (
            <p>
              修改服务名称、环境和完整规范。环境示例{' '}
              <code>{'{"name":"测试","baseUrl":"https://example.test"}'}</code>
              。目录按数组顺序排列，子目录以 / 分隔。
            </p>
          )}
          {tab.kind === 'operation' && (
            <p>
              编辑操作 JSON。可配置 summary、tags、parameters、requestBody、responses 和 security。
            </p>
          )}
          <Textarea
            aria-label='契约草稿'
            spellCheck={false}
            className='h-80 resize-y font-mono text-xs'
            value={tab.text}
            onChange={(e) => update({ text: e.target.value })}
          />
          {error && (
            <p className='break-all text-destructive' role='alert'>
              {error}
            </p>
          )}
          <Button disabled={stale} onClick={save}>
            预览修改
          </Button>
        </fieldset>
      )}
    </section>
  );
};
