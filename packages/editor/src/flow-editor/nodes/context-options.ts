import { useProjectApi } from '../api-context';
import type { ProjectApiDocument } from '@origamix/shared';
import { asRecord } from './hyper-value-utils';
import { getElementLabel, getFlowNodeManifest } from '@origamix/shared';
import type { FlowEditorSession } from '../flow-editor-context';
import type { ContextSourceOption } from './context-source-select';
import { useMemo } from 'react';

const responseFields = (api: ProjectApiDocument | undefined, id: unknown, node: string) => {
  const op = api?.operations.find((o) => o.apiId === id);
  if (!op) return [];
  const policy = api?.services.find((s) => s.serviceId === op.serviceId)?.responsePolicy;
  let root = op.responseSchema;
  for (const part of policy?.dataPath?.split('.') ?? [])
    root = asRecord(asRecord(root?.properties)[part]);
  const fields: ContextSourceOption[] = [];
  const collect = (schema: unknown, path: string) => {
    for (const [key, child] of Object.entries(asRecord(asRecord(schema).properties))) {
      if (!key || key.includes('.') || ['__proto__', 'constructor', 'prototype'].includes(key))
        continue;
      const name = path ? path + '.' + key : key;
      fields.push({
        value: 'result.' + node + '.' + name,
        name: key,
        property: name,
        label: op.name + ' · ' + name + ' · ' + String(asRecord(child).type ?? '未声明'),
        tags: ['接口', op.name, name, node],
      });
      collect(child, name);
    }
  };
  collect(
    {
      properties: {
        ok: { type: 'boolean' },
        status: { type: 'number' },
        data: root,
        error: { type: 'string' },
      },
    },
    '',
  );
  return fields;
};

const contextOptions = ({
  schema,
  materials,
  catalog,
  pageNavigation,
  application,
  api,
}: Pick<
  FlowEditorSession,
  'schema' | 'materials' | 'catalog' | 'pageNavigation' | 'application'
> & { api?: ProjectApiDocument }): ContextSourceOption[] => {
  const byType = new Map(materials.map((item) => [item.type, item]));
  const manifests = new Map(catalog.map((item) => [item.type, item]));
  return Object.entries(schema.elements)
    .flatMap(([id, element]) => {
      const material = byType.get(element.type);
      const title = getElementLabel(id, element, String(material?.title ?? element.type));
      const manifest = manifests.get(element.type);
      const alias = typeof element.props?.alias === 'string' ? element.props.alias.trim() : '';
      const elementTags = [
        ...(alias ? [alias] : []),
        String(material?.title ?? element.type),
        '元素',
      ];
      const fieldLabels = new Map(
        (material?.editorConfig?.panels ?? []).flatMap((panel) =>
          (panel.configs ?? []).map((field) => [field.field, field.label] as const),
        ),
      );
      const names = new Set([...(manifest?.context.variables ?? []).map((item) => item.name)]);
      return [
        ...[...names].map((name) => ({
          value: `state.${id}.${name}`,
          name,
          label: `${title} · ${String(fieldLabels.get(name) || material?.contextConfig?.variables?.find((field) => field.name === name)?.description || name)}（${name}）`,
          property: String(
            fieldLabels.get(name) ||
              material?.contextConfig?.variables?.find((field) => field.name === name)
                ?.description ||
              name,
          ),
          tags: elementTags,
        })),
        ...(material?.contextConfig?.actions ?? []).map((item) => ({
          value: `method.${id}.${item.name}`,
          name: item.name,
          label: `${title} · 方法 ${item.description || item.name}`,
          property: item.description || item.name,
          tags: elementTags,
        })),
      ];
    })
    .concat(
      application
        ? []
        : [
            {
              value: 'event.payload',
              name: 'payload',
              label: '当前事件 · 业务参数',
              property: '业务参数',
              tags: ['事件'],
            },
          ],
      (pageNavigation?.appVariables ?? []).map((item) => ({
        value: 'app.' + item.name,
        name: item.name,
        label: '应用变量 · ' + item.name,
        property: item.name,
        tags: ['应用变量', item.type],
      })),
      (schema.context?.globalVariables ?? []).map((item) => ({
        value: `global.${item.name}`,
        name: item.name,
        label: `全局变量 · ${item.name}`,
        property: item.name,
        tags: ['全局变量'],
      })),
      Object.values(schema.flows ?? {}).flatMap((flow) =>
        Object.values(flow.nodes)
          .filter((node) => node.type !== 'start')
          .flatMap((node) => [
            {
              value: `result.${node.id}`,
              name: 'result',
              label: `节点结果 · ${String(node.props.title || getFlowNodeManifest(node.type)?.title || '流程节点')}`,
              property: '返回结果',
              tags: [
                ...(typeof node.props.title === 'string' && node.props.title.trim()
                  ? [node.props.title]
                  : []),
                getFlowNodeManifest(node.type)?.title || '流程节点',
                node.type === 'interfaceRequest' ? '接口' : '节点',
              ],
            },
            ...responseFields(api, node.props.apiId, node.id),
          ]),
      ),
    );
};
export const useContextOptions = (
  { schema, materials, catalog, pageNavigation, application }: FlowEditorSession,
  enabled: boolean,
) => {
  const api = useProjectApi();
  return useMemo(
    () =>
      enabled
        ? contextOptions({ api, schema, materials, catalog, pageNavigation, application })
        : [],
    [api, enabled, schema, materials, catalog, pageNavigation, application],
  );
};
