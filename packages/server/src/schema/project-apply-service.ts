import { compileProjectApi, type ProjectCalls } from '../api-center/execution';
import {
  checkPageAssets,
  checkApplicationApis,
  deliveryEnvironments,
} from '../projects/shared/project-assets';
import {
  readDesktopSnapshot,
  publishedDigest,
  loadApi,
} from '../projects/desktop/load-project-api';
import { withProjectActivity } from '../projects/project-activity';
import { ProjectManifestStore } from '../projects/desktop/project-manifest-store';
import { writeJsonAtomically } from '../infrastructure/atomic-file';
import { hashSchema } from './schema-hash';
import { createHash } from 'node:crypto';
import { readJsonIfPresent } from '../infrastructure/json-file';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { metadataPath } from './metadata-path';
import {
  type ApplyPageResult,
  type ReloadFromProjectRequest,
  type PageApplyState,
  type OrigamixPageSchema,
} from '@origamix/shared';

import type { ProjectRepository } from '../projects/desktop/project-repository';
import { conflict, invalid } from '../errors';
import {
  applyWorkingSchemaOperation,
  getWorkingSchemaState,
  reloadWorkingSchemaFromTarget,
  fileSchemaPageResolver,
} from './schema-service';
import { type FileSchemaPageRef } from './schema-contracts';
import { validateDelivery } from './schema-delivery';
import { TargetSchemaStore } from './target-schema-store';

interface ApplyReceipt extends ApplyPageResult {
  requestHash: string;
  requestsHash?: string;
}

export interface ProjectApplyOptions {
  publishRequests?: (
    root: string,
    calls: ProjectCalls,
    verify: () => Promise<void>,
  ) => Promise<string>;
  publishApi?: (
    root: string,
    projectId: string,
    revision: number,
    verify: () => Promise<void>,
  ) => Promise<unknown>;
  /** Test/host hook used to simulate interruption after a durable apply stage. */
  afterStage?: (stage: 'prepared' | 'target' | 'receipt') => void | Promise<void>;
}

export class ProjectApplyService {
  private readonly resolve: ReturnType<typeof fileSchemaPageResolver>;

  constructor(
    private readonly projects: ProjectRepository,
    private readonly targets = new TargetSchemaStore(),
    private readonly options: ProjectApplyOptions = {},
  ) {
    this.resolve = fileSchemaPageResolver(projects);
  }

  private withOwnedPage<T>(
    projectId: string,
    pageId: string,
    action: (page: FileSchemaPageRef) => Promise<T>,
  ): Promise<T> {
    const page = this.resolve(projectId, pageId);
    return withProjectActivity(page.projectPath, () => action(this.resolve(projectId, pageId)));
  }

  async initializeTarget(page: FileSchemaPageRef, schema: OrigamixPageSchema): Promise<void> {
    await this.targets.write(page, schema);
    const verified = await this.targets.read(page);
    if (hashSchema(verified) !== hashSchema(schema)) throw invalid('页面初始化后校验失败');
  }

  private async readTarget(page: FileSchemaPageRef): Promise<OrigamixPageSchema> {
    try {
      return await this.targets.read(page);
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
        throw conflict(
          '页面目标 Schema 路径已变化或文件不存在，请检查项目页面路径：' +
            (page.relativePath ?? page.slug),
        );
      throw error;
    }
  }

  async getState(projectId: string, pageId: string): Promise<PageApplyState> {
    return this.withOwnedPage(projectId, pageId, async (page) => {
      const working = await getWorkingSchemaState(page);
      const targetSchema = await this.readTarget(page);
      const targetSchemaHash = hashSchema(targetSchema);
      return {
        pageId,
        savedRevisionId: working.revisionId,
        workingVersion: working.workingVersion,
        status:
          working.workingHash !== working.savedSchemaHash
            ? 'draft_unsaved'
            : targetSchemaHash !== working.baselineHash &&
                targetSchemaHash !== working.savedSchemaHash
              ? 'external_change'
              : working.savedSchemaHash === targetSchemaHash
                ? 'in_sync'
                : 'saved_pending_apply',
        workingHash: working.workingHash,
        savedSchemaHash: working.savedSchemaHash,
        targetSchemaHash,
        baselineHash: working.baselineHash,
      };
    });
  }

  async reloadFromProject(projectId: string, pageId: string, expected: ReloadFromProjectRequest) {
    return this.withOwnedPage(projectId, pageId, (page) =>
      reloadWorkingSchemaFromTarget(page, expected, () => this.readTarget(page)),
    );
  }

