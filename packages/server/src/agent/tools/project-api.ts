import { Type } from '@sinclair/typebox';
import type { ProjectApiDocument } from '@origamix/shared';
import { invalid } from '../../errors';
import type { AgentEngineTool } from '../model/agent-engine';
import { assertInput, strictObject } from './read-context';

export type ReadCatalog = (id: string) => Promise<ProjectApiDocument>;
export const summarizeApi = (doc: ProjectApiDocument) =>
  doc.services.map(({ name, serviceId }) => {
    const operations = doc.operations.filter((o) => o.serviceId === serviceId);
    const modules = [...new Set(operations.flatMap((o) => o.tags))];
    return {
      name,
      serviceId,
      count: operations.length,
      modules: modules.slice(0, 10).map((m) => m.slice(0, 40)),
      moduleCount: modules.length,
    };
  });

// Schemas are untrusted. Exclude example values, defaults, vendor extensions and connection details.
const shape = (v: unknown): unknown => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const obj = v as Record<string, unknown>;
  const properties = obj.properties;
  return {
    type: obj.type,
    required: obj.required,
    format: obj.format,
    properties:
      properties && typeof properties === 'object'
        ? Object.fromEntries(Object.entries(properties).map(([key, item]) => [key, shape(item)]))
        : undefined,
    items: obj.items ? shape(obj.items) : undefined,
  };
};
const offset = Type.Optional(Type.Integer({ minimum: 0 }));
const search = strictObject({
  query: Type.String({ maxLength: 100 }),
  serviceId: Type.Optional(Type.String({ maxLength: 64 })),
  offset,
});
const contracts = strictObject({
  apiIds: Type.Array(Type.String({ minLength: 1, maxLength: 64 }), {
    minItems: 1,
    maxItems: 10,
    uniqueItems: true,
  }),
  offset,
});
export const projectApiTools = (doc: ProjectApiDocument): AgentEngineTool[] => [
  {
    name: 'search_project_apis',
    description:
      '按模块、服务、用途、路径或方法检索本项目接口。query 为空时浏览目录。只读，不执行请求。',
    parameters: search,
    execute: async (raw, signal) => {
      signal.throwIfAborted();
      const { query, serviceId, offset = 0 } = assertInput(search, raw);
      const terms = query.trim().toLowerCase().split(/\s+/);
      const names = new Map(doc.services.map((s) => [s.serviceId, s.name]));
      const matches = doc.operations.filter((o) => {
        const text = [
          o.apiId,
          o.serviceId,
          names.get(o.serviceId),
          o.name,
          o.method,
          o.operationId,
          o.path,
          ...o.tags,
        ]
          .join(' ')
          .toLowerCase();
        return (!serviceId || o.serviceId === serviceId) && terms.every((t) => text.includes(t));
      });
      const data = matches
        .slice(offset, offset + 12)
        .map(({ apiId, serviceId, name, method, path }) => ({
          apiId,
          serviceId,
          name,
          method,
          path,
        }));
      return {
        data,
        total: matches.length,
        nextOffset: offset + data.length < matches.length ? offset + data.length : null,
      };
    },
  },
  {
    name: 'get_project_api_contracts',
    description:
      '按 apiIds 批量读接口契约和响应策略，最多 10 项。按 nextOffset 续读。缺少接口时向用户说明缺口，不虚构请求。',
    parameters: contracts,
    execute: async (raw, signal) => {
      signal.throwIfAborted();
      const { apiIds, offset = 0 } = assertInput(contracts, raw);
      const data = apiIds.map((apiId) => {
        const op = doc.operations.find((o) => o.apiId === apiId);
        if (!op) return { apiId, missing: true };
        const service = doc.services.find((s) => s.serviceId === op.serviceId);
        return {
          apiId,
          method: op.method,
          path: op.path,
          name: op.name,
          request: shape(op.requestSchema),
          response: shape(op.responseSchema),
          responsePolicy: service?.responsePolicy,
        };
      });
      const text = JSON.stringify(data);
      if (offset > text.length) throw invalid('接口契约偏移量无效');
      if (!offset && text.length <= 12000) return { complete: true, data };
      const end = Math.min(offset + 12000, text.length);
      return {
        complete: false,
        offset,
        json: text.slice(offset, end),
        nextOffset: end === text.length ? null : end,
      };
    },
  },
];
