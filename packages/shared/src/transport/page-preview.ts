import { ApiExecutionManifestSchema, ApiScenarioSchema } from '../api-center/contracts.ts';
import { isApiExecutionManifest } from '../api-center/projections.ts';
import { ApplicationConfigSchema } from '../project/application.ts';
import { MaterialPackageSchema } from '../material/package.ts';
import { Type, type Static } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { PageIdSchema } from '../agent/agent-schema.ts';
import { PageSchema, RevisionIdSchema } from '../page/page-schema.ts';
import { isPageSchema } from '../page/page-validation.ts';
import { ProjectStackSchema } from '../project/project-stack.ts';
import { PreviewRenderDiagnosticSchema } from './preview-message.ts';

const strict = { additionalProperties: false } as const;
const snapshotId = Type.String({ minLength: 1, maxLength: 128 });

const operation = ApiExecutionManifestSchema.properties.operations.items.properties;
const previewRequests = Type.Object(
  {
    mode: Type.Union([Type.Literal('real'), Type.Literal('mock'), Type.Literal('mixed')]),
    routes: Type.Array(
      Type.Object(
        {
          apiId: operation.apiId,
          contractDigest: operation.contractDigest,
          target: Type.Union([Type.Literal('http'), ApiScenarioSchema.properties.outcome]),
        },
        strict,
      ),
      { maxItems: 500 },
    ),
  },
  strict,
);

export const PagePreviewSnapshotSchema = Type.Object(
  {
    requests: Type.Optional(previewRequests),
    api: Type.Optional(ApiExecutionManifestSchema),
    environmentId: Type.Optional(Type.String({ maxLength: 64 })),
    application: Type.Optional(ApplicationConfigSchema),
    snapshotId,
    pageId: PageIdSchema,
    stack: ProjectStackSchema,
    theme: Type.Union([Type.Literal('light'), Type.Literal('dark')]),
    workingVersion: Type.Integer({ minimum: 1 }),
    hash: Type.String({ pattern: '^[a-f0-9]{64}$' }),
    revisionId: RevisionIdSchema,
    schema: PageSchema,
    installedMaterials: Type.Optional(Type.Array(MaterialPackageSchema, { maxItems: 100 })),
  },
  strict,
);
export type PagePreviewSnapshot = Static<typeof PagePreviewSnapshotSchema>;
export const isPagePreviewSnapshot = (value: unknown): value is PagePreviewSnapshot =>
  Value.Check(PagePreviewSnapshotSchema, value) &&
  isPageSchema(value.schema) &&
  (!value.api || isApiExecutionManifest(value.api));

export const PagePreviewReportSchema = Type.Object(
  {
    snapshotId,
    pageId: PageIdSchema,
    pageHash: Type.String({ pattern: '^[a-f0-9]{64}$' }),
    reportSequence: Type.Integer({ minimum: 1 }),
    outcome: Type.Union([Type.Literal('success'), Type.Literal('failed')]),
    diagnostics: Type.Array(PreviewRenderDiagnosticSchema, { maxItems: 50 }),
  },
  strict,
);
export type PagePreviewReport = Static<typeof PagePreviewReportSchema>;
export const isPagePreviewReport = (value: unknown): value is PagePreviewReport =>
  Value.Check(PagePreviewReportSchema, value);
