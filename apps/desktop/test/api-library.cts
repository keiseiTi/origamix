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
      const state = await run(
        "document.querySelector('#target-project')?.closest('main')?.innerText.slice(-360)",
      );
      throw new Error('API 中心未显示可用操作 ' + text + ' ' + state);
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
  await click('服务与环境');
  const draft = '[aria-label="契约草稿"]';
  await waitFor(() => run(`Boolean(document.querySelector('${draft}'))`));
  const settings = await run(`JSON.parse(document.querySelector('${draft}').value)`);
  settings.environments = [{ name: '联调', baseUrl }];
  settings.folders = Array.from({ length: 80 }, (_, i) => '门诊目录' + i);
  await fill(draft, JSON.stringify(settings));
  await click('预览修改');
  await click('确认修改');
  await waitFor(() => run("document.querySelector('[aria-label=筛选目录]')?.options.length===81"));
  await run(
    `document.querySelector('[aria-label="选择 GET /patients"]').nextElementSibling.focus()`,
  );
  contents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
  contents.sendInputEvent({ type: 'char', keyCode: '\r' });
  contents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
  await click('编辑');
  await fill(draft, '{');
  await click('预览修改');
  await waitFor(() => run("!!document.querySelector('main [role=alert]')"));
  await click('新建接口');
  await click('● GET /patients');
  await waitFor(() => run(`document.querySelector('${draft}')?.value==='{' `));
  await fill(draft, JSON.stringify(spec.paths['/patients'].get));
  await click('运行');
  await fill('[aria-label="临时请求输入"]', '{"query":{"page":3}}');
  await click('检查请求');
  await waitFor(() =>
    run("document.querySelector('main pre')?.innerText.includes('/patients?page=3')"),
  );
  await click('发送真实请求');
  await waitFor(() =>
    run("document.querySelector('main pre[role=status]')?.innerText.includes('elapsedMs')"),
  );
  await click('导出');
  await click('检查导出');
  await waitFor(() => run("document.body.innerText.includes('service-1-3.2.json')"));
  await click('接口');
  console.info(
    'Workbench keyboard, long directory, draft recovery, explicit debug and export passed',
  );
  await click('Mock 场景');
  await fill('[placeholder="例如 空列表"]', '隔离样例');
  await click('按模型生成');
  await fill(
    '[aria-label="响应正文"]',
    JSON.stringify({ code: 0, data: { records: [{ id: 1, name: 'SCENE_ONLY_05' }], total: 1 } }),
  );
  await click('保存场景');
  await waitFor(() =>
    run(
      `[...document.querySelectorAll('button')].some(item=>item.textContent.includes('隔离样例'))`,
    ),
  );
  contents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  contents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  await waitFor(() => run(`!document.querySelector('[aria-label="响应正文"]')`));
  await fill('#target-project', projectId);
  await run(`document.querySelector('main input[type=checkbox]').click()`);
  await fill('input[placeholder="/api"]', baseUrl);
  await fill('input[placeholder="/data"]', '/data');
  await fill('input[placeholder="/code"]', '/code');
  await click('预览关联（1）');
  await click('确认关联');
  await waitFor(() =>
    run(
      `document.querySelector('#target-project')?.closest('main')?.innerText.includes('来源修订 3')`,
    ),
  );
  await click('检查引用');
  await waitFor(() =>
    run(
      "document.querySelector('#target-project')?.closest('main')?.textContent.includes('处引用或待核对项')",
    ),
  );
  await click('检查更新');
  await click('审阅原位升级');
  await click('确认升级');
  await waitFor(() =>
    run(
      "document.querySelector('#target-project')?.closest('main')?.textContent.includes('已安装的服务 · 修订 2')",
    ),
  );
  console.info('Application references and upgrade review passed');
  await click('配置调试会话');
  await click('真实请求');
  await click('确认真实联调');
  await waitFor(() => run(`Boolean(document.querySelector('[aria-label="临时调试参数"]'))`));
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
  window.setSize(width, height);
};
export = { verifyApiLibrary };
