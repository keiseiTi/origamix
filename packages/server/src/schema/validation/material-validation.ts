import { isDeepStrictEqual } from 'node:util';
import { loadProjectMaterials } from '../../projects/desktop/load-project-materials';
import {
  expandMaterialReferences,
  isFlowNodeProps,
  type FlowNodeType,
  type OrigamixPageSchema,
} from '@origamix/shared';
import { validateFlowReferences } from './flow-reference-validation';
import { builtinProjectMaterials } from '../../projects/shared/project-materials';
import {
  createMaterialValidationError as error,
  isRecord,
  type MaterialValidationError,
  type MaterialValidationResult,
  type MaterialValidationRuntime,
} from './validation-contracts';
import { propsValidator, propertyPath, inspectSafeValues } from './material-props-validation';
import { validateMaterialStructure } from './material-semantics';

export const defaultMaterialValidationRuntime: MaterialValidationRuntime =
  builtinProjectMaterials.validation;

export const validatePageAgainstMaterials = (
  schema: OrigamixPageSchema,
  projectMaterialSets: readonly { id: string; version: string }[],
  runtime: MaterialValidationRuntime = defaultMaterialValidationRuntime,
  executableFlowIds?: ReadonlySet<string>,
): MaterialValidationResult => {
  const errors: MaterialValidationError[] = [];
  validateMaterialVersions(projectMaterialSets, runtime, errors);
  validateElementProps(schema, runtime, errors);
  validateMaterialStructure(schema, runtime, errors);
  errors.push(...(runtime.validateSemantics?.(schema) ?? []));

  validateEventBindings(schema, runtime, errors);
  validateFlowParameters(schema, errors);
  errors.push(
    ...validateFlowReferences(schema, runtime.registry, executableFlowIds, runtime.navigation),
  );
  // Validate the same expanded tree the runtime executes, including parameter substitutions.
  if (!errors.length && Object.values(schema.elements).some((e) => e.type === 'schemaReference')) {
    try {
      const expanded = expandMaterialReferences(schema);
      if (Object.values(expanded.elements).some((e) => e.type === 'schemaReference'))
        throw Error('不支持嵌套引用');
      return validatePageAgainstMaterials(
        expanded,
        projectMaterialSets,
        runtime,
        executableFlowIds,
      );
    } catch {
      errors.push(
        error('INVALID_MATERIAL_PROPS', '/elements', 'Schema 物料无法展开，请检查参数和引用内容'),
      );
    }
  }
  return { valid: errors.length === 0, errors };
};

const sameBlock = (block: unknown, bundle: unknown) => {
  if (typeof bundle !== 'string') return false;
  try {
    return isDeepStrictEqual(block, JSON.parse(bundle));
  } catch {
    return false;
  }
};

const validateMaterialVersions = (
  projectMaterialSets: readonly { id: string; version: string }[],
  runtime: MaterialValidationRuntime,
  errors: MaterialValidationError[],
): void => {
  if (
    !projectMaterialSets.some(
      (set) => set.id === runtime.materialSet.id && set.version === runtime.materialSet.version,
    )
  ) {
    errors.push(
      error(
        'MATERIAL_SET_VERSION_MISMATCH',
        '/materialSets',
        `Project requires ${runtime.materialSet.id}@${runtime.materialSet.version}`,
      ),
    );
  }
  for (const manifest of Object.values(runtime.registry)) {
    if (manifest.version !== runtime.materialSet.version) {
      errors.push(
        error(
          'MATERIAL_SET_VERSION_MISMATCH',
          `/materials/${manifest.type}/version`,
          `Manifest ${manifest.type}@${manifest.version} does not match runtime ${runtime.materialSet.version}`,
          undefined,
          manifest.type,
        ),
      );
    }
  }
};

