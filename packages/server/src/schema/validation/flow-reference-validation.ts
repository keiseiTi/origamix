import {
  isFlowNodeProps,
  isSafePropertyKey,
  isHyperValue,
  PageFlowSchema,
  type FlowNodeType,
  type OrigamixPageSchema,
  type PageFlow,
  type ValidationMaterialManifest,
  type PageNavigationMetadata,
} from '@origamix/shared';
import { Check } from '@sinclair/typebox/value';
import type { MaterialValidationError } from './validation-contracts';

const pointer = (key: string): string => key.replaceAll('~', '~0').replaceAll('/', '~1');
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const reachableFrom = (flow: PageFlow, startId: string, excluded?: string): Set<string> => {
  const visited = new Set<string>();
  const pending = [startId];
  while (pending.length) {
    const id = pending.pop()!;
    if (id === excluded || visited.has(id) || !Object.hasOwn(flow.nodes, id)) continue;
    visited.add(id);
    pending.push(...flow.nodes[id]!.next);
  }
  return visited;
};

type Report = (path: string, message: string, code?: MaterialValidationError['code']) => void;

const flowReachability = (flow: PageFlow) => {
  const reachable = reachableFrom(flow, flow.startId);
  const withoutResult = new Map<string, Set<string>>();

  const mustPrecede = (name: string, nodeId: string) => {
    let bypass = withoutResult.get(name);
    if (!bypass) {
      bypass = reachableFrom(flow, flow.startId, name);
      withoutResult.set(name, bypass);
    }
    return reachable.has(name) && !bypass.has(nodeId);
  };
  return { reachable, mustPrecede };
};

const inspectValues = (
  props: unknown,
  path: string,
  complete: boolean,
  report: Report,
  reference: (value: string, at: string) => void,
) => {
  const inspect = (value: unknown, at: string): void => {
    if (isHyperValue(value)) {
      if (value.type === 'contextValue') reference(value.value, `${at}/value`);
      if (value.type === 'function') {
        const names = new Set<string>();
        for (const [index, param] of value.value.params.entries()) {
          if (
            (param.name || complete) &&
            (!/^[A-Za-z_$][\w$]*$/.test(param.name) ||
              !isSafePropertyKey(param.name) ||
              names.has(param.name))
          )
            report(
              `${at}/value/params/${index}/name`,
              'Function parameters must have valid unique names',
            );
          names.add(param.name);
          reference(param.value, `${at}/value/params/${index}/value`);
        }
        if (complete && !value.value.body.trim())
          report(`${at}/value/body`, 'Generated function body cannot be empty', 'INCOMPLETE_FLOW');
      }
      if (complete && value.type === 'expression' && !value.value.trim())
        report(`${at}/value`, 'Generated expression cannot be empty', 'INCOMPLETE_FLOW');
      return;
    }
    if (Array.isArray(value)) value.forEach((item, index) => inspect(item, `${at}/${index}`));
    else if (record(value))
      for (const [key, item] of Object.entries(value)) inspect(item, `${at}/${pointer(key)}`);
  };
  inspect(props, path);
};

