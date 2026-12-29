import type { OrigamixPageSchema } from '@origamix/shared';
import { referencesVariable } from './variable-references';

export type ReferenceTarget = { pageId: string } | { variables: ReadonlySet<string> };
export const inspectApiNodes = (
  nodes: Record<string, { type: string; props: object }>,
  source: string,
  visit: (apiId: string, location: string) => void,
) => {
  for (const [nodeId, node] of Object.entries(nodes)) {
    if (
      node.type === 'interfaceRequest' &&
      'apiId' in node.props &&
      typeof node.props.apiId === 'string'
    )
      visit(node.props.apiId, source + ' / 节点 ' + nodeId);
  }
};

export const findFlowReference = (
  schema: OrigamixPageSchema,
  source: string,
  target: ReferenceTarget,
) => {
  for (const [flowId, flow] of Object.entries(schema.flows)) {
    for (const [nodeId, node] of Object.entries(flow.nodes)) {
      if (
        'pageId' in target
          ? node.type === 'navigatePage' && node.props.pageId === target.pageId
          : referencesVariable(node.props, target.variables)
      )
        return source + ' 的流程 ' + flowId + '（节点 ' + nodeId + '）';
    }
  }
};
