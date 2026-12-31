import { Type } from '@sinclair/typebox';
import type { ProjectCalls, agentBindings } from '../../api-center/execution';
import { invalid } from '../../errors';
import type { AgentEngineTool } from '../model/agent-engine';
import { assertInput, strictObject } from './tool-input';

export type ReadInstalledApi = (id: string) => Promise<ProjectCalls | undefined>;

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
type AgentApi = Awaited<ReturnType<typeof agentBindings>>;
export const projectApiTools = (doc: AgentApi): AgentEngineTool[] => [
  {
    name: 'search_project_apis',
    description: '按服务、用途、路径或方法检索本项目接口。query 为空时浏览目录。只读，不执行请求。',
    parameters: search,
    execute: async (raw, signal) => {
      signal.throwIfAborted();
      const { query, serviceId, offset = 0 } = assertInput(search, raw);
      const terms = query.trim().toLowerCase().split(/\s+/);
      const names = new Map(doc.services.map((s) => [s.serviceId, s.name]));
      const matches = doc.operations.filter((o) => {
        const text = [o.apiId, o.serviceId, names.get(o.serviceId), o.name, o.method, o.path]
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
      '按 apiIds 读取参数、正文和已提取的响应分支字段，最多 10 项。按 nextOffset 续读。缺少接口时向用户说明缺口，不虚构请求。',
    parameters: contracts,
    execute: async (raw, signal) => {
      signal.throwIfAborted();
      const { apiIds, offset = 0 } = assertInput(contracts, raw);
      const data = apiIds.map((apiId) => {
        const op = doc.operations.find((o) => o.apiId === apiId);
        if (!op)
          return { apiId, missing: true, action: '请用户确认缺失的接口并在 API 中心关联后重试' };
        const { method, path, name, parameters, bodies, responses, capabilities } = op;
        return {
          apiId,
          method,
          path,
          name,
          parameters,
          bodies,
          responses,
          execute: capabilities.execute,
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
