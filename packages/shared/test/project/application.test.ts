import { expect, it } from 'vitest';
import { applicationAccess } from '@/project/application-pages';
import { applicationIssue, defaultApplicationConfig } from '@/project/application';
import { initializationDocument } from '@/project/initialization';

it('guards page identities independently of the path and router mode', () => {
  const { auth } = defaultApplicationConfig();
  const shell = { loginPageId: 'page_login', homePageId: 'page_home' };
  expect(applicationAccess(auth, shell, 'page_home', false)).toBe('allow');
  auth.enabled = true;
  auth.publicPageIds = ['page_help'];
  expect(applicationAccess(auth, shell, 'page_help', false)).toBe('allow');
  expect(applicationAccess(auth, shell, 'page_login', false)).toBe('allow');
  expect(applicationAccess(auth, shell, 'page_home', false)).toBe('login');
  expect(applicationAccess(auth, shell, 'page_login', true)).toBe('home');
  expect(applicationAccess(auth, shell, 'page_home', true)).toBe('allow');
  expect(applicationAccess(auth, {}, 'page_home', false)).toBe('misconfigured');
  expect(applicationIssue({ ...defaultApplicationConfig(), auth }, undefined, {})).toContain(
    '登录页',
  );
});
it('rejects page actions, page state, future results and undeclared app variables', () => {
  const config = defaultApplicationConfig();
  const flow = initializationDocument().flows.onInit!;
  config.onInit = { flow };
  flow.nodes.start!.next = ['action'];
  const action = (flow.nodes.action = {
    type: 'navigatePage',
    id: 'action',
    prev: ['start'],
    next: [],
    props: { pageId: 'page_home' } as Record<string, unknown>,
  });
  expect(applicationIssue(config)).toContain('类型');
  action.type = 'setGlobalVariable';
  const setter = { scope: 'app', name: 'user', value: { type: 'contextValue', value: 'app.user' } };
  action.props = { setters: [setter] };
  expect(applicationIssue(config)).toContain('已声明');
  config.variables = [{ name: 'user', type: 'object', defaultValue: 'null' }];
  expect(applicationIssue(config)).toBeNull();
  for (const value of [
    'event.payload',
    'global.x',
    'state.btn.value',
    'result.action',
    'result.unknown',
    'app.unknown',
  ]) {
    setter.value.value = value;
    expect(applicationIssue(config)).toContain('参数');
  }
  setter.value.value = 'app.user';
  setter.scope = 'page';
  expect(applicationIssue(config)).toContain('已声明');
});
