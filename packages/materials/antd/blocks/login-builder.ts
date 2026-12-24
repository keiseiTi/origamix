import type { BlockField, EditorBlock } from '@origamix/editor';
import type { BlockDefinition } from '@origamix/shared';
import { assetURL } from '../utils/asset-url';
import { template } from './login-template';
type Values = Readonly<Record<string, string>>;

const choices = (...options: [string, string][]) =>
  options.map(([value, label]) => ({ value, label }));

const toggle = choices(['yes', '开启'], ['no', '关闭']);
const defaults = {
  layout: 'center',
  title: '欢迎登录',
  button: '登录',
  width: '400',
  shadow: 'yes',
  mode: 'password',
  account: 'username',
  password: 'password',
  visibility: 'yes',
  captcha: 'no',
  code: 'code',
  auth: 'token',
  remember: 'no',
};

const fields = (page: boolean, v: Values): BlockField[] => [
  ...(page
    ? [
        {
          name: 'layout',
          label: '页面布局',
          options: choices(
            ['center', '居中'],
            ['left', '左图右表单'],
            ['right', '左表单右图'],
            ['background', '背景图'],
          ),
        },
        ...(v.layout === 'center' ? [] : [{ name: 'background', label: '背景或插图地址' }]),
      ]
    : []),
  { name: 'title', label: '标题' },
  { name: 'subtitle', label: '副标题', optional: true },
  { name: 'logo', label: 'Logo 地址', optional: true },
  { name: 'width', label: '卡片宽度（px）' },
  { name: 'shadow', label: '卡片阴影', options: toggle },
  {
    name: 'mode',
    label: '登录方式',
    options: choices(['password', '账号密码'], ['phone', '手机号密码'], ['sms', '手机短信']),
  },
  { name: 'account', label: '账号或手机号字段名' },
  ...(v.mode === 'sms'
    ? [{ name: 'smsEndpoint', label: '短信接口（POST，发送 phone）' }]
    : [
        { name: 'password', label: '密码字段名' },
        { name: 'visibility', label: '密码显隐切换', options: toggle },
        { name: 'captcha', label: '图片验证码', options: toggle },
        ...(v.captcha === 'yes'
          ? [{ name: 'captchaURL', label: '验证码图片地址（点击刷新）' }]
          : []),
      ]),
  ...(v.mode === 'sms' || v.captcha === 'yes' ? [{ name: 'code', label: '验证码字段名' }] : []),
  { name: 'remember', label: '记住我（由服务端处理）', options: toggle },
  { name: 'forgot', label: '忘记密码链接', optional: true },
  { name: 'register', label: '注册链接', optional: true },
  { name: 'agreement', label: '用户协议链接（勾选后提交）', optional: true },
  { name: 'button', label: '登录按钮文案' },
  { name: 'endpoint', label: '登录接口（POST）' },
  {
    name: 'auth',
    label: '认证方式（需匹配项目配置）',
    options: choices(
      ['token', 'Token · 响应包含 token'],
      ['cookie', 'Cookie · 响应 success 为 true'],
    ),
  },
];

const build = (page: boolean, values: Values): BlockDefinition => {
  const v: Record<string, string> = {};
  for (const field of fields(page, values)) {
    const value = values[field.name]?.trim();
    if (!value && field.optional) continue;
    if (!value || (field.options && !field.options.some((item) => item.value === value)))
      throw new Error('请配置' + field.label);
    if (
      [
        'endpoint',
        'smsEndpoint',
        'logo',
        'background',
        'forgot',
        'register',
        'agreement',
        'captchaURL',
      ].includes(field.name) &&
      !assetURL(value)
    )
      throw new Error(field.label + '必须使用 HTTP(S) 或相对地址');
    v[field.name] = value;
  }
  const width = Number(v.width);
  if (!Number.isInteger(width) || width < 260 || width > 960)
    throw new Error('卡片宽度应为 260 至 960 之间的整数');
  const names = [
    v.account,
    v.password,
    v.code,
    v.remember === 'yes' ? 'remember' : undefined,
    v.agreement ? 'agreement' : undefined,
  ].filter((x): x is string => !!x);
  if (
    new Set(names).size !== names.length ||
    names.some(
      (name) =>
        !/^[A-Za-z][A-Za-z0-9_]*$/.test(name) || ['constructor', 'prototype'].includes(name),
    )
  )
    throw new Error('字段名须以字母开头，仅含字母、数字或下划线，且不能重复或使用保留名称');
  return template(page, v, width);
};

export const loginBlocks: EditorBlock[] = [true, false].map((page) => ({
  ...template(page, defaults, Number(defaults.width)),
  configure: { defaults, fields: (v) => fields(page, v), build: (v) => build(page, v) },
}));
