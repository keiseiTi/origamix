import type { OrigamixPageSchema } from '../page/page-schema.ts';
import { SCHEMA_VERSION } from '../version.ts';
import { Type, type Static } from '@sinclair/typebox';
import { PageFlowSchema, type PageFlow } from '../flow/flow-schema.ts';
import { isFlowNodeProps } from '../flow/flow-node-manifest.ts';
import { validateFlowSemantics } from '../flow/flow-validation.ts';
import { isHyperValue } from '../flow/hyper-value.ts';

export const InitializationSchema = Type.Object(
  {
    flow: PageFlowSchema,
    positions: Type.Optional(
      Type.Array(
        Type.Object(
          { id: Type.String(), x: Type.Number(), y: Type.Number() },
          { additionalProperties: false },
        ),
      ),
    ),
  },
  { additionalProperties: false },
);

export type Initialization = Static<typeof InitializationSchema>;

export const initializationNodeTypes = [
  'start',
  'interfaceRequest',
  'condition',
  'customJS',
  'setGlobalVariable',
] as const;

const isInitializationNode = (type: string): type is (typeof initializationNodeTypes)[number] =>
  initializationNodeTypes.some((value) => value === type);

const reachable = (flow: PageFlow, skip?: string) => {
  const seen = new Set<string>();
  const todo = [flow.startId];
  while (todo.length) {
    const id = todo.pop()!;
    if (id === skip || seen.has(id)) continue;
    seen.add(id);
    todo.push(...flow.nodes[id]!.next);
  }
  return seen;
};

export const initializationIssue = (
  { flow }: Initialization,
  variables: ReadonlySet<string>,
): string | null => {
  const nodes = Object.values(flow.nodes);
  if (nodes.length > 200) return '应用初始化最多支持 200 个节点';
  if (validateFlowSemantics(flow, '').length) return '请检查初始化流程的开始节点、分支和连线';
  if (reachable(flow).size !== nodes.length) return '请连接或移除初始化流程中的孤立节点';
  for (const { type, id, props } of nodes) {
    const label = '初始化节点 ' + ((typeof props.title === 'string' && props.title) || id);
    if (!isInitializationNode(type) || !isFlowNodeProps(type, props))
      return label + ' 的类型或属性无效';
    if (type === 'setGlobalVariable' && isFlowNodeProps('setGlobalVariable', props)) {
      if (
        !props.setters.length ||
        props.setters.some((item) => item.scope !== 'app' || !variables.has(item.name))
      )
        return label + ' 只能写入已声明的应用变量';
    }
    if (
      type === 'interfaceRequest' &&
      isFlowNodeProps('interfaceRequest', props) &&
      'url' in props &&
      props.url.type === 'string' &&
      !props.url.value.trim() &&
      props.apiContract?.mockJson === undefined
    )
      return label + ' 缺少请求地址';
    const validReference = (reference: string) => {
      const [kind, name, ...parts] = reference.split('.');
      if (
        !name ||
        [name, ...parts].some(
          (part) => !part || ['constructor', '__proto__', 'prototype'].includes(part),
        )
      )
        return false;
      if (kind === 'app') return variables.has(name);
      // A result from an optional branch may not exist at a join.
      return (
        kind === 'result' &&
        name !== flow.startId &&
        name !== id &&
        Object.hasOwn(flow.nodes, name) &&
        !reachable(flow, name).has(id)
      );
    };
    const valid = (item: unknown): boolean => {
      if (isHyperValue(item)) {
        if (item.type === 'contextValue') return validReference(item.value);
        if (item.type === 'function') {
          const names = new Set<string>();
          for (const p of item.value.params) {
            if (
              !/^[A-Za-z_$][\w$]*$/.test(p.name) ||
              ['constructor', '__proto__', 'prototype', 'eval', 'arguments'].includes(p.name) ||
              names.has(p.name) ||
              (type === 'customJS' && p.name === 'app') ||
              !validReference(p.value)
            )
              return false;
            names.add(p.name);
          }
        }
        return true;
      }
      return !item || typeof item !== 'object' || Object.values(item).every(valid);
    };
    if (!valid(props)) return label + ' 的参数无效，请仅引用应用变量或必经的前序节点结果';
  }
  return null;
};

// Adapt the single app event to the same document contract as the page canvas and engine.
export const initializationDocument = (init?: Initialization): OrigamixPageSchema => ({
  elements: { app: { type: 'application', props: { alias: '应用' } } },
  layout: { root: 'app', structure: {} },
  flows: {
    onInit: init?.flow ?? {
      startId: 'start',
      nodes: { start: { id: 'start', type: 'start', props: {}, prev: [], next: [] } },
    },
  },
  bindElements: [{ id: 'app', event: 'onInit', flowId: 'onInit' }],
  context: { globalVariables: [] },
  extensions: {
    origamix: { schemaVersion: SCHEMA_VERSION },
    flowGraph: { 'app::onInit': { nodes: init?.positions ?? [] } },
  },
});