const flowReferences = (
  flow: PageFlow,
  complete: boolean,
  schema: OrigamixPageSchema,
  registry: Readonly<Record<string, ValidationMaterialManifest>>,
  appVariables: ReadonlySet<string>,
  globals: ReadonlySet<string>,
  report: Report,
) => {
  const { reachable, mustPrecede } = flowReachability(flow);
  const target = (id: string, at: string): ValidationMaterialManifest | undefined => {
    if (!id && !complete) return undefined;
    if (!isSafePropertyKey(id) || !Object.hasOwn(schema.elements, id)) {
      report(at, 'Target must be an existing element in this page');
      return undefined;
    }
    return registry[schema.elements[id]!.type];
  };
  const reference = (nodeId: string, value: string, at: string): void => {
    if (!value && !complete) return;
    const [kind, name, ...parts] = value.split('.');
    if (
      !name ||
      !isSafePropertyKey(name) ||
      parts.some((part) => !part || !isSafePropertyKey(part))
    ) {
      report(at, 'Invalid context reference');
      return;
    }
    if (kind === 'app') {
      if (!appVariables.has(name)) report(at, '应用变量未声明：' + name);
    } else if (kind === 'global') {
      if (!globals.has(name)) report(at, 'Global variable must be declared in this page');
    } else if (kind === 'state' || kind === 'method') {
      const manifest = target(name, at);
      if (!manifest) return;
      if (kind === 'method') {
        if (
          parts.length !== 1 ||
          !manifest.context.actions.some((entry) => entry.name === parts[0])
        )
          report(at, 'Context method must be declared by the target material');
      } else if (
        !parts.length ||
        !manifest.context.variables.some((entry) => {
          const path = parts.join('.');
          return path === entry.name || path.startsWith(`${entry.name}.`);
        })
      ) {
        report(at, 'State property is not readable in target material context.variables');
      }
    } else if (kind === 'event') {
      if (name !== 'payload') report(at, 'Only event.payload is available');
    } else if (kind === 'result') {
      if (
        !Object.hasOwn(flow.nodes, name) ||
        name === nodeId ||
        flow.nodes[name]?.type === 'start'
      ) {
        report(at, 'Result must reference another non-start node in the same flow');
      } else if (complete) {
        if (!mustPrecede(name, nodeId))
          report(at, 'Result node must execute before this node on every path');
      }
    } else report(at, 'Unknown context namespace');
  };

  return { reachable, reference, target };
};

/** Validates declarative references only; project expressions/functions are never executed. */
export const validateFlowReferences = (
  schema: OrigamixPageSchema,
  registry: Readonly<Record<string, ValidationMaterialManifest>>,
  executableFlowIds: ReadonlySet<string> = new Set(),
  navigation?: PageNavigationMetadata,
): MaterialValidationError[] => {
  const errors: MaterialValidationError[] = [];
  const appVariables = new Set(navigation?.appVariables?.map((item) => item.name));
  const globals = new Set(
    schema.context.globalVariables.flatMap((value) =>
      record(value) && typeof value.name === 'string' ? [value.name] : [],
    ),
  );
  const report = (
    path: string,
    message: string,
    code: MaterialValidationError['code'] = 'INVALID_FLOW_REFERENCE',
  ): void => {
    errors.push({ code, path, message, elementId: null, materialType: null });
  };

  for (const [flowId, flow] of Object.entries(schema.flows)) {
    // The normal write pipeline checks shape first; standalone material diagnostics may not.
    if (!Check(PageFlowSchema, flow)) continue;
    const complete = executableFlowIds.has(flowId);
    const { reachable, reference, target } = flowReferences(
      flow,
      complete,
      schema,
      registry,
      appVariables,
      globals,
      report,
    );
    for (const [nodeId, node] of Object.entries(flow.nodes)) {
      const path = `/flows/${pointer(flowId)}/nodes/${pointer(nodeId)}`;
      if (complete && !reachable.has(nodeId))
        report(path, 'Generated flow contains an unreachable node', 'INCOMPLETE_FLOW');
      if (
        node.type === 'navigatePage' &&
        isFlowNodeProps('navigatePage', node.props) &&
        (node.props.pageId || complete) &&
        !navigation?.pages.some((page) => page.pageId === node.props.pageId)
      )
        report(`${path}/props/pageId`, 'Navigation target must be a page in this project');
      // Only recognized node parameters may contain executable HyperValue envelopes.
      if (!isFlowNodeProps(node.type as FlowNodeType, node.props)) continue;
      inspectValues(node.props, `${path}/props`, complete, report, (value, at) =>
        reference(nodeId, value, at),
      );

      const context = { path, complete, report, target };
      switch (node.type) {
        case 'setElementProps':
          validatePropertySetters(node, context);
          break;
        case 'emitElementAction':
        case 'visibleElement':
        case 'openModalDrawer':
        case 'closeModalDrawer':
          validateElementTargets(node, context);
          break;
        case 'setGlobalVariable':
          validateVariableSetters(node, context, globals, appVariables);
          break;
        case 'interfaceRequest':
          validateRequestAddress(node, context);
          break;
      }
    }
  }
  return errors;
};

