import { ArrowLeft, Eye, EyeOff, KeyRound, Search, X } from 'lucide-react';
import { useState } from 'react';
import {
  Button,
  Card,
  Input,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  Switch,
} from '@origamix/ui';
import type { ModelProviderOption, ModelSettingsInput } from '@origamix/shared';
import { useBackendServices } from '@/services/context';
import { errorMessage } from '@/lib/error-message';
type Custom = NonNullable<ModelSettingsInput['custom']>;
export type Entry = {
  p: ModelProviderOption;
  m: ModelProviderOption['models'][number];
  active: boolean;
};
type Option = { id: string; name: string; disabled?: boolean };
const Choice = ({
  label,
  value,
  options,
  change,
  disabled,
}: {
  label: string;
  value: string;
  options: readonly Option[];
  change: (v: string) => void;
  disabled?: boolean;
}) => {
  const [query, setQuery] = useState<string>();
  const matches = options.filter((o) =>
    (o.name + ' ' + o.id).toLowerCase().includes(query?.trim().toLowerCase() ?? ''),
  );
  return (
    <div className='min-w-0 space-y-1'>
      <span className='block text-xs font-medium'>{label}</span>
      <div className='flex items-center gap-1'>
        {query !== undefined ? (
          <Input
            aria-label={'搜索' + label}
            placeholder={'搜索' + label}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        ) : (
          <Select
            value={value || null}
            disabled={disabled || !options.length}
            onValueChange={(v) => {
              if (v) change(v);
            }}
          >
            <SelectTrigger className='min-w-0 flex-1' aria-label={label}>
              <SelectValue>{options.find((o) => o.id === value)?.name ?? '请选择'}</SelectValue>
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              {options.map((o) => (
                <SelectItem key={o.id} value={o.id} disabled={o.disabled}>
                  {o.name}
                  {o.disabled ? ' · 已添加' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {options.length >= 6 && !disabled && (
          <Button
            size='icon-sm'
            variant='ghost'
            aria-label={query === undefined ? '搜索' + label : '关闭搜索'}
            onClick={() => setQuery(query === undefined ? '' : undefined)}
          >
            {query === undefined ? <Search size={15} /> : <X size={15} />}
          </Button>
        )}
      </div>
      {query !== undefined && (
        <div className='max-h-40 overflow-y-auto rounded-lg border p-1'>
          {matches.length ? (
            matches.map((o) => (
              <Button
                key={o.id}
                size='sm'
                variant='ghost'
                className='w-full justify-start'
                disabled={o.disabled || disabled}
                onClick={() => {
                  change(o.id);
                  setQuery(undefined);
                }}
              >
                {o.name}
                {o.disabled ? ' · 已添加' : ''}
              </Button>
            ))
          ) : (
            <p className='p-2 text-xs text-muted-foreground'>没有匹配项</p>
          )}
        </div>
      )}
    </div>
  );
};
const defaults: Custom = {
  name: '',
  baseUrl: '',
  protocol: 'openai-completions',
  contextWindow: 65536,
  maxTokens: 8192,
  thinkingFormat: 'openai',
  vision: false,
};
export const ModelForm = ({
  providers,
  entry,
  first,
  saving,
  close,
  save,
}: {
  providers: readonly ModelProviderOption[];
  entry?: Entry;
  first: boolean;
  saving: boolean;
  close: () => void;
  save: (input: ModelSettingsInput) => Promise<void>;
}) => {
  const { testModelSettings } = useBackendServices();
  const [pid, setPid] = useState(entry?.p.id ?? '');
  const [model, setModel] = useState(entry?.m.id ?? '');
  const [visible, setVisible] = useState(false);
  const [key, setKey] = useState('');
  const [source, setSource] = useState(entry ? 'existing' : 'new');
  const [activate, setActivate] = useState(first && !entry);
  const [custom, setCustom] = useState<Custom>(entry?.m.custom ?? defaults);
  const [ids, setIds] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [testing, setTesting] = useState(false);
  const busy = saving || testing;
  const p = providers.find((item) => item.id === pid);
  const registered = pid.startsWith('custom-');
  const manual = pid === 'custom' || registered;
  const m = p?.models.find((item) => item.id === model);
  const reusable = p?.models.filter((x) => x.dedicatedKey && !x.pending && x.id !== model) ?? [];
  const canKeep = !!entry || (!manual && !!m?.hasApiKey);
  const keyOptions = [
    ...(canKeep ? [{ id: 'existing', name: entry ? '保留当前密钥' : '使用本站共享密钥' }] : []),
    ...reusable.map((x) => ({ id: 'copy:' + x.id, name: '复用 ' + x.name + ' 的密钥' })),
    { id: 'new', name: '输入新的 API Key' },
  ];
  const reset = () => {
    setVisible(false);
    setKey('');
    setSource('new');
    setMessage('');
    setIds([]);
  };
  const update = (values: Partial<Custom>) => {
    setMessage('');
    setCustom({ ...custom, ...values });
  };
  const input: ModelSettingsInput = {
    provider: pid,
    model: model.trim(),
    apiKey: source === 'new' ? key.trim() : undefined,
    reuse: source.startsWith('copy:') ? source.slice(5) : undefined,
    custom: manual ? custom : undefined,
    activate: entry?.active || activate,
    create: !entry,
  };
  const ready =
    !!pid &&
    (source !== 'new' || !!key.trim()) &&
    (!manual ||
      (!!custom.name.trim() &&
        !!custom.baseUrl.trim() &&
        custom.maxTokens <= custom.contextWindow));
  const duplicate = manual && !entry && p?.models.some((x) => x.id === input.model);
  const disabled = busy || !ready || !input.model || !!duplicate;
  const test = async (discover = false) => {
    setTesting(true);
    setMessage('');
    try {
      const result = await testModelSettings({
        ...input,
        model: input.model || 'discovery',
        discover,
      });
      if (discover) {
        setIds(result.models ?? []);
        setMessage(
          result.models?.length
            ? '已获取候选模型，选择后仍需验证能力。'
            : '没有可识别的模型，请手动输入 ID。',
        );
      } else setMessage('连接成功，配置尚未保存。');
    } catch (e) {
      setMessage(errorMessage(e, '连接失败，请检查配置。'));
    } finally {
      setTesting(false);
    }
  };
  return (
    <div className='space-y-5'>
      <header>
        <div className='flex items-center justify-between gap-3'>
          <h2 className='text-base font-semibold'>{entry ? '编辑配置' : '添加模型'}</h2>
          <Button size='sm' variant='link' className='px-0' disabled={busy} onClick={close}>
            <ArrowLeft size={14} />
            返回
          </Button>
        </div>
        <p className='mt-1 text-xs text-muted-foreground'>
          仅支持具备推理能力的模型。每个模型可单独保存 API Key。
        </p>
      </header>
      <fieldset disabled={busy} className='grid min-w-0 gap-5 text-sm'>
        <div className={manual ? 'grid min-w-0 gap-3' : 'grid min-w-0 gap-3 sm:grid-cols-2'}>
          <Choice
            label='供应商与站点'
            value={pid}
            disabled={!!entry || busy}
            options={[
              ...providers.map((x) => ({
                id: x.id,
                name: x.id.startsWith('custom-') ? x.name + ' · 自定义' : x.name,
              })),
              { id: 'custom', name: '自定义供应商' },
            ]}
            change={(v) => {
              setPid(v);
              const existing = providers.find((item) => item.id === v)?.models[0]?.custom;
              setCustom(existing ? { ...existing, label: '' } : defaults);
              setModel('');
              reset();
            }}
          />
          {manual ? (
            <>
              <label>
                供应商名称
                <Input
                  maxLength={128}
                  disabled={registered}
                  value={custom.name}
                  onChange={(e) => update({ name: e.target.value })}
                />
              </label>
              <Choice
                label='接口协议'
                disabled={registered || busy}
                options={[
                  { id: 'openai-completions', name: 'OpenAI Chat Completions' },
                  { id: 'openai-responses', name: 'OpenAI Responses' },
                ]}
                value={custom.protocol}
                change={(v) => {
                  reset();
                  update({ protocol: v as Custom['protocol'] });
                }}
              />
              <label>
                Base URL
                <Input
                  disabled={registered}
                  value={custom.baseUrl}
                  maxLength={512}
                  placeholder='https://api.example.com/v1'
                  onChange={(e) => {
                    reset();
                    update({ baseUrl: e.target.value });
                  }}
                />
              </label>
              <p className='text-xs text-muted-foreground'>
                仅支持公网 HTTPS。请求和密钥将发送到此地址，请确认服务可信。
              </p>
            </>
          ) : (
            <Choice
              key={pid}
              label='模型'
              value={model}
              disabled={!!entry || busy}
              options={
                p?.models.map((x) => ({
                  ...x,
                  disabled: !entry && (!!x.dedicatedKey || !!x.active),
                })) ?? []
              }
              change={(v) => {
                reset();
                setModel(v);
                if (p?.models.find((x) => x.id === v)?.hasApiKey) setSource('existing');
              }}
            />
          )}
        </div>
        <Card className='min-w-0 gap-4 p-4'>
          {keyOptions.length > 1 && (
            <Choice
              label='密钥来源'
              disabled={busy}
              options={keyOptions}
              value={source}
              change={(v) => {
                reset();
                setSource(v);
              }}
            />
          )}
          {source === 'new' && (
            <div className='space-y-2'>
              <label htmlFor='model-api-key' className='block text-xs font-medium'>
                API Key
              </label>
              <div className='relative'>
                <KeyRound className='pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground' />
                <Input
                  id='model-api-key'
                  className='w-full px-9'
                  type={visible ? 'text' : 'password'}
                  autoComplete='off'
                  maxLength={4096}
                  value={key}
                  placeholder='输入 API Key'
                  onChange={(e) => {
                    setKey(e.target.value);
                    setMessage('');
                    setIds([]);
                  }}
                />

                <Button
                  size='icon-sm'
                  variant='ghost'
                  aria-label={visible ? '隐藏 API Key' : '显示 API Key'}
                  className='absolute right-1 top-1/2 -translate-y-1/2'
                  onClick={() => setVisible((v) => !v)}
                >
                  {visible ? <EyeOff /> : <Eye />}
                </Button>
              </div>
            </div>
          )}
          {source.startsWith('copy:') && (
            <p className='text-xs text-muted-foreground'>保存时复制密钥，后续修改互不影响。</p>
          )}
          {manual && (
            <>
              <div className='flex items-end gap-2'>
                <label className='min-w-0 flex-1'>
                  模型 ID
                  <Input
                    list='custom-models'
                    disabled={!!entry}
                    maxLength={128}
                    value={model}
                    onChange={(e) => {
                      setMessage('');
                      setModel(e.target.value);
                    }}
                  />
                </label>
                <datalist id='custom-models'>
                  {ids.map((id) => (
                    <option key={id} value={id} />
                  ))}
                </datalist>
                {!entry && (
                  <Button variant='outline' disabled={!ready || busy} onClick={() => test(true)}>
                    获取模型
                  </Button>
                )}
              </div>
              {duplicate && (
                <p className='text-xs text-destructive'>此模型已添加，请在列表中编辑。</p>
              )}
              <label>
                显示名称（可选）
                <Input
                  value={custom.label ?? ''}
                  maxLength={128}
                  onChange={(e) => update({ label: e.target.value })}
                />
              </label>
              <details>
                <summary className='cursor-pointer'>高级设置</summary>
                <div className='mt-3 grid grid-cols-2 gap-3'>
                  <label>
                    上下文长度
                    <Input
                      type='number'
                      min={4096}
                      max={2000000}
                      value={custom.contextWindow}
                      onChange={(e) => update({ contextWindow: Number(e.target.value) })}
                    />
                  </label>
                  <label>
                    最大输出 Token
                    <Input
                      type='number'
                      min={256}
                      max={200000}
                      value={custom.maxTokens}
                      onChange={(e) => update({ maxTokens: Number(e.target.value) })}
                    />
                  </label>
                  {custom.protocol === 'openai-completions' && (
                    <Choice
                      label='推理参数格式'
                      value={custom.thinkingFormat}
                      options={['openai', 'deepseek', 'qwen'].map((id) => ({ id, name: id }))}
                      change={(v) => update({ thinkingFormat: v as Custom['thinkingFormat'] })}
                    />
                  )}
                  <label className='flex items-center gap-2'>
                    <Switch
                      checked={custom.vision}
                      onCheckedChange={(v) => update({ vision: v })}
                    />
                    支持图片
                  </label>
                </div>
              </details>
              <p className='text-xs text-muted-foreground'>
                保存时验证推理和工具调用。无法确认时可先存为待验证，验证通过后才能使用。
              </p>
            </>
          )}

          <div className='flex flex-wrap items-center gap-2'>
            {!entry?.active && (
              <label className='mr-auto flex items-center text-xs gap-2'>
                <Switch checked={activate} onCheckedChange={setActivate} />
                {entry ? '保存后立即使用' : '添加后立即使用'}
              </label>
            )}
            <Button variant='outline' disabled={disabled} onClick={() => test()}>
              {testing ? '请求中…' : '测试连接'}
            </Button>
            {manual && (!entry || entry.m.pending) && (
              <Button
                variant='outline'
                disabled={disabled}
                onClick={() => save({ ...input, draft: true, activate: false })}
              >
                存为待验证
              </Button>
            )}
            <Button disabled={disabled} onClick={() => save(input)}>
              {saving ? '保存中…' : manual ? '验证并保存' : entry ? '保存' : '添加'}
            </Button>
          </div>
          <p className='text-xs text-muted-foreground'>测试和验证会发送请求，可能消耗额度。</p>
          {message && (
            <p role='status' className='text-xs'>
              {message}
            </p>
          )}
        </Card>
      </fieldset>
    </div>
  );
};
