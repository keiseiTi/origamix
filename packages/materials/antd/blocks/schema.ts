import {
  SCHEMA_VERSION,
  type BlockDefinition,
  type PageFlow,
  type PageFlowNode,
} from '@origamix/shared';

export const fn = (body: string, params: Record<string, string> = {}) => ({
  type: 'function' as const,
  value: { body, params: Object.entries(params).map(([name, value]) => ({ name, value })) },
});

export const flow = (steps: { type: string; props: Record<string, unknown> }[]): PageFlow => {
  const all = [{ type: 'start', props: {} }, ...steps];
  return {
    startId: 'n0',
    nodes: Object.fromEntries(
      all.map((step, i): [string, PageFlowNode] => [
        `n${i}`,
        {
          id: `n${i}`,
          ...step,
          prev: i ? [`n${i - 1}`] : [],
          next: i < all.length - 1 ? [`n${i + 1}`] : [],
        },
      ]),
    ),
  };
};

export const request = (method: 'post' | 'get', body: string, params: Record<string, string>) => ({
  type: 'interfaceRequest',
  props: {
    url: { type: 'string', value: '' },
    method,
    headers: fn("return { 'Content-Type': 'application/json' };"),
    queryParams: fn(method === 'get' ? body : 'return {};', method === 'get' ? params : {}),
    bodyParams: fn(method === 'post' ? body : 'return null;', method === 'post' ? params : {}),
  },
});

export const shell = (
  elements: BlockDefinition['schema']['elements'],
  structure: Record<string, string[]>,
  flows: Record<string, PageFlow>,
  bindElements: BlockDefinition['schema']['bindElements'],
  root = 'root',
): BlockDefinition['schema'] => ({
  elements,
  layout: { root, structure },
  flows,
  bindElements,
  context: { globalVariables: [] },
  extensions: { origamix: { schemaVersion: SCHEMA_VERSION } },
});

export const endpoint = (flowIds: string[], nodeId: string) => [
  {
    name: 'endpoint',
    label: '接口地址（返回 JSON）',
    paths: flowIds.map((id) => ['flows', id, 'nodes', nodeId, 'props', 'url', 'value']),
  },
];

export const status = (nodeId: string) => ({
  type: 'setElementProps',
  props: {
    setters: [
      {
        elementId: 'status',
        propName: 'text',
        value: fn("return response.ok ? '请求成功' : (response.error || '请求失败，请重试');", {
          response: `result.${nodeId}`,
        }),
      },
    ],
  },
});

export const listInput = (fieldName: string, fieldLabel: string) => ({
  type: 'input',
  props: { fieldName, fieldLabel, placeholder: `请输入${fieldLabel}`, layoutWidth: 'fill' },
});

export const listSelect = (
  fieldName: string,
  fieldLabel: string,
  options: { label: string; value: string }[],
) => ({
  type: 'select',
  props: {
    fieldName,
    fieldLabel,
    options,
    allowClear: true,
    placeholder: `请选择${fieldLabel}`,
    layoutWidth: 'fill',
  },
});

export const basicForm = {
  type: 'form',
  props: { alias: '录入表单', layout: 'vertical', gridColumns: 'auto' },
};

export const contentSection = (alias: string) => ({
  type: 'container',
  props: { alias, heightConfig: 'auto', padding: 12, surface: 'content' },
});
