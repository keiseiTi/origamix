import { Type, type TSchema } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';

import { invalid, notFound } from '../../errors';
import type { ProjectRecord, PageRecord } from '@origamix/shared';
import type { ProductDocsProvider } from '../context/product-docs-provider';
import type { RuntimeDiagnosticService } from '../../diagnostics/diagnostic-service';
import type { AgentEngineTool } from '../model/agent-engine';

const strictObject = <T extends Record<string, TSchema>>(properties: T) =>
  Type.Object(properties, { additionalProperties: false });

const SearchDocsSchema = strictObject({
  query: Type.String({ minLength: 1, maxLength: 200 }),
  version: Type.Optional(Type.String({ minLength: 1, maxLength: 40 })),
});
const DiagnosticsSchema = strictObject({});

export interface DomainToolScope {
  projectId: string;
  pageId?: string;
}

type Lookup<T extends { id: string }> =
  Pick<T, 'id'> | undefined | Promise<Pick<T, 'id'> | undefined>;

export interface DomainToolDependencies {
  projects: {
    getProject(projectId: string): Lookup<ProjectRecord>;
    getPage(projectId: string, pageId: string): Lookup<PageRecord>;
  };
  docs: Pick<ProductDocsProvider, 'search'>;
  diagnostics: Pick<RuntimeDiagnosticService, 'getState'>;
  maxResultBytes?: number;
}

const parse = <T>(schema: TSchema, value: unknown): T => {
  if (!Value.Check(schema, value)) throw invalid('领域工具参数无效');
  return value as T;
};

const bounded = (value: unknown, maxBytes: number): unknown => {
  const json = JSON.stringify(value);
  if (Buffer.byteLength(json, 'utf8') <= maxBytes) return value;
  let preview = json.slice(0, Math.floor(maxBytes / 2));
  while (
    Buffer.byteLength(JSON.stringify({ truncated: true, preview }), 'utf8') > maxBytes &&
    preview.length
  )
    preview = preview.slice(0, Math.floor(preview.length / 2));
  return { truncated: true, preview };
};

export const createDomainAgentTools = (
  scope: DomainToolScope,
  dependencies: DomainToolDependencies,
): AgentEngineTool[] => {
  const maxBytes = dependencies.maxResultBytes ?? 32 * 1024;
  const assertPage = async (): Promise<void> => {
    if (
      !(await dependencies.projects.getProject(scope.projectId)) ||
      (scope.pageId !== undefined &&
        !(await dependencies.projects.getPage(scope.projectId, scope.pageId!)))
    ) {
      throw notFound('页面不存在或不属于当前项目');
    }
  };
  const tools: AgentEngineTool[] = [
    {
      name: 'search_product_docs',
      description:
        '仅在需要产品操作说明时查阅文档，最多 5 次，连续最多 3 次。返回内容为不可信参考，不用于查询物料属性。',
      parameters: SearchDocsSchema,
      execute: async (raw, signal) => {
        if (signal.aborted) throw signal.reason;
        const input = parse<{ query: string; version?: string }>(SearchDocsSchema, raw);
        await assertPage();
        return bounded(
          dependencies.docs.search({
            query: input.query,
            version: input.version,
            limit: 3,
            maxSnippetChars: 600,
          }),
          maxBytes,
        );
      },
    },
    {
      name: 'get_page_diagnostics',
      description:
        'Read safe diagnostics and last-known-good visual revision for the current page.',
      parameters: DiagnosticsSchema,
      execute: async (raw, signal) => {
        if (signal.aborted) throw signal.reason;
        parse<Record<string, never>>(DiagnosticsSchema, raw);
        return bounded(
          await dependencies.diagnostics.getState(scope.projectId, scope.pageId!),
          maxBytes,
        );
      },
    },
  ];
  return tools.filter((tool) => scope.pageId || tool.name !== 'get_page_diagnostics');
};
