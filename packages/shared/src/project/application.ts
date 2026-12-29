import { isSafePropertyKey } from '../json.ts';
import { Type, type Static } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import { InitializationSchema, initializationIssue } from './initialization.ts';

import { ApiRequestReferenceSchema } from './api-catalog.ts';
const apiId = ApiRequestReferenceSchema.properties.apiId;
const strict = { additionalProperties: false };
const text = Type.String({ maxLength: 2048 });
const variable = Type.Object(
  {
    name: Type.String({ pattern: '^[A-Za-z_$][A-Za-z0-9_$]{0,79}$' }),
    description: Type.Optional(text),
    type: Type.Union([
      Type.Literal('string'),
      Type.Literal('number'),
      Type.Literal('boolean'),
      Type.Literal('array'),
      Type.Literal('object'),
    ]),
    defaultValue: Type.String({ maxLength: 65536 }),
  },
  strict,
);
export type AppVariable = Static<typeof variable>;
const rule = Type.Object(
  {
    method: Type.Optional(
      Type.Union(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => Type.Literal(m))),
    ),
    path: text,
  },
  strict,
);
export const ApplicationConfigSchema = Type.Object(
  {
    onInit: Type.Optional(InitializationSchema),
    variables: Type.Array(variable, { maxItems: 200 }),
    request: Type.Object(
      {
        baseURL: text,
        timeout: Type.Integer({ minimum: 1, maximum: 300000 }),
        credentials: Type.Union([
          Type.Literal('omit'),
          Type.Literal('same-origin'),
          Type.Literal('include'),
        ]),
        headers: Type.Array(Type.Object({ name: text, value: text }, strict), { maxItems: 50 }),
      },
      strict,
    ),
    auth: Type.Object(
      {
        loginApiId: Type.Optional(apiId),
        refreshApiId: Type.Optional(apiId),
        logoutApiId: Type.Optional(apiId),
        userApiId: Type.Optional(apiId),
        tokenPath: Type.Optional(
          Type.String({
            minLength: 1,
            maxLength: 150,
            pattern: '^[A-Za-z0-9_-]+(?:[.][A-Za-z0-9_-]+)*$',
          }),
        ),
        enabled: Type.Boolean(),
        mode: Type.Union([Type.Literal('token'), Type.Literal('cookie')]),
        header: text,
        prefix: text,
        policy: Type.Union([Type.Literal('include'), Type.Literal('exclude')]),
        rules: Type.Array(rule, { maxItems: 200 }),
        unauthorizedStatus: Type.Array(Type.Integer({ minimum: 400, maximum: 599 }), {
          minItems: 1,
          uniqueItems: true,
        }),
        publicPageIds: Type.Array(Type.String({ pattern: '^page_[A-Za-z0-9_-]+$' }), {
          uniqueItems: true,
        }),
      },
      strict,
    ),
  },
  strict,
);
export type ApplicationConfig = Static<typeof ApplicationConfigSchema>;
export const defaultApplicationConfig = (): ApplicationConfig => ({
  variables: [],
  request: { baseURL: '/', timeout: 10000, credentials: 'omit', headers: [] },
  auth: {
    enabled: false,
    mode: 'token',
    header: 'Authorization',
    prefix: 'Bearer',
    policy: 'exclude',
    rules: [],
    unauthorizedStatus: [401],
    publicPageIds: [],
  },
});
export const matchesAppType = (type: AppVariable['type'], value: unknown): boolean => {
  if (value === null) return true;
  if (Array.isArray(value)) return type === 'array';
  return typeof value === type && (type !== 'number' || Number.isFinite(value));
};
export const appDefaultValue = (entry: AppVariable): unknown => {
  const value: unknown =
    entry.type === 'string' ? entry.defaultValue : JSON.parse(entry.defaultValue);
  if (!matchesAppType(entry.type, value)) throw new Error('变量默认值类型无效');
  return value;
};
const headerName = /^[a-zA-Z0-9_-]+$/;
const forbidden =
  /^(?:cookie2?|set-cookie|host|origin|referer|content-length|connection|proxy-.*|sec-.*|__proto__|prototype|constructor)$/i;
export const applicationIssue = (
  config: ApplicationConfig,
  pages?: readonly { pageId: string }[],
  shell?: { loginPageId?: string; homePageId?: string },
): string | null => {
  if (!Check(ApplicationConfigSchema, config))
    return '应用配置无效，请检查变量名、请求超时和失效状态码';
  const { variables, request, auth } = config;
  const roles = [auth.loginApiId, auth.logoutApiId, auth.refreshApiId, auth.userApiId].filter(
    Boolean,
  );
  if (new Set(roles).size !== roles.length) return '认证接口不能重复使用';
  const names = new Set<string>();
  for (const entry of variables) {
    if (names.has(entry.name) || !isSafePropertyKey(entry.name))
      return '应用变量名重复或保留：' + entry.name;
    names.add(entry.name);
    try {
      appDefaultValue(entry);
    } catch {
      return '请检查 ' + entry.name + ' 的默认值及 JSON 类型';
    }
  }
  if (config.onInit) {
    const issue = initializationIssue(config.onInit, names);
    if (issue) return issue;
  }
  if (
    !/^(?:\/(?!\/)|https?:\/\/[^/\s]+)[^?#\\\s]*$/i.test(request.baseURL) ||
    /[?#@\\\s]/.test(request.baseURL)
  )
    return 'BaseURL 请填写 / 开头的路径或无凭证、查询及片段的 HTTP(S) 地址';
  if (/^https?:/i.test(request.baseURL)) {
    try {
      new URL(request.baseURL);
    } catch {
      return '接口基础地址无效';
    }
  }
  if (
    !headerName.test(auth.header) ||
    forbidden.test(auth.header) ||
    !/^[\x20-\x7e]*$/.test(auth.prefix)
  )
    return '认证请求头或前缀无效';
  const headers = new Set<string>();
  for (const { name, value } of request.headers) {
    const key = name.toLowerCase();
    if (
      !headerName.test(name) ||
      forbidden.test(name) ||
      /authorization|token|api[-_]?key|secret/i.test(name) ||
      key === auth.header.toLowerCase() ||
      headers.has(key) ||
      !/^[\x20-\x7e]*$/.test(value)
    )
      return '公共请求头无效、重复或含认证字段，请勿保存凭证';
    headers.add(key);
  }
  for (const { path } of auth.rules)
    if (
      !/^\/(?!\/)[^?#*\\\s]*(?:\*\*)?$/.test(path) ||
      (path.includes('*') && !path.endsWith('/**')) ||
      path.split('/').some((s) => s === '.' || s === '..')
    )
      return '请填写 / 开头的完整路径或 /目录/**';
  if (shell && auth.enabled && (!shell.loginPageId || shell.loginPageId === shell.homePageId))
    return '启用认证时请在「页面与路由」指定登录页，并与首页区分';
  if (pages && auth.publicPageIds.some((id) => !pages.some((p) => p.pageId === id)))
    return '公开页面不存在，请重新选择';
  return null;
};