type FlowNode = PageFlow['nodes'][string];
interface NodeContext {
  path: string;
  complete: boolean;
  report: Report;
  target: ReturnType<typeof flowReferences>['target'];
}
const validatePropertySetters = (
  node: FlowNode,
  { path, complete, report, target }: NodeContext,
) => {
  if (isFlowNodeProps('setElementProps', node.props)) {
    for (const [index, setter] of node.props.setters.entries()) {
      const at = `${path}/props/setters/${index}`;
      if (
        setter.follow &&
        !(setter.value.type === 'contextValue' && setter.value.value.startsWith('app.'))
      )
        report(at, '跟随更新需要引用应用变量');
      const manifest = target(setter.elementId, `${at}/elementId`);
      if (
        manifest &&
        (setter.propName || complete) &&
        (!isSafePropertyKey(setter.propName) ||
          !(manifest.context.writable ?? []).some((entry) => entry.name === setter.propName))
      )
        report(`${at}/propName`, 'Property is not writable in target material context.writable');
      if (complete && !setter.propName)
        report(`${at}/propName`, 'Generated property target cannot be empty', 'INCOMPLETE_FLOW');
    }
    if (complete && !node.props.setters.length)
      report(`${path}/props/setters`, 'Generated setter list cannot be empty', 'INCOMPLETE_FLOW');
  }
};
const validateElementTargets = (
  node: FlowNode,
  { path, complete, report, target }: NodeContext,
) => {
  if (node.type === 'emitElementAction' && isFlowNodeProps('emitElementAction', node.props)) {
    for (const [index, setter] of node.props.setters.entries()) {
      const at = `${path}/props/setters/${index}`;
      const manifest = target(setter.elementId, `${at}/elementId`);
      if (
        manifest &&
        (setter.methodName || complete) &&
        !manifest.context.actions.some((entry) => entry.name === setter.methodName)
      )
        report(
          `${at}/methodName`,
          'Method must be declared as a callable context value, not an event',
        );
    }
    if (complete && !node.props.setters.length)
      report(`${path}/props/setters`, 'Generated method list cannot be empty', 'INCOMPLETE_FLOW');
  }
  if (node.type === 'visibleElement' && isFlowNodeProps('visibleElement', node.props)) {
    node.props.elementIds.forEach((id, index) => target(id, `${path}/props/elementIds/${index}`));
    if (complete && !node.props.elementIds.length)
      report(
        `${path}/props/elementIds`,
        'Generated visibility targets cannot be empty',
        'INCOMPLETE_FLOW',
      );
  }
  if (
    (node.type === 'openModalDrawer' || node.type === 'closeModalDrawer') &&
    isFlowNodeProps('openModalDrawer', node.props)
  ) {
    const id = node.props.elementId;
    const manifest = target(id, `${path}/props/elementId`);
    if (manifest && manifest.role !== 'overlay')
      report(`${path}/props/elementId`, 'Target must be a modal or drawer');
  }
};
const validateVariableSetters = (
  node: FlowNode,
  { path, complete, report }: NodeContext,
  globals: ReadonlySet<string>,
  appVariables: ReadonlySet<string>,
) => {
  if (isFlowNodeProps('setGlobalVariable', node.props)) {
    for (const [index, setter] of node.props.setters.entries())
      if (
        (setter.name || complete) &&
        (!isSafePropertyKey(setter.name) ||
          !(setter.scope === 'app' ? appVariables : globals).has(setter.name))
      )
        report(
          `${path}/props/setters/${index}/name`,
          setter.scope === 'app'
            ? '应用变量未声明：' + setter.name
            : 'Global variable must be declared in this page',
        );
    if (complete && !node.props.setters.length)
      report(`${path}/props/setters`, 'Generated variable list cannot be empty', 'INCOMPLETE_FLOW');
  }
};
const validateRequestAddress = (node: FlowNode, { path, complete, report }: NodeContext) => {
  if (
    complete &&
    isFlowNodeProps('interfaceRequest', node.props) &&
    'url' in node.props &&
    node.props.url.type === 'string'
  ) {
    try {
      const address = node.props.url.value;
      if (!address.trim() || /^(?:\/\/)|\\/.test(address)) throw new Error('Invalid URL');
      const url = new URL(address, 'https://project.invalid/');
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
        throw new Error('Invalid URL');
    } catch {
      report(
        `${path}/props/url`,
        'Literal request URL must be an HTTP(S) URL without embedded credentials',
      );
    }
  }
};
