import type { BlockDefinition } from '@origamix/shared';
import { fn, flow, request, shell, endpoint, status } from './schema';

export const loginBlock = {
  id: 'login-form',
  title: '登录表单',
  description: '账号密码表单校验与接口请求；结果通过页面事件流展示。',
  parameters: endpoint(['login'], 'n2'),
  schema: shell(
    {
      root: { type: 'form', props: { layout: 'vertical', alias: '登录表单' } },
      account: {
        type: 'input',
        props: {
          fieldName: 'username',
          fieldLabel: '账号',
          fieldRequired: true,
          placeholder: '请输入账号',
          layoutWidth: 'fill',
        },
      },
      password: {
        type: 'input',
        props: {
          fieldName: 'password',
          fieldLabel: '密码',
          fieldRequired: true,
          type: 'password',
          placeholder: '请输入密码',
          layoutWidth: 'fill',
        },
      },
      submit: { type: 'button', props: { text: '登录', type: 'primary' } },
      status: { type: 'text', props: { text: '请填写账号和密码' } },
    },
    { root: ['account', 'password', 'submit', 'status'] },
    {
      login: flow([
        {
          type: 'customJS',
          props: { value: fn('return validate();', { validate: 'method.root.validateFields' }) },
        },
        request('post', 'return values;', { values: 'result.n1' }),
        status('n2'),
      ]),
    },
    [{ id: 'submit', event: 'onClick', flowId: 'login' }],
  ),
} satisfies BlockDefinition;
