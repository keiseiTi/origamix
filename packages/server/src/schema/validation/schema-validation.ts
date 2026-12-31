import { compileProjectApi, checkFlowCalls } from '../../api-center/execution';
import { hashJson } from '../../infrastructure/json-hash';
import { readDesktopSnapshot } from '../../projects/desktop/load-project-api';
import { ProjectManifestStore } from '../../projects/desktop/project-manifest-store';
import { validatePage, type OrigamixPageSchema, type ApiSnapshot } from '@origamix/shared';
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
  options: { delivery?: boolean; dependencies?: ReadonlyMap<string, string> } = {},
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
  if (options.dependencies && references.length)
    assertApiDependencies(options.dependencies, apiDependencies(snapshot), references);
  if (snapshot) {
    const compiled = await compileProjectApi(snapshot);
    if (!compiled) throw new Error('接口快照不可用');
    for (const [id, flow] of Object.entries(schema.flows)) {
      if (executableFlowIds && !executableFlowIds.has(id)) continue;
      if (options.delivery || executableFlowIds) checkFlowCalls(compiled.bindings, flow, id);
    }
    for (const apiId of references)
      if (!compiled.operations.some((op) => op.apiId === apiId))
        throw new SchemaValidationError({
          code: 'MISSING_API',
          path: '/flows',
          message: '项目接口不存在：' + apiId,
        });
  } else if (references.length) {
    throw new SchemaValidationError({
      code: 'MISSING_API',
      path: '/flows',
      message: '项目接口不存在：' + references[0],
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

// A run depends on the contracts it actually uses, not the revision of the whole project.
export const apiDependencies = (snapshot?: ApiSnapshot) => {
  const dependencies = new Map<string, string>();
  for (const service of snapshot?.services ?? []) {
    const { serviceId, auth, responsePolicy, endpoints } = service;
    for (const { apiId, contractDigest } of service.operations)
      dependencies.set(
        apiId,
        hashJson({ serviceId, auth, responsePolicy, endpoints, contractDigest }),
      );
  }
  return dependencies;
};

export const assertApiDependencies = (
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
  references: string[],
) => {
  for (const id of new Set(references)) {
    if (before.get(id) !== after.get(id))
      throw new SchemaValidationError({
        code: 'API_CONTRACT_CHANGED',
        path: '/flows',
        message: '引用接口 ' + id + ' 的契约已变化，请重新读取并复核绑定后再提交',
      });
  }
};