const validateElementProps = (
  schema: OrigamixPageSchema,
  runtime: MaterialValidationRuntime,
  errors: MaterialValidationError[],
): void => {
  for (const [elementId, element] of Object.entries(schema.elements)) {
    if (
      (element.type === 'umd' || element.type === 'schemaReference') &&
      !runtime.installed?.some(
        (m) =>
          (m.kind === 'umd' ? element.type === 'umd' : element.type === 'schemaReference') &&
          m.name === element.props.materialName &&
          m.version === element.props.materialVersion &&
          (m.kind === 'umd'
            ? m.source === element.props.bundle && (m.css ?? '') === element.props.css
            : sameBlock(m.block, element.props.bundle)),
      )
    ) {
      errors.push(
        error(
          'INVALID_MATERIAL_PROPS',
          '/elements/' + elementId,
          '引用物料未安装或版本内容不一致',
          elementId,
          element.type,
        ),
      );
    }
    if (element.type === 'umd') {
      const settings = element.props.settings;
      try {
        if (
          typeof settings !== 'string' ||
          settings.length > 16384 ||
          !isRecord(JSON.parse(settings))
        )
          throw Error();
      } catch {
        errors.push(
          error(
            'INVALID_MATERIAL_PROPS',
            '/elements/' + elementId + '/props/settings',
            'UMD 参数必须是 JSON 对象',
            elementId,
            element.type,
          ),
        );
      }
    }
    if (element.type === 'basicPage') {
      if (elementId !== schema.layout.root)
        errors.push(
          error(
            'INVALID_PARENT',
            `/elements/${elementId}`,
            'basicPage is reserved for the layout root',
            elementId,
            element.type,
          ),
        );
    }
    const manifest = runtime.registry[element.type];
    if (!manifest) {
      errors.push(
        error(
          'UNKNOWN_MATERIAL',
          `/elements/${elementId}/type`,
          `Unknown material: ${element.type}`,
          elementId,
          element.type,
        ),
      );
      continue;
    }
    const validateProps = propsValidator(manifest);
    if (!validateProps(element.props)) {
      for (const ajvError of validateProps.errors ?? []) {
        errors.push(
          error(
            'INVALID_MATERIAL_PROPS',
            propertyPath(elementId, ajvError),
            ajvError.message ?? 'Invalid material property',
            elementId,
            element.type,
          ),
        );
      }
    }
    inspectSafeValues(
      element.props,
      `/elements/${elementId}/props`,
      elementId,
      element.type,
      errors,
    );
  }
};

const validateEventBindings = (
  schema: OrigamixPageSchema,
  runtime: MaterialValidationRuntime,
  errors: MaterialValidationError[],
): void => {
  for (const [index, rawBinding] of schema.bindElements.entries()) {
    const path = `/bindElements/${index}`;
    if (!rawBinding || typeof rawBinding !== 'object') {
      errors.push(error('INVALID_BINDING', path, 'Binding must be an object'));
      continue;
    }
    const binding = rawBinding as Record<string, unknown>;
    const elementId = typeof binding['id'] === 'string' ? binding['id'] : undefined;
    const element = elementId ? schema.elements[elementId] : undefined;
    const materialType = element?.type;
    if (
      !elementId ||
      !element ||
      typeof binding['event'] !== 'string' ||
      typeof binding['flowId'] !== 'string' ||
      !schema.flows[binding['flowId']]
    ) {
      errors.push(
        error(
          'INVALID_BINDING',
          path,
          'Binding must reference an existing element, event and flow',
          elementId,
          materialType,
        ),
      );
      continue;
    }
    const manifest = runtime.registry[element.type];
    if (!manifest?.context.events.some((entry) => entry.name === binding['event'])) {
      errors.push(
        error(
          'UNKNOWN_EVENT',
          `${path}/event`,
          `Event ${String(binding['event'])} is not declared by ${element.type}`,
          elementId,
          element.type,
        ),
      );
    }
  }
};

const validateFlowParameters = (
  schema: OrigamixPageSchema,
  errors: MaterialValidationError[],
): void => {
  for (const [flowId, flow] of Object.entries(schema.flows ?? {})) {
    const flowPath = `/flows/${flowId.replaceAll('~', '~0').replaceAll('/', '~1')}`;
    if (!isRecord(flow) || !isRecord(flow.nodes)) {
      errors.push(error('INVALID_FLOW_PROPS', flowPath, 'Flow must contain a nodes object'));
      continue;
    }
    for (const [nodeId, node] of Object.entries(flow.nodes)) {
      const path = `${flowPath}/nodes/${nodeId.replaceAll('~', '~0').replaceAll('/', '~1')}/props`;
      if (!isRecord(node)) {
        errors.push(error('INVALID_FLOW_PROPS', path, 'Flow node must be an object'));
        continue;
      }
      const valid =
        typeof node.type === 'string' && isFlowNodeProps(node.type as FlowNodeType, node.props);
      if (!valid)
        errors.push(
          error(
            'INVALID_FLOW_PROPS',
            path,
            'Flow node parameters do not match the Shared contract',
          ),
        );
      inspectSafeValues(
        node.props,
        path,
        schema.layout.root,
        schema.elements[schema.layout.root]?.type ?? 'basicPage',
        errors,
        valid,
      );
    }
  }
};

export const validateProjectPageAgainstMaterials = async (
  projectPath: string,
  schema: OrigamixPageSchema,
  runtime?: MaterialValidationRuntime,
  executableFlowIds?: ReadonlySet<string>,
): Promise<MaterialValidationResult> => {
  const materials = await loadProjectMaterials(projectPath);
  return validatePageAgainstMaterials(
    schema,
    [materials.manifest.materialSet],
    runtime ?? materials.validation,
    executableFlowIds,
  );
};
