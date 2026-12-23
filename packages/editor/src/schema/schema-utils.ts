import { isPageSchema, type OrigamixPageSchema as Schema, type PageFlow } from '@origamix/shared';
import { getParents, getDepth } from './element-tree';
import { removeElement } from './remove-element';
import { insertElement, moveElement, setElementProps } from './element-mutations';

const normalizeSchema = (candidate: Schema): Schema => {
  if (!isPageSchema(candidate)) throw new Error('页面 Schema 无效');
  return candidate;
};

export const SchemaUtils = {
  getParents,
  getDepth,
  insertElement,

  removeElement,
  moveElement,
  setElementProps,
  normalizeSchema,
  getElementById: (schema: Schema, id: string) => ({ id, ...schema.elements[id]! }),
  setEventFlow: (
    schema: Schema,
    id: string,
    event: string,
    flowId: string,
    flow: PageFlow,
  ): Schema => ({
    ...schema,
    flows: { ...schema.flows, [flowId]: flow },
    bindElements: [
      ...schema.bindElements.filter((binding) => binding.id !== id || binding.event !== event),
      { id, event, flowId },
    ],
  }),
  setFlowGraph: (schema: Schema, key: string, graph: unknown): Schema => ({
    ...schema,
    extensions: {
      ...schema.extensions,
      flowGraph: {
        ...(schema.extensions.flowGraph as Record<string, unknown> | undefined),
        [key]: graph,
      },
    },
  }),
};
