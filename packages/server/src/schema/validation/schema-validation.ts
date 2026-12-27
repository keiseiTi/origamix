import { loadApi } from '../../projects/desktop/load-project-api';
import { ProjectManifestStore } from '../../projects/desktop/project-manifest-store';
import { validatePage, type OrigamixPageSchema } from '@origamix/shared';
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
  if (references.length) {
    const document = isFileSchemaPage(page)
      ? (
          await loadApi(
            page.projectPath,
            (await new ProjectManifestStore().readManifest(page.projectPath)).projectId,
          )
        ).document
      : await page.persistence?.apiDocument?.();
    const ids = new Set(document?.operations.map((o) => o.apiId));
    const missing = references.find((id) => !ids.has(id));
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
