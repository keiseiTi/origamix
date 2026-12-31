/* eslint-disable @typescript-eslint/no-require-imports -- Electron uses the CJS fixture loader. */
import type { ApiSnapshot } from '@origamix/shared';
import type { WebFrameMain } from 'electron';
const { waitFor } = require('./preview-isolation.cts') as typeof import('./preview-isolation.cts');

// Executed in the authenticated workbench, using the same Working operations as the editor.
const bindPatients = async (frame: WebFrameMain, projectId: string, pageId: string) => {
  const request = <T,>(path: string, body: object) =>
    frame.executeJavaScript(`(async()=>{
  const response=await fetch('/api/v1'+${JSON.stringify(path)}, {
    method:'POST',headers:{'Content-Type':'application/json'},body:${JSON.stringify(JSON.stringify(body))}
  });
  const result=await response.json();
  if(!result.success)throw new Error(result.message);
  return result.data;
 })()`) as Promise<T>;
  const scope = { projectId, pageId };
  const { services } = await request<ApiSnapshot>('/projects/api/installed', { projectId });
  const success = services[0]!.responsePolicy.success;
  if (success?.path !== '/code' || success.values[0] !== 0)
    throw new Error('Expected a numeric success code, received ' + typeof success?.values[0]);
  const { apiId } = services[0]!.operations[0]!;
  const { workingVersion, schema } = await request<{
    workingVersion: number;
    schema: { layout: { root: string } };
  }>('/pages/working-state/get', scope);
  const context = (value: string) => ({ type: 'contextValue', value });
  const current = 'state.table_patients.pagination.current';
  const table = 'table_patients';
  const operations = [
    {
      operation: 'addElement',
      elementId: 'query',
      parentId: schema.layout.root,
      element: { type: 'button', props: { text: '查询患者' } },
    },
    {
      operation: 'addElement',
      elementId: table,
      parentId: schema.layout.root,
      element: {
        type: 'table',
        props: {
          rowKey: 'id',
          columns: [{ title: '姓名', dataIndex: 'name' }],
          paginationMode: 'remote',
          pagination: { current: 1, pageSize: 1, total: 0 },
        },
      },
    },
    {
      operation: 'addFlow',
      flowId: 'patients',
      flow: {
        startId: 'start',
        nodes: {
          start: { id: 'start', type: 'start', props: {}, prev: [], next: ['list'] },
          list: {
            id: 'list',
            type: 'interfaceRequest',
            props: { apiId, queryParams: { page: context(current) } },
            prev: ['start'],
            next: ['success'],
          },
          success: {
            id: 'success',
            type: 'condition',
            prev: ['list'],
            next: ['show', 'failed'],
            props: {
              judgment: context('result.list.ok'),
              condition: [
                { value: true, nextNode: 'show' },
                { value: false, nextNode: 'failed' },
              ],
            },
          },
          failed: {
            id: 'failed',
            type: 'setElementProps',
            prev: ['success'],
            next: [],
            props: {
              setters: [
                { elementId: 'query', propName: 'text', value: context('result.list.error') },
              ],
            },
          },
          show: {
            id: 'show',
            type: 'setElementProps',
            prev: ['success'],
            next: [],
            props: {
              setters: [
                {
                  elementId: table,
                  propName: 'dataSource',
                  value: context('result.list.data.records'),
                },
                {
                  elementId: table,
                  propName: 'pagination',
                  value: {
                    type: 'function',
                    value: {
                      params: [
                        { name: 'current', value: current },
                        { name: 'total', value: 'result.list.data.total' },
                      ],
                      body: 'return {current,total,pageSize:1};',
                    },
                  },
                },
              ],
            },
          },
        },
      },
    },
    {
      operation: 'setElementEventBinding',
      elementId: 'query',
      event: 'onClick',
      flowId: 'patients',
    },
    {
      operation: 'setElementEventBinding',
      elementId: table,
      event: 'onChange',
      flowId: 'patients',
    },
  ];
  await request('/pages/working-operations/apply', {
    ...scope,
    baseWorkingVersion: workingVersion,
    operations,
  });
};

const verifyPatients = async (frame: WebFrameMain) => {
  const click = async (selector: string, label: string) =>
    waitFor(() =>
      frame.executeJavaScript(`(()=>{
    const item=[...document.querySelectorAll(${JSON.stringify(selector)})].find(item=>item.textContent.trim()===${JSON.stringify(label)});
    if(!item) return false;
    item.click();
    return true;
  })()`),
    );
  const row = (name: string) =>
    waitFor(() =>
      frame.executeJavaScript(
        `document.querySelector('table')?.textContent.includes(${JSON.stringify(name)})`,
      ),
    );
  try {
    await click('button', '查询患者');
    await row('样例甲');
    await waitFor(() =>
      frame.executeJavaScript(`(()=>{
      const page=document.querySelector('.ant-pagination-item-2');
      if(!page) return false;
      (page.querySelector('a,button')??page).click();
      return true;
    })()`),
    );
    await row('样例乙');
  } catch (error) {
    const state = await frame.executeJavaScript(
      `document.body.innerText.slice(0,180)+' '+document.querySelector('.ant-pagination')?.outerHTML.slice(0,1300)`,
    );
    throw new Error('患者分页未完成 ' + state, { cause: error });
  }
};
export = { bindPatients, verifyPatients };
