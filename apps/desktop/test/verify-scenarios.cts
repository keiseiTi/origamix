/* eslint-disable @typescript-eslint/no-require-imports -- Electron runs these fixtures through tsx/cjs. */
import type { WebContents } from 'electron';
const { waitFor } = require('./preview-isolation.cts') as typeof import('./preview-isolation.cts');

const verifyScenarios = async (contents: WebContents, projectId: string, pageId: string) => {
  const run = (code: string) => contents.executeJavaScript(code);
  const versions = () =>
    run(`(async()=>{
    const read=async path=>{
      const response=await fetch('/api/v1/pages/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(${JSON.stringify({ projectId, pageId })})});
      const {success,data}=await response.json();
      if(!success)throw new Error('读取页面版本失败');
      return data;
    };
    const {workingHash,workingVersion}=await read('working-state/get');
    return JSON.stringify([workingHash,workingVersion,await read('revisions/list')]);
  })()`);
  const click = (label: string) =>
    waitFor(() =>
      run(`(()=>{
    const button=[...document.querySelectorAll('button')].find(b=>b.getClientRects().length && (b.textContent.trim()===${JSON.stringify(label)}||b.getAttribute('aria-label')===${JSON.stringify(label)}));
    if(!button||button.disabled)return false;
    button.click();
    return true;
  })()`),
    );
  const before = await versions();
  await waitFor(() =>
    run(`(()=>{
    const select=document.querySelector('[aria-label="GET /patients 场景"]');
    const item=select&&[...select.options].find(o=>o.textContent==='隔离样例');
    if(!item)return false;
    select.value=item.value;
    select.dispatchEvent(new Event('change',{bubbles:true}));
    return true;
  })()`),
  );
  await click('开始预览');
  const frame = await waitFor(() =>
    contents.mainFrame.frames.find((f) => f.url.includes('preview.html')),
  );
  await waitFor(() =>
    frame.executeJavaScript(`(()=>{
    const button=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='查询患者');
    if(!button)return false;
    button.click();
    return true;
  })()`),
  );
  await waitFor(() => frame.executeJavaScript("document.body.innerText.includes('SCENE_ONLY_05')"));
  await click('切换请求模式');
  await click('真实请求');
  await click('确认真实联调');
  await waitFor(() =>
    run("document.querySelector('[aria-label=切换请求模式]')?.textContent==='真实请求'"),
  );
  if (before !== (await versions())) throw new Error('切换场景修改了 Working 或 Revision');
  console.info('Scenario preview, session replacement and unchanged Working + revisions passed');
};
export = { verifyScenarios };
