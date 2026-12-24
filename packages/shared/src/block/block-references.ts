import { isHyperValue } from '../flow/hyper-value.ts';
import type { OrigamixPageSchema } from '../page/page-schema.ts';

export const createBlockReferences = (
  elements: Map<string, string>,
  variables: Map<string, string>,
) => {
  const context = (reference: string, nodes: Map<string, string>) => {
    const [kind, name, ...path] = reference.split('.');
    const map =
      kind === 'state' || kind === 'method'
        ? elements
        : kind === 'result'
          ? nodes
          : kind === 'global'
            ? variables
            : null;
    if (!map) return reference;
    const mapped = map.get(name!);
    if (!mapped) throw new Error('模块上下文引用未声明');
    return [kind, mapped, ...path].join('.');
  };
  const rewrite = (value: unknown, nodes: Map<string, string>): unknown => {
    if (isHyperValue(value)) {
      if (value.type === 'contextValue') return { ...value, value: context(value.value, nodes) };
      if (value.type === 'function')
        return {
          ...value,
          value: {
            ...value.value,
            params: value.value.params.map((param) => ({
              ...param,
              value: context(param.value, nodes),
            })),
          },
        };
      return value;
    }
    if (Array.isArray(value)) return value.map((item) => rewrite(item, nodes));
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, rewrite(item, nodes)]),
      );
    return value;
  };
  const mapElement = (id: string) => {
    const mapped = elements.get(id);
    if (!mapped) throw new Error('模块引用了外部元素');
    return mapped;
  };
  return { mapElement, rewrite };
};

export const expandBlockFlows = (
  fragment: OrigamixPageSchema,
  flows: Map<string, string>,
  variables: Map<string, string>,
  fresh: () => string,
  { mapElement, rewrite }: ReturnType<typeof createBlockReferences>,
) => {
  return Object.fromEntries(
    Object.entries(fragment.flows).map(([id, flow]) => {
      const nodes = new Map(Object.keys(flow.nodes).map((nodeId) => [nodeId, fresh()]));
      const mapNode = (nodeId: string) => {
        const mapped = nodes.get(nodeId);
        if (!mapped) throw new Error('模块逻辑节点引用无效');
        return mapped;
      };
      return [
        flows.get(id)!,
        {
          startId: mapNode(flow.startId),
          nodes: Object.fromEntries(
            Object.entries(flow.nodes).map(([nodeId, node]) => {
              const props = rewrite(node.props, nodes) as Record<string, unknown>;
              if (node.type === 'setElementProps' || node.type === 'emitElementAction')
                props.setters = (props.setters as Record<string, unknown>[]).map((setter) => ({
                  ...setter,
                  elementId: mapElement(String(setter.elementId)),
                }));
              if (node.type === 'visibleElement')
                props.elementIds = (props.elementIds as string[]).map(mapElement);
              if (node.type === 'openModalDrawer' || node.type === 'closeModalDrawer')
                props.elementId = mapElement(String(props.elementId));
              if (node.type === 'condition' && Array.isArray(props.condition))
                props.condition = (props.condition as { value: boolean; nextNode: string }[]).map(
                  (branch) => ({ ...branch, nextNode: mapNode(branch.nextNode) }),
                );
              if (node.type === 'setGlobalVariable')
                props.setters = (props.setters as Record<string, unknown>[]).map((setter) => {
                  if (setter.scope === 'app') return setter;
                  const name = variables.get(String(setter.name));
                  if (!name) throw new Error('模块变量引用无效');
                  return { ...setter, name };
                });
              return [
                mapNode(nodeId),
                {
                  ...node,
                  id: mapNode(nodeId),
                  prev: node.prev.map(mapNode),
                  next: node.next.map(mapNode),
                  props,
                },
              ];
            }),
          ),
        },
      ];
    }),
  );
};
