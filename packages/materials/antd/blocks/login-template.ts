import type { BlockDefinition } from '@origamix/shared';
import { endpoint, shell } from './schema';
import { loginFlow, refreshImage, sendCode } from './login-flows';
type Values = Readonly<Record<string, string>>;
export const template = (page: boolean, v: Values, width: number): BlockDefinition => {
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
