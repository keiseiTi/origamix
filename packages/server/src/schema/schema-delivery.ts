import type { OrigamixPageSchema } from '@origamix/shared';
import type { SchemaPageRef } from './schema-contracts';
import { invalid } from '../errors';
import { validateWritableSchema } from './validation/schema-validation';

export const validateDelivery = async (page: SchemaPageRef, schema: OrigamixPageSchema) => {
  await validateWritableSchema(page, schema, new Set(Object.keys(schema.flows)), undefined, true);
  for (const [flowId, flow] of Object.entries(schema.flows)) {
    for (const node of Object.values(flow.nodes)) {
      const contract = node.props.apiContract;
      if (
        node.type === 'interfaceRequest' &&
        contract &&
        typeof contract === 'object' &&
        'mockJson' in contract
      )
        throw invalid(
          '流程 ' + flowId + ' 的节点 ' + node.id + ' 仍使用模拟数据，请先切换至真实接口',
        );
    }
  }
};
