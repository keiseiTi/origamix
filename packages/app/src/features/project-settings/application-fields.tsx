import {
  applicationIssue,
  type ApplicationConfig,
  type AppVariable,
  type ProjectApiDocument,
} from '@origamix/shared';
import { Button, Field, FieldLabel, Input, Switch, Textarea } from '@origamix/ui';
import { Plus, Trash2 } from 'lucide-react';
import { SettingsChoice } from './settings-choice';

const defaults = { string: '', number: '0', boolean: 'false', object: '{}', array: '[]' };
const choices = (items: Record<string, string>) =>
  Object.entries(items).map(([value, label]) => ({ value, label }));
const update = <T,>(items: T[], index: number, patch: Partial<T>) =>
  items.map((item, i) => (i === index ? { ...item, ...patch } : item));
const Remove = ({ label, remove }: { label: string; remove: () => void }) => (
  <Button
    variant='ghost'
    size='icon-sm'
    className='ml-auto'
    aria-label={'删除' + label}
    onClick={remove}
  >
    <Trash2 />
  </Button>
);
const TextField = ({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) => (
  <Field>
    <FieldLabel>{label}</FieldLabel>
    <Input
      aria-label={label}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
    />
  </Field>
);

export const ApplicationFields = ({
  tab,
  api,
  config,
  pages,
  onChange,
}: {
  api?: ProjectApiDocument;
  tab: Exclude<keyof ApplicationConfig, 'onInit'>;
  config: ApplicationConfig;
  pages: { pageId: string; name: string }[];
  onChange: (config: ApplicationConfig) => void;
}) => {
  const { variables, request, auth } = config;
  const setRequest = (patch: Partial<typeof request>) =>
    onChange({ ...config, request: { ...request, ...patch } });
  const setAuth = (patch: Partial<typeof auth>) =>
    onChange({ ...config, auth: { ...auth, ...patch } });
  const issue = applicationIssue(config, pages);
  const card = 'grid min-w-0 gap-3 rounded-lg border border-border p-3';
  const hint = 'text-xs leading-5 text-muted-foreground';
  return (
    <>
      {tab === 'variables' && (
        <>
          <p className={hint}>
            应用变量在页面间共享。默认值会写入项目源码，请勿填写凭证。对象和数组使用 JSON。
          </p>
          {!variables.length && <p className={hint}>暂无应用变量</p>}
          {variables.map((item, i) => {
            const change = (patch: Partial<AppVariable>) =>
              onChange({ ...config, variables: update(variables, i, patch) });
            return (
              <div className={card} key={i}>
                <div className='flex items-center gap-2 text-xs'>
                  变量 {i + 1}
                  <Remove
                    label={'变量 ' + (i + 1)}
                    remove={() =>
                      onChange({ ...config, variables: variables.filter((_, j) => i !== j) })
                    }
                  />
                </div>
                <div className='grid grid-cols-2 gap-2'>
                  <TextField
                    label='变量名'
                    value={item.name}
                    placeholder='userInfo'
                    onChange={(name) => change({ name })}
                  />
                  <SettingsChoice
                    label='类型'
                    value={item.type}
                    items={choices({
                      string: '字符串',
                      number: '数字',
                      boolean: '布尔值',
                      object: '对象',
                      array: '数组',
                    })}
                    onChange={(value) => {
                      const type = value as AppVariable['type'];
                      change({ type, defaultValue: defaults[type] });
                    }}
                  />
                </div>
                <Field>
                  <FieldLabel>默认值</FieldLabel>
                  <Textarea
                    aria-label='默认值'
                    className='min-h-14 font-mono text-xs'
                    value={item.defaultValue}
                    onChange={(e) => change({ defaultValue: e.target.value })}
                  />
                </Field>
                <TextField
                  label='描述'
                  value={item.description ?? ''}
                  onChange={(description) => change({ description })}
                />
              </div>
            );
          })}
          <Button
            variant='outline'
            onClick={() =>
              onChange({
                ...config,
                variables: [...variables, { name: '', type: 'string', defaultValue: '' }],
              })
            }
          >
            <Plus />
            添加变量
          </Button>
        </>
      )}
      {tab === 'request' && (
        <>
          <TextField
            label='接口基础地址（BaseURL）'
            value={request.baseURL}
            placeholder='/api'
            onChange={(baseURL) => setRequest({ baseURL })}
          />
          <p className={hint}>
            例如 /api 或 https://api.example.com。公共请求头和认证只用于该地址范围。
          </p>
          <Field>
            <FieldLabel>超时（毫秒）</FieldLabel>
            <Input
              aria-label='超时（毫秒）'
              type='number'
              min={1}
              max={300000}
              value={request.timeout || ''}
              onChange={(e) => setRequest({ timeout: Number(e.target.value) })}
            />
          </Field>
          <SettingsChoice
            label='业务 Cookie'
            value={request.credentials}
            items={choices({ omit: '不携带', 'same-origin': '同源携带', include: '允许跨域携带' })}
            onChange={(value) => setRequest({ credentials: value as typeof request.credentials })}
          />
          <p className={hint}>节点显式配置优先。公共请求头会写入源码，请勿填写密钥或 Token。</p>
          {request.headers.map((entry, i) => (
            <div key={i} className={card}>
              <div className='flex items-center text-xs'>
                公共请求头 {i + 1}
                <Remove
                  label={'请求头 ' + (i + 1)}
                  remove={() => setRequest({ headers: request.headers.filter((_, j) => i !== j) })}
                />
              </div>
              <TextField
                label='请求头名称'
                value={entry.name}
                onChange={(name) => setRequest({ headers: update(request.headers, i, { name }) })}
              />
              <TextField
                label='请求头值'
                value={entry.value}
                onChange={(value) => setRequest({ headers: update(request.headers, i, { value }) })}
              />
            </div>
          ))}
          <Button
            variant='outline'
            onClick={() => setRequest({ headers: [...request.headers, { name: '', value: '' }] })}
          >
            <Plus />
            添加公共请求头
          </Button>
        </>
      )}
      {tab === 'auth' && (
        <>
          <div className='flex items-center justify-between'>
            <FieldLabel htmlFor='auth-enabled'>启用身份认证</FieldLabel>
            <Switch
              id='auth-enabled'
              checked={auth.enabled}
              onCheckedChange={(enabled) => setAuth({ enabled })}
            />
          </div>
          {auth.enabled ? (
            <>
              <SettingsChoice
                label='认证方式'
                value={auth.mode}
                items={choices({ token: 'Token', cookie: 'Cookie' })}
                onChange={(value) => setAuth({ mode: value as typeof auth.mode })}
              />
              <div className={card}>
                <h3 className='text-sm font-medium'>认证接口</h3>
                <p className={hint}>
                  在流程中显式调用。登录、刷新成功后更新内存凭证，退出成功后清除。用户信息可在初始化时绑定到应用变量。需携带凭证的服务请在
                  API 中心开启认证继承。
                </p>
                {(
                  [
                    ['loginApiId', '登录'],
                    ['refreshApiId', '刷新凭证'],
                    ['logoutApiId', '退出'],
                    ['userApiId', '用户信息'],
                  ] as const
                ).map(([key, label]) => (
                  <SettingsChoice
                    key={key}
                    label={label + '接口'}
                    value={auth[key] ?? ''}
                    items={[
                      { value: '', label: '未绑定' },
                      ...(api?.operations ?? []).map((op) => ({
                        value: op.apiId,
                        label:
                          (api?.services.find((s) => s.serviceId === op.serviceId)?.name ?? '') +
                          ' · ' +
                          op.name,
                      })),
                    ]}
                    onChange={(id) => setAuth({ [key]: id || undefined })}
                  />
                ))}
                {auth.mode === 'token' && (
                  <TextField
                    label='Token 路径（原始响应）'
                    value={auth.tokenPath ?? ''}
                    placeholder='data.token'
                    onChange={(value) => setAuth({ tokenPath: value || undefined })}
                  />
                )}
              </div>
              {auth.mode === 'token' ? (
                <>
                  <TextField
                    label='认证请求头'
                    value={auth.header}
                    onChange={(header) => setAuth({ header })}
                  />
                  <TextField
                    label='凭证前缀'
                    value={auth.prefix}
                    onChange={(prefix) => setAuth({ prefix })}
                  />
                  <p className={hint}>
                    也可在自定义 JS 中调用 app.auth.setToken(value)。刷新后内存凭证会清空。
                  </p>
                </>
              ) : (
                <p className={hint}>
                  请在接口请求中设置 Cookie 携带方式。浏览器负责收发
                  Cookie，规则只控制认证失效处理。
                </p>
              )}
              <SettingsChoice
                label='认证规则'
                value={auth.policy}
                items={choices({ exclude: '默认启用，排除以下接口', include: '仅启用以下接口' })}
                onChange={(value) => setAuth({ policy: value as typeof auth.policy })}
              />
              <p className={hint}>路径相对于 BaseURL，例如 /login 或 /public/**。不含查询参数。</p>
              {auth.rules.map((rule, i) => (
                <div className={card} key={i}>
                  <div className='flex items-center text-xs'>
                    规则 {i + 1}
                    <Remove
                      label={'规则 ' + (i + 1)}
                      remove={() => setAuth({ rules: auth.rules.filter((_, j) => j !== i) })}
                    />
                  </div>
                  <SettingsChoice
                    label='请求方法'
                    value={rule.method ?? ''}
                    items={choices({
                      '': '全部',
                      GET: 'GET',
                      POST: 'POST',
                      PUT: 'PUT',
                      PATCH: 'PATCH',
                      DELETE: 'DELETE',
                    })}
                    onChange={(method) =>
                      setAuth({ rules: update(auth.rules, i, { method: method || undefined }) })
                    }
                  />
                  <TextField
                    label='接口路径'
                    value={rule.path}
                    onChange={(path) => setAuth({ rules: update(auth.rules, i, { path }) })}
                  />
                </div>
              ))}
              <Button
                variant='outline'
                onClick={() => setAuth({ rules: [...auth.rules, { path: '' }] })}
              >
                <Plus />
                添加接口规则
              </Button>
              {auth.unauthorizedStatus.map((code, i) => (
                <div key={i} className='flex items-end gap-2'>
                  <Field>
                    <FieldLabel>清除认证的 HTTP 状态码</FieldLabel>
                    <Input
                      aria-label='认证失效状态码'
                      type='number'
                      min={400}
                      max={599}
                      value={code || ''}
                      onChange={(e) =>
                        setAuth({
                          unauthorizedStatus: auth.unauthorizedStatus.map((n, j) =>
                            i === j ? Number(e.target.value) : n,
                          ),
                        })
                      }
                    />
                  </Field>
                  {auth.unauthorizedStatus.length > 1 && (
                    <Remove
                      label={'状态码 ' + code}
                      remove={() =>
                        setAuth({
                          unauthorizedStatus: auth.unauthorizedStatus.filter((_, j) => j !== i),
                        })
                      }
                    />
                  )}
                </div>
              ))}
              <Button
                variant='outline'
                onClick={() => setAuth({ unauthorizedStatus: [...auth.unauthorizedStatus, 0] })}
              >
                <Plus />
                添加失效状态码
              </Button>
              <p className={hint}>公开页面可免登录访问。请在「页面与路由」指定登录页和首页。</p>
              {pages.map((page) => (
                <div className='flex items-center justify-between gap-2' key={page.pageId}>
                  <FieldLabel htmlFor={'public-' + page.pageId}>{page.name}</FieldLabel>
                  <Switch
                    id={'public-' + page.pageId}
                    checked={auth.publicPageIds.includes(page.pageId)}
                    onCheckedChange={(checked) =>
                      setAuth({
                        publicPageIds: checked
                          ? [...auth.publicPageIds, page.pageId]
                          : auth.publicPageIds.filter((id) => id !== page.pageId),
                      })
                    }
                  />
                </div>
              ))}
            </>
          ) : (
            <p className={hint}>关闭时不自动注入 Token，也不依据 HTTP 状态码清理会话。</p>
          )}
        </>
      )}
      {issue && (
        <p role='alert' className='text-xs text-destructive'>
          {issue}
        </p>
      )}
    </>
  );
};
