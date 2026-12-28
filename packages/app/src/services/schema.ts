import { nanoid } from 'nanoid';
import {
  isPageSchema,
  type OrigamixPageSchema,
  type ReloadFromProjectRequest,
  type WorkingSchemaOperation,
  isApplyPageResult,
  isPageApplyState,
  type ApplyPageResult,
  type PageApplyState,
  type RevisionHistory,
} from '@origamix/shared';

import { type HttpClient } from './request';

export interface SchemaResult {
  schema: OrigamixPageSchema;
  revisionId: string;
}

export interface WorkingSchemaResult extends SchemaResult {
  workingVersion: number;
  workingHash: string;
  savedSchemaHash: string;
  baselineHash: string;
}

export interface ChangeTarget {
  projectId: string;
  pageId: string;
  conversationId: string;
  runId: string;
}
export interface ChangeResult {
  before: OrigamixPageSchema;
  after: OrigamixPageSchema;
  canUndo: boolean;
  workingVersion: number;
}
export const createSchemaService = (client: HttpClient) => {
  const { readRequest, request } = client;
  const schemaService = {
    delivery: (projectId: string, pageId: string) =>
      readRequest<{ issues: string[] }>(
        '/pages/delivery/check',
        { projectId, pageId },
        (v): v is { issues: string[] } =>
          !!v &&
          typeof v === 'object' &&
          'issues' in v &&
          Array.isArray(v.issues) &&
          v.issues.every((x) => typeof x === 'string'),
      ),
    agentChange: (scope: ChangeTarget) =>
      readRequest<ChangeResult>(
        '/agent/changes/get',
        { ...scope },
        (v): v is ChangeResult =>
          typeof v === 'object' &&
          v !== null &&
          'before' in v &&
          isPageSchema(v.before) &&
          'after' in v &&
          isPageSchema(v.after) &&
          'canUndo' in v &&
          typeof v.canUndo === 'boolean' &&
          'workingVersion' in v &&
          Number.isSafeInteger(v.workingVersion),
      ),
    undoAgentChange: (scope: ChangeTarget, expectedWorkingVersion: number) =>
      request<WorkingSchemaResult>(
        '/agent/changes/undo',
        { ...scope, expectedWorkingVersion },
        (v): v is WorkingSchemaResult =>
          typeof v === 'object' &&
          v !== null &&
          'workingVersion' in v &&
          v.workingVersion === expectedWorkingVersion + 1 &&
          'schema' in v &&
          isPageSchema(v.schema),
      ),
    workingState: (projectId: string, pageId: string): Promise<WorkingSchemaResult> =>
      readRequest<WorkingSchemaResult>('/pages/working-state/get', { projectId, pageId }),
    listRevisions: (projectId: string, pageId: string, offset = 0): Promise<RevisionHistory> =>
      readRequest<RevisionHistory>('/pages/revisions/list', { projectId, pageId, offset }),
    getRevision: (projectId: string, pageId: string, revisionId: string): Promise<SchemaResult> =>
      readRequest<SchemaResult>('/pages/revisions/schema/get', { projectId, pageId, revisionId }),
    applyWorkingOperations: (
      projectId: string,
      pageId: string,
      baseWorkingVersion: number,
      operations: readonly WorkingSchemaOperation[],
    ): Promise<WorkingSchemaResult> =>
      request<WorkingSchemaResult>('/pages/working-operations/apply', {
        projectId,
        pageId,
        baseWorkingVersion,
        operations,
      }),
    saveRevision: (
      projectId: string,
      pageId: string,
      expectedWorkingVersion: number,
    ): Promise<WorkingSchemaResult> =>
      request<WorkingSchemaResult>('/pages/revisions/save', {
        projectId,
        pageId,
        expectedWorkingVersion,
      }),
    restoreRevision: (
      projectId: string,
      pageId: string,
      revisionId: string,
      expectedWorkingVersion: number,
    ): Promise<WorkingSchemaResult> =>
      request<WorkingSchemaResult>('/pages/revisions/restore', {
        projectId,
        pageId,
        revisionId,
        expectedWorkingVersion,
      }),
    applyState: (projectId: string, pageId: string): Promise<PageApplyState> =>
      readRequest<PageApplyState>(
        '/pages/apply-state/get',
        { projectId, pageId },
        isPageApplyState,
      ),
    reloadFromProject: (
      projectId: string,
      pageId: string,
      expected: ReloadFromProjectRequest,
    ): Promise<WorkingSchemaResult> =>
      request<WorkingSchemaResult>('/pages/reload-from-project', {
        projectId,
        pageId,
        ...expected,
      }),
    apply: (
      projectId: string,
      pageId: string,
      expectedRevisionId: string,
      expectedWorkingVersion: number,
      clientRequestId: string = nanoid(),
    ): Promise<ApplyPageResult> =>
      request<ApplyPageResult>(
        '/pages/apply',
        {
          projectId,
          pageId,
          expectedRevisionId,
          expectedWorkingVersion,
          clientRequestId,
        },
        isApplyPageResult,
      ),
  };

  return { schemaService };
};
