/* eslint-disable @typescript-eslint/no-require-imports -- Electron loads this fixture through tsx/cjs. */
import type { BrowserWindow } from 'electron';
const { waitFor } = require('./preview-isolation.cts') as typeof import('./preview-isolation.cts');

const verifyRequestEditor = async (window: BrowserWindow) => {
  window.setSize(1560, 900);
  const contents = window.webContents;
  const run = (expression: string) => contents.executeJavaScript(expression);
  const click = (expression: string) =>
    waitFor(() =>
      run(`(() => {
    const item=${expression};
    if (!item || item.disabled || !item.getClientRects().length) return false;
    item.click();
    return true;
  })()`),
    );
  const selectRequest = async () => {
    // Undo remounts the graph and recenters the viewport. Wait for the actual hit target.
    let previous: { x: number; y: number } | undefined;
    const point = await waitFor(async () => {
      const current = await run(`(() => {
      const node=[...document.querySelectorAll('.flow-canvas foreignObject')].find(el=>el.textContent.includes('接口请求'));
      if (!node) return;
      const {x,y,width,height}=node.getBoundingClientRect();
      const point={x:Math.round(x+width/2),y:Math.round(y+height/2)};
      if (!node.contains(document.elementFromPoint(point.x,point.y))) return;
      return point;
    })()`);
      const stable = current && previous && current.x === previous.x && current.y === previous.y;
      previous = current;
      return stable ? current : undefined;
    });
    for (const type of ['mouseDown', 'mouseUp'] as const)
      contents.sendInputEvent({ type, ...point, button: 'left', clickCount: 1 });
    await waitFor(() =>
      run(`(()=>{
      const panel=document.querySelector('[aria-label="流程节点配置"]');
      return panel?.innerText.includes('/patients') && panel.innerText.includes('query.page') && !panel.querySelector('[role=alert]');
    })()`),
    );
  };
  const changeSource = async (action: string) => {
    await click(`document.querySelector('[aria-label="请求来源"]')`);
    await click(
      `[...document.querySelectorAll('[role=option]')].find(el=>el.textContent.includes('自定义 HTTP 请求'))`,
    );
    await click(
      `[...document.querySelectorAll('[aria-label="流程节点配置"] button')].find(el=>el.textContent.trim()===${JSON.stringify(action)})`,
    );
  };
  try {
    await click(`document.querySelector('button[aria-label="逻辑"]')`);
    await click(
      `document.querySelectorAll('[aria-label="页面事件树"] [title="已配置"]')[1]?.closest('button')`,
    );
    await selectRequest();
    await changeSource('取消');
    await waitFor(() =>
      run(`document.querySelector('[aria-label="请求来源"]')?.textContent.includes('/patients')`),
    );
    await changeSource('确认切换');
    await waitFor(() =>
      run(
        `document.querySelector('[aria-label="请求来源"]')?.textContent.includes('自定义 HTTP 请求')`,
      ),
    );
    await click(`document.querySelector('[aria-label="撤销流程修改"]')`);
    await waitFor(() =>
      run(`document.querySelector('[aria-label="重做流程修改"]:enabled')!==null`),
    );
    await selectRequest();
    await click(`document.querySelector('button[aria-label="视图"]')`);
  } catch (cause) {
    const state = await run(
      `document.querySelector('[aria-label="逻辑编辑器"]')?.innerText.slice(-560)`,
    );
    throw new Error('接口节点切换验收失败 ' + state, { cause });
  }
};
export = { verifyRequestEditor };
