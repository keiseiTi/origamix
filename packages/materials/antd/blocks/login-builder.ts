import type { BlockField, EditorBlock } from '@origamix/editor';
import type { BlockDefinition } from '@origamix/shared';
import { assetURL } from '../utils/asset-url';
import { endpoint, shell } from './schema';
import { loginFlow, refreshImage, sendCode } from './login-flows';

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

const template = (page: boolean, v: Values, width: number): BlockDefinition => {
  const card: string[] = [];
  const form: string[] = ['account'];
  const schema = shell(
    {
      card: {
        type: 'container',
        props: {
          alias: '登录卡片',
          heightConfig: 'auto',
          layoutWidth: 'fixed',
          layoutFixedWidth: width,
          padding: 28,
          radius: 16,
          shadow: v.shadow === 'yes',
          surface: 'content',
          display: 'flex',
          gap: 12,
          flexDirection: 'column',
        },
      },
      form: { type: 'form', props: { alias: '登录表单', layout: 'vertical' } },
      submit: {
        type: 'button',
        props: { text: v.button, type: 'primary', htmlType: 'submit', block: true, size: 'large' },
      },
      status: { type: 'text', props: { text: '', textType: 'danger', type: 'paragraph' } },
    },
    { card, form },
    { login: loginFlow(v.auth === 'cookie') },
    [{ id: 'form', event: 'onFinish', flowId: 'login' }],
    page ? 'root' : 'card',
  );
  const {
    elements,
    layout: { structure },
    flows,
    bindElements,
  } = schema;
  const add = (parent: string[], id: string, type: string, props: Record<string, unknown>) => {
    elements[id] = { type, props };
    parent.push(id);
  };
  if (page) {
    const split = v.layout === 'left' || v.layout === 'right';
    elements.root = {
      type: 'container',
      props: {
        alias: '登录页',
        heightConfig: 'auto',
        viewport: true,
        surface: 'layout',
        padding: 24,
        display: 'flex',
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 32,
        ...(v.layout === 'background' ? { backgroundImage: v.background } : {}),
      },
    };
    structure.root = ['card'];
    if (split) {
      elements.illustration = {
        type: 'image',
        props: {
          src: v.background,
          alt: '登录插图',
          height: 420,
          fit: 'contain',
          layoutWidth: 'fixed',
          layoutFixedWidth: 440,
        },
      };
      structure.root = v.layout === 'left' ? ['illustration', 'card'] : ['card', 'illustration'];
    }
  }
  if (v.logo)
    add(card, 'logo', 'image', {
      src: v.logo,
      alt: v.title,
      height: 48,
      layoutWidth: 'fixed',
      layoutFixedWidth: 48,
    });
  add(card, 'heading', 'text', { text: v.title, type: 'h2' });
  if (v.subtitle)
    add(card, 'subtitle', 'text', { text: v.subtitle, type: 'paragraph', textType: 'secondary' });
  card.push('form');
  const input = (fieldName: string, fieldLabel: string, type: string) => ({
    fieldName,
    fieldLabel,
    type,
    fieldRequired: true,
    placeholder: '请输入' + fieldLabel,
    layoutWidth: 'fill',
    size: 'large',
  });
  const phone = v.mode !== 'password';
  elements.account = {
    type: 'input',
    props: input(v.account!, phone ? '手机号' : '账号', phone ? 'tel' : 'text'),
  };
  if (v.password)
    add(form, 'password', 'input', {
      ...input(v.password, '密码', 'password'),
      visibilityToggle: v.visibility === 'yes',
    });
  if (v.code) add(form, 'code', 'input', input(v.code, '验证码', 'text'));
  const parameters = endpoint(['login'], 'n2');
  if (v.captchaURL) {
    add(form, 'captchaImage', 'image', {
      src: v.captchaURL,
      alt: '点击刷新验证码',
      height: 42,
      layoutWidth: 'fixed',
      layoutFixedWidth: 132,
    });
    flows.refresh = refreshImage();
    bindElements.push({ id: 'captchaImage', event: 'onClick', flowId: 'refresh' });
  }
  if (v.smsEndpoint) {
    add(form, 'send', 'button', { text: '获取验证码', htmlType: 'button', type: 'link' });
    flows.sms = sendCode();
    parameters.push({ ...endpoint(['sms'], 'n4')[0]!, name: 'smsEndpoint', label: '短信接口' });
    bindElements.push({ id: 'send', event: 'onClick', flowId: 'sms' });
  }
  if (v.remember === 'yes')
    add(form, 'remember', 'checkbox', {
      fieldName: 'remember',
      options: [{ label: '记住我', value: true }],
    });
  if (v.agreement)
    add(form, 'agreement', 'checkbox', {
      fieldName: 'agreement',
      fieldLabel: '用户协议',
      fieldRequired: true,
      options: [{ label: '我已阅读并同意用户协议', value: true }],
    });
  form.push('submit', 'status');
  for (const [key, text] of [
    ['forgot', '忘记密码'],
    ['register', '注册'],
    ['agreement', '用户协议'],
  ] as const) {
    if (v[key])
      add(card, key + 'Link', 'button', { text, type: 'link', href: v[key], target: '_blank' });
  }
  return {
    id: page ? 'login-page' : 'login-card',
    title: page ? '登录页' : '登录卡片',
    description: '按项目认证方式配置接口，登录后由路由守卫进入首页。',
    schema,
    parameters,
  };
};

export const loginBlocks: EditorBlock[] = [true, false].map((page) => ({
  ...template(page, defaults, Number(defaults.width)),
  configure: { defaults, fields: (v) => fields(page, v), build: (v) => build(page, v) },
}));
