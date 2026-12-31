/* eslint-disable @typescript-eslint/no-require-imports -- Electron loads this fixture through tsx/cjs. */
import type { BrowserWindow } from 'electron';
const { waitFor } = require('./preview-isolation.cts') as typeof import('./preview-isolation.cts');

const verifyApiLibrary = async (window: BrowserWindow, projectId: string, baseUrl: string) => {
  const contents = window.webContents;
  const run = (expression: string) => contents.executeJavaScript(expression);
  const click = async (text: string) => {
    try {
      await waitFor(() =>
        run(`(() => {
        const button=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)} && !b.matches(':disabled') && b.getClientRects().length);
        if (!button) return false;
        button.click();
        return true;
      })()`),
      );
    } catch {
      throw new Error('API 中心未显示可用操作 ' + text);
    }
  };
  const fill = async (selector: string, value: string) =>
    waitFor(() =>
      run(`(() => {
    const field=document.querySelector(${JSON.stringify(selector)});
    if(!field || field.matches(':disabled')) return false;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field),'value').set.call(field,${JSON.stringify(value)});
    field.dispatchEvent(new Event(field.tagName==='SELECT'?'change':'input',{bubbles:true}));
    return true;
  })()`),
    );
  const [width, height] = window.getSize();
  await window.loadURL(new URL('/api-center', contents.getURL()).href);
  await fill('[aria-label="API 项目名称"]', '患者服务');
  await run(`document.querySelector('[aria-label="创建 API 项目"]').click()`);
  const spec = {
    openapi: '3.2.1',
    info: { title: '分页', version: '1' },
    paths: {
      '/patients': {
        get: {
          parameters: [{ name: 'page', in: 'query', required: true, schema: { type: 'integer' } }],
          responses: {
            '200': {
              description: '分页',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: {
                        type: 'object',
                        properties: { records: { type: 'array' }, total: { type: 'integer' } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  };
  await fill('#api-text', JSON.stringify(spec));
  await click('预览导入');
  await click('确认导入');
  await waitFor(() => run(`Boolean(document.querySelector('main input[type=checkbox]'))`));
  await fill('#target-project', projectId);
  await run(`document.querySelector('main input[type=checkbox]').click()`);
  await fill('input[placeholder="/api"]', baseUrl);
  await fill('input[placeholder="/data"]', '/data');
  await fill('input[placeholder="/code"]', '/code');
  await click('预览关联（1）');
  await click('确认关联');
  await waitFor(() =>
    run(
      `document.querySelector('#target-project')?.closest('main')?.innerText.includes('来源修订 2')`,
    ),
  );
  await run(`document.querySelector('[aria-label="临时调试参数"]').closest('details').open=true`);
  const debug = async (page: number, expected: Record<string, unknown>) => {
    await fill('[aria-label="临时调试参数"]', JSON.stringify({ query: { page } }));
    await click('发送真实请求');
    if (page === 5) await click('取消请求');
    await waitFor(() =>
      run(`(() => {
      const text=document.querySelector('details pre[role=status]')?.textContent;
      if(!text) return false;
      const result=JSON.parse(text);
      return Object.entries(${JSON.stringify(expected)}).every(([key,value])=>result[key]===value);
    })()`),
    );
  };
  await debug(3, { ok: false, status: 200, kind: 'business' });
  await debug(4, { ok: true, status: 204, data: null });
  await debug(5, { ok: false, status: 0, kind: 'cancelled' });
  for (const dark of [false, true]) {
    window.setSize(dark ? 410 : 1050, 760);
    await run(`document.documentElement.classList.toggle('dark',${dark})`);
    await waitFor(() =>
      run(
        `innerWidth ${dark ? '<500' : '>900'} && document.querySelector('#target-project')?.closest('main').scrollWidth<=document.querySelector('#target-project')?.closest('main').clientWidth`,
      ),
    );
  }
  await click('解除关联');
  await click('确认解除关联');
  await waitFor(() =>
    run(
      `document.querySelector('#target-project')?.closest('main')?.innerText.includes('独立副本') && document.querySelector('#target-project')?.closest('main')?.innerText.includes('/patients')`,
    ),
  );
  window.setSize(width, height);
};
export = { verifyApiLibrary };