  async apply(
    projectId: string,
    pageId: string,
    input: {
      expectedRevisionId: string;
      expectedWorkingVersion: number;
      clientRequestId: string;
    },
  ): Promise<ApplyPageResult> {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(input.clientRequestId)) throw invalid('应用请求 ID 无效');
    return this.withOwnedPage(projectId, pageId, async (page) => {
      const projectManifest = await new ProjectManifestStore().readManifest(page.projectPath);
      if (projectManifest.projectId !== projectId) throw invalid('项目清单归属不匹配');
      await new ProjectManifestStore().requireEditable(page.projectPath);
      const requestHash = createHash('sha256')
        .update(
          JSON.stringify({
            pageId,
            expectedRevisionId: input.expectedRevisionId,
            expectedWorkingVersion: input.expectedWorkingVersion,
          }),
        )
        .digest('hex');
      const receiptPath = await metadataPath(
        page.projectPath,
        'apply-receipts',
        pageId,
        `${input.clientRequestId}.json`,
      );
      return applyWorkingSchemaOperation(
        page,
        input.expectedRevisionId,
        input.expectedWorkingVersion,
        async () => {
          const receipt = await readJsonIfPresent<ApplyReceipt>(receiptPath);
          if (!receipt) return undefined;
          if (receipt.requestHash !== requestHash) throw conflict('请求 ID 已用于其他应用操作');
          if (
            receipt.requestsHash &&
            (await publishedDigest(page.projectPath)) !== receipt.requestsHash
          )
            throw conflict('应用回执与接口文件不一致');
          if (hashSchema(await this.readTarget(page)) !== receipt.schemaHash)
            throw conflict('应用回执与项目文件不一致，请检查页面目标文件');
          return {
            result: {
              pageId: receipt.pageId,
              revisionId: receipt.revisionId,
              schemaHash: receipt.schemaHash,
              appliedAt: receipt.appliedAt,
              status: receipt.status,
            },
            baselineHash: receipt.schemaHash,
          };
        },
        async (working) => {
          await new ProjectManifestStore().requireEditable(page.projectPath);
          const targetSchema = await this.readTarget(page);
          const targetHash = hashSchema(targetSchema);
          if (targetHash !== working.baselineHash && targetHash !== working.schemaHash)
            throw conflict(
              '项目文件已变化，请重新读取后再应用：src/' +
                projectManifest.pageDirectory +
                '/' +
                page.slug +
                '/schema.json',
            );
          const api =
            (await compileProjectApi(await readDesktopSnapshot(page.projectPath, projectId))) ??
            (await loadApi(page.projectPath, projectId)).document;
          const refs = checkApplicationApis(projectManifest, api);
          checkPageAssets(projectManifest, api, working.schema, page.slug, refs);
          deliveryEnvironments(api, refs);
          await validateDelivery(page, working.schema);
          const verifyProject = async () => {
            const current = await new ProjectManifestStore().requireEditable(page.projectPath);
            if (
              current.projectId !== projectId ||
              this.resolve(projectId, pageId).projectPath !== page.projectPath
            )
              throw conflict('项目路径或标识已变化');
          };
          let requestsHash: string | undefined;
          if ('bindings' in api) {
            if (!this.options.publishRequests) throw invalid('请通过项目服务应用接口');
            requestsHash = await this.options.publishRequests(page.projectPath, api, verifyProject);
          } else if (api.revision) {
            if (!this.options.publishApi) throw invalid('请通过项目服务应用 API');
            await this.options.publishApi(page.projectPath, projectId, api.revision, verifyProject);
          }
          if (targetHash !== working.schemaHash)
            await this.targets.write(page, working.schema, async () => {
              if (hashSchema(await this.readTarget(page)) !== targetHash)
                throw conflict(
                  '项目文件已变化，请重新读取后再应用：src/' +
                    projectManifest.pageDirectory +
                    '/' +
                    page.slug +
                    '/schema.json',
                );
            });
          await this.options.afterStage?.('target');
          const verified = await this.targets.read(page);
          if (hashSchema(verified) !== working.schemaHash) throw invalid('应用后校验失败');
          const result: ApplyPageResult = {
            pageId,
            revisionId: working.revisionId,
            schemaHash: working.schemaHash,
            appliedAt: new Date().toISOString(),
            status: 'applied',
          };
          await metadataPath(
            page.projectPath,
            'apply-receipts',
            pageId,
            `${input.clientRequestId}.json`,
          );
          await mkdir(dirname(receiptPath), { recursive: true });
          if (requestsHash && (await publishedDigest(page.projectPath)) !== requestsHash)
            throw conflict('接口文件已变化，请重新核对');
          await writeJsonAtomically(receiptPath, {
            ...result,
            requestHash,
            requestsHash,
          } satisfies ApplyReceipt);
          await this.options.afterStage?.('receipt');
          return { result, baselineHash: working.schemaHash };
        },
      );
    });
  }
}
