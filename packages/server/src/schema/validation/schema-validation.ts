import { compileProjectApi, checkFlowCalls } from '../../api-center/execution';
import { hashJson } from '../../infrastructure/json-hash';
import { readDesktopSnapshot, loadApi } from '../../projects/desktop/load-project-api';
import { ProjectManifestStore } from '../../projects/desktop/project-manifest-store';
import {
  validatePage,
  type OrigamixPageSchema,
  type ProjectApiOperation,
  type ApiRequestReference,
  type ProjectApiDocument,
} from '@origamix/shared';
import { ApiError } from '../../errors';
import { getManifestMaterials } from '../../projects/shared/project-materials';
import {
  validatePageAgainstMaterials,
  validateProjectPageAgainstMaterials,
} from './material-validation';
import { isFileSchemaPage, type SchemaPageRef } from '../schema-contracts';

export interface SchemaValidationIssue {
  code: string;
  path: string;
  message: string;
  operationIndex?: number;
}

export class SchemaValidationError extends ApiError {
  constructor(readonly issue: SchemaValidationIssue) {
    super(`${issue.code} at ${issue.path}: ${issue.message}`, 422);
  }
}

export const validationMessage = (result: ReturnType<typeof validatePage>): string => {
  const semantic = result.semanticErrors[0];
  if (semantic) return `${semantic.code} at ${semantic.path}: ${semantic.message}`;
  return result.errors[0]?.message ?? 'Schema 校验失败';
};
export const validateWritableSchema = async (
  page: SchemaPageRef,
  schema: OrigamixPageSchema,
  executableFlowIds?: ReadonlySet<string>,
  baseline?: ProjectApiDocument,
  delivery = false,
): Promise<void> => {
  const structural = validatePage(schema);
  if (!structural.valid) {
    const semantic = structural.semanticErrors[0];
    throw new SchemaValidationError({
      code: semantic?.code ?? 'INVALID_PAGE_SCHEMA',
      path: semantic?.path ?? structural.errors[0]?.instancePath ?? '/',
      message: validationMessage(structural),
    });
  }
  if (!isFileSchemaPage(page) && !page.persistence) throw new Error('页面数据库事务尚未绑定');
  const references = Object.values(schema.flows).flatMap((flow) =>
    Object.values(flow.nodes).flatMap((node) =>
      node.type === 'interfaceRequest' && typeof node.props.apiId === 'string'
        ? [node.props.apiId]
        : [],
    ),
  );
  const snapshot = references.length
    ? isFileSchemaPage(page)
      ? await readDesktopSnapshot(
          page.projectPath,
          (await new ProjectManifestStore().readManifest(page.projectPath)).projectId,
        )
      : await page.persistence?.apiSnapshot?.()
    : undefined;
  if (snapshot) {
    const compiled = await compileProjectApi(snapshot);
    if (!compiled) throw new Error('接口快照不可用');
    for (const [id, flow] of Object.entries(schema.flows)) {
      if (executableFlowIds && !executableFlowIds.has(id)) continue;
      if (delivery || executableFlowIds) checkFlowCalls(compiled.bindings, flow, id);
    }
    for (const apiId of references)
      if (!compiled.operations.some((op) => op.apiId === apiId))
        throw new SchemaValidationError({
          code: 'MISSING_API',
          path: '/flows',
          message: '项目接口不存在：' + apiId,
        });
  } else if (references.length) {
    const document = isFileSchemaPage(page)
      ? (
          await loadApi(
            page.projectPath,
            (await new ProjectManifestStore().readManifest(page.projectPath)).projectId,
          )
        ).document
      : await page.persistence?.apiDocument?.();
    const byId = new Map(document?.operations.map((op) => [op.apiId, op]));
    if ((baseline || delivery) && document) {
      if (baseline) assertApiDependencies(baseline, document, references);
      for (const [flowId, flow] of Object.entries(schema.flows)) {
        if (executableFlowIds && !executableFlowIds.has(flowId)) continue;
        for (const node of Object.values(flow.nodes)) {
          if (node.type !== 'interfaceRequest' || typeof node.props.apiId !== 'string') continue;
          const op = byId.get(node.props.apiId);
          if (!op)
            throw new SchemaValidationError({
              code: 'MISSING_API',
              path: '/flows/' + flowId + '/nodes/' + node.id + '/props/apiId',
              message: '项目接口不存在：' + node.props.apiId,
            });
          assertApiBindings(
            op,
            node.props as ApiRequestReference,
            '/flows/' + flowId + '/nodes/' + node.id + '/props',
          );
        }
      }
    }
    const missing = references.find((id) => !byId.has(id));
    if (missing)
      throw new SchemaValidationError({
        code: 'MISSING_API',
        path: '/flows',
        message: '项目接口不存在：' + missing,
      });
  }
  const persistedMaterials = page.persistence && getManifestMaterials(page.persistence.manifest);
  const material = persistedMaterials
    ? validatePageAgainstMaterials(
        schema,
        [persistedMaterials.manifest.materialSet],
        persistedMaterials.validation,
        executableFlowIds,
      )
    : await validateProjectPageAgainstMaterials(
        page.projectPath!,
        schema,
        undefined,
        executableFlowIds,
      );
  if (!material.valid) {
    const first = material.errors[0]!;
    throw new SchemaValidationError({ code: first.code, path: first.path, message: first.message });
  }
};

