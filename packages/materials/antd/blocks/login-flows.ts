import { flow, fn, request } from './schema';

const loading = (elementId: string, value: boolean) => ({
  type: 'setElementProps',
  props: {
    setters: [
      { elementId, propName: 'loading', value: { type: 'boolean', value } },
      ...(value
        ? [{ elementId: 'status', propName: 'text', value: { type: 'string', value: '' } }]
        : []),
    ],
  },
});
const feedback = (value: unknown) => ({
  type: 'setElementProps',
  props: { setters: [{ elementId: 'status', propName: 'text', value }] },
});

// These scripts are fixed templates. Configuration values never become executable code.
const tokenResult = `
if (!response.ok || response.data?.success === false) return '登录失败，请检查凭据后重试';
const token = response.data?.token;
if (!token) return '未收到登录凭证，请检查响应配置';
try { app.auth.setToken(token); return ''; }
catch { return '请检查项目 Token 认证配置'; }`;
const cookieResult = `
if (!response.ok || response.data?.success !== true) return '登录失败，请检查凭据后重试';
try { app.auth.setAuthenticated(true); return ''; }
catch { return '请检查项目 Cookie 认证配置'; }`;

export const loginFlow = (cookie: boolean) =>
  flow([
    loading('submit', true),
    request('post', 'return event.value;', { event: 'event.payload' }),
    loading('submit', false),
    {
      type: 'customJS',
      props: { value: fn(cookie ? cookieResult : tokenResult, { response: 'result.n2' }) },
    },
    feedback({ type: 'contextValue', value: 'result.n4' }),
  ]);

export const refreshImage = () =>
  flow([
    {
      type: 'setElementProps',
      props: {
        setters: [
          {
            elementId: 'captchaImage',
            propName: 'src',
            value: fn(
              "const url = new URL(src, document.baseURI); url.searchParams.set('_refresh', String(Date.now())); return url.href;",
              { src: 'state.captchaImage.src' },
            ),
          },
        ],
      },
    },
  ]);

export const sendCode = () =>
  flow([
    feedback(fn("return phone?.trim() ? '' : '请先填写手机号';", { phone: 'state.account.value' })),
    {
      type: 'condition',
      props: {
        judgment: fn('return !!phone?.trim();', { phone: 'state.account.value' }),
        condition: [{ value: true, nextNode: 'n3' }],
      },
    },
    loading('send', true),
    request('post', 'return { phone };', { phone: 'state.account.value' }),
    loading('send', false),
    feedback(
      fn(
        "return response.ok && response.data?.success !== false ? '验证码已发送' : '发送失败，请稍后重试';",
        { response: 'result.n4' },
      ),
    ),
  ]);
