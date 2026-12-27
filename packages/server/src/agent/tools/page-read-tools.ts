import { compactMaterial } from './material-payload';
import { Type } from '@sinclair/typebox';
import type { AgentEngineTool } from '../model/agent-engine';
import { assertInput, strictObject, type ReadContext } from './read-context';
import { getAgentElementLabel, type OrigamixPageSchema } from '@origamix/shared';
import { notFound } from '../../errors';
import { applicationSummary } from './application-summary';
import { boundedResult, compactValue, MAX_PROP_KEYS, type JsonObject } from './read-result';

const PageScopeInputSchema = strictObject({});
const SchemaFragmentInputSchema = strictObject({
  elementId: Type.String({ pattern: '^[A-Za-z][A-Za-z0-9_-]*$' }),
  depth: Type.Optional(Type.Integer({ minimum: 0, maximum: 4 })),
  maxElements: Type.Optional(Type.Integer({ minimum: 1, maximum: 40 })),
});
const elementSummary = (
  schema: OrigamixPageSchema,
  elementId: string,
  title: string | undefined,
): JsonObject => {
  const element = schema.elements[elementId]!;
  return {
    id: elementId,
    label: getAgentElementLabel(elementId, element, title),
    type: element.type,
    props: compactValue(compactMaterial(element).props),
    childIds: schema.layout.structure[elementId] ?? [],
  };
};

export const createPageReadTools = ({ scope, load, cached }: ReadContext): AgentEngineTool[] => [
  {
    name: 'get_page_context',
    description: '读取当前页面的精简上下文、Revision 和物料使用统计。',
    parameters: PageScopeInputSchema,
    execute: async (raw, signal) => {
      signal.throwIfAborted();
      assertInput(PageScopeInputSchema, raw);
      return cached('page-context', async () => {
        const { schema, revisionId, manifest, materials } = await load(signal);
        const page = manifest.pages.find(({ pageId }) => pageId === scope.pageId);
        const materialTypes = Object.values(schema.elements).map(({ type }) => type);
        return boundedResult({
          projectId: scope.projectId,
          pageId: scope.pageId,
          page: page ? { id: page.pageId, name: page.name, slug: page.slug } : undefined,
          revisionId,
          workspaceVersion: scope.workspaceVersion?.(),
          schemaVersion: schema.extensions.origamix.schemaVersion,
          rootElementId: schema.layout.root,
          application: applicationSummary(manifest.application),
          elementCount: Object.keys(schema.elements).length,
          materialTypes: [...new Set(materialTypes)].sort(),
          materialSet: materials.manifest.materialSet,
        });
      });
    },
  },
  {
    name: 'get_schema_outline',
    description: '读取当前页面元素树的精简轮廓，不返回完整 props。',
    parameters: PageScopeInputSchema,
    execute: async (raw, signal) => {
      signal.throwIfAborted();
      assertInput(PageScopeInputSchema, raw);
      return cached('schema-outline', async () => {
        const { schema, revisionId, byType } = await load(signal);
        const maxElements = 120;
        const seen = new Set<string>();
        const nodes: JsonObject[] = [];
        const visit = (id: string, depth: number): void => {
          if (seen.has(id) || nodes.length >= maxElements) return;
          const element = schema.elements[id];
          if (!element) return;
          seen.add(id);
          nodes.push({
            id,
            label: getAgentElementLabel(id, element, byType.get(element.type)?.title),
            type: element.type,
            depth,
            propKeys: Object.keys(element.props).slice(0, MAX_PROP_KEYS),
          });
          for (const child of schema.layout.structure[id] ?? []) visit(child, depth + 1);
        };
        visit(schema.layout.root, 0);
        return boundedResult({
          revisionId,
          workspaceVersion: scope.workspaceVersion?.(),
          rootElementId: schema.layout.root,
          nodes,
          truncated: seen.size < Object.keys(schema.elements).length,
          totalElements: Object.keys(schema.elements).length,
        });
      });
    },
  },
  {
    name: 'get_schema_fragment',
    description: '按元素 ID 读取当前页面的一段 Schema；只能读取属于当前页面的元素。',
    parameters: SchemaFragmentInputSchema,
    execute: async (raw, signal) => {
      signal.throwIfAborted();
      const input = assertInput(SchemaFragmentInputSchema, raw);
      const depth = input.depth ?? 1;
      const maxElements = input.maxElements ?? 20;
      return cached(`fragment:${input.elementId}:${depth}:${maxElements}`, async () => {
        const { schema, revisionId, byType } = await load(signal);
        if (!schema.elements[input.elementId]) throw notFound('元素不存在或不属于当前页面');
        const elements: JsonObject[] = [];
        const seen = new Set<string>();
        let truncated = false;
        const visit = (id: string, currentDepth: number): void => {
          if (seen.has(id)) return;
          if (elements.length >= maxElements || currentDepth > depth) {
            truncated = true;
            return;
          }
          seen.add(id);
          elements.push(elementSummary(schema, id, byType.get(schema.elements[id]!.type)?.title));
          for (const child of schema.layout.structure[id] ?? []) visit(child, currentDepth + 1);
        };
        visit(input.elementId, 0);
        return boundedResult({
          revisionId,
          workspaceVersion: scope.workspaceVersion?.(),
          requestedElementId: input.elementId,
          elements,
          truncated,
        });
      });
    },
  },
];