export const assertApiDependencies = (
  before: ProjectApiDocument,
  after: ProjectApiDocument,
  references: string[],
) => {
  const dependencies = (doc: ProjectApiDocument) => {
    const operations = new Map(doc.operations.map((o) => [o.apiId, o]));
    const services = new Map(doc.services.map((s) => [s.serviceId, s]));
    return (id: string) => {
      const op = operations.get(id);
      if (!op) return null;
      const { serviceId, method, path, requestSchema, responseSchema } = op;
      const service = services.get(serviceId);
      return {
        serviceId,
        method,
        path,
        requestSchema,
        responseSchema,
        auth: service?.auth,
        responsePolicy: service?.responsePolicy,
      };
    };
  };
  const initial = dependencies(before),
    current = dependencies(after);
  for (const id of new Set(references)) {
    if (before.projectId !== after.projectId || hashJson(initial(id)) !== hashJson(current(id)))
      throw new SchemaValidationError({
        code: 'API_CONTRACT_CHANGED',
        path: '/flows',
        message: '引用接口 ' + id + ' 的契约已变化，请重新读取并复核绑定后再提交',
      });
  }
};

// Only check structural requirements. Expressions and whole request bodies are resolved at runtime.
export const assertApiBindings = (
  op: ProjectApiOperation,
  props: ApiRequestReference,
  path: string,
) => {
  const schema = op.requestSchema;
  const groups = schema?.properties as Record<string, { required?: string[] }> | undefined;
  const missing = (key: string) => {
    throw new SchemaValidationError({
      code: 'MISSING_API_BINDING',
      path,
      message: op.apiId + ' 缺少必填参数 ' + key,
    });
  };
  for (const [, name] of op.path.matchAll(/\{([^{}]+)\}/g))
    if (!Object.hasOwn(props.pathParams ?? {}, name!)) missing('path.' + name);
  for (const [group, values] of [
    ['path', props.pathParams],
    ['query', props.queryParams],
    ['header', props.headers],
    ['body', props.bodyFields],
  ] as const) {
    if (group === 'body' && props.bodyParams) continue;
    if (
      group === 'body' &&
      !values &&
      !(Array.isArray(schema?.required) && schema.required.includes('body'))
    )
      continue;
    if (group === 'body' && !values) missing('body');
    const names = groups?.[group]?.required;
    if (Array.isArray(names))
      for (const key of names) if (!Object.hasOwn(values ?? {}, key)) missing(group + '.' + key);
  }
};
