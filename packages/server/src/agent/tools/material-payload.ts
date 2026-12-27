import type { OrigamixPageSchema } from '@origamix/shared';
import type { AgentEngineTool } from '../model/agent-engine';
type Element = OrigamixPageSchema['elements'][string];
const packaged = (element: Element) => element.type === 'umd' || element.type === 'schemaReference';
export const compactMaterial = (element: Element): Element => {
  if (!packaged(element)) return element;
  const props = { ...element.props, bundle: '@installed' };
  if (element.type === 'umd') Object.assign(props, { css: '@installed' });
  return { ...element, props };
};
export const compactPage = (schema: OrigamixPageSchema) => ({
  ...schema,
  elements: Object.fromEntries(
    Object.entries(schema.elements).map(([id, e]) => [id, compactMaterial(e)]),
  ),
});

// Only reattach bytes from a server-prepared subtree in this Run. Normal version,
// allocation, operation-size and manifest checks still run on the expanded input.
export const materialPayloads = () => {
  const saved = new Map<string, Element>();
  return (tool: AgentEngineTool): AgentEngineTool => {
    if (tool.name === 'prepare_block')
      return {
        ...tool,
        description: tool.description + ' 保留 @installed 占位符，提交时服务端会还原对应源码。',
        execute: async (raw, signal) => {
          const result = await tool.execute(raw, signal);
          if (
            result &&
            typeof result === 'object' &&
            'operations' in result &&
            Array.isArray(result.operations)
          ) {
            for (const op of result.operations) {
              if (op.operation !== 'insertSubtree') continue;
              for (const [id, element] of Object.entries<Element>(op.elements)) {
                if (!packaged(element)) continue;
                saved.set(id, element);
                op.elements[id] = compactMaterial(element);
              }
            }
          }
          return result;
        },
      };
    if (
      !['apply_page_operations', 'validate_page_operations', 'complete_page_run'].includes(
        tool.name,
      )
    )
      return tool;
    return {
      ...tool,
      resolveInput: (raw) => {
        const input = tool.resolveInput ? tool.resolveInput(raw) : raw;
        if (
          !saved.size ||
          !input ||
          typeof input !== 'object' ||
          !('operations' in input) ||
          !Array.isArray(input.operations)
        )
          return input;
        const next = structuredClone(input);
        for (const op of next.operations as typeof input.operations) {
          if (op?.operation !== 'insertSubtree' || !op.elements) continue;
          for (const [id, e] of Object.entries<Element>(op.elements)) {
            const ref = saved.get(id);
            if (
              !ref ||
              e?.type !== ref.type ||
              e.props?.bundle !== '@installed' ||
              ref.props.materialName !== e.props.materialName ||
              ref.props.materialVersion !== e.props.materialVersion
            )
              continue;
            e.props.bundle = ref.props.bundle;
            if (e.type === 'umd' && e.props.css === '@installed') e.props.css = ref.props.css;
          }
        }
        return next;
      },
    };
  };
};
