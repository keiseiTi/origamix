import { writeJsonAtomically } from '../infrastructure/atomic-file';
import { mkdir, readdir, lstat, rm } from 'node:fs/promises';
import { readJson, readJsonIfPresent } from '../infrastructure/json-file';
import { dirname, join } from 'node:path';
import { invalid } from '../errors';
import { metadataPath } from './metadata-path';

import type {
  AgentWorkingCommitReceipt,
  CommitJournal,
  RevisionSnapshot,
  RevisionMetadata,
  SchemaStorage,
  WorkingSchemaFile,
  WorkingSchemaPageRef,
} from './schema-storage';

const projectPath = (page: WorkingSchemaPageRef): string => {
  if (!page.projectPath) throw invalid('页面缺少文件项目路径');
  return page.projectPath;
};

const revisionMetadata = ({
  revisionId,
  parentRevisionId,
  schemaHash,
  createdAt,
  source,
}: RevisionMetadata): RevisionMetadata => ({
  revisionId,
  parentRevisionId,
  schemaHash,
  createdAt,
  source,
});

export class WorkingSchemaStore implements SchemaStorage {
  private async writeJson(path: string, value: unknown): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    await writeJsonAtomically(path, value);
  }

  private workingFile(page: WorkingSchemaPageRef): Promise<string> {
    return metadataPath(projectPath(page), 'pages', page.pageId, 'working.json');
  }

  private revisionFile(page: WorkingSchemaPageRef, revisionId: string): Promise<string> {
    return metadataPath(projectPath(page), 'revisions', page.pageId, `${revisionId}.json`);
  }

  private journalFile(page: WorkingSchemaPageRef): Promise<string> {
    return metadataPath(projectPath(page), 'transactions', `${page.pageId}.json`);
  }

  private agentCommitFile(page: WorkingSchemaPageRef, runId: string): Promise<string> {
    if (!/^run_[A-Za-z0-9_-]+$/.test(runId)) throw new Error('Agent Run ID 无效');
    return metadataPath(projectPath(page), 'pages', page.pageId, 'agent-commits', `${runId}.json`);
  }

  async readWorking(page: WorkingSchemaPageRef): Promise<WorkingSchemaFile> {
    return readJson(await this.workingFile(page));
  }

  async readWorkingIfPresent(page: WorkingSchemaPageRef): Promise<WorkingSchemaFile | undefined> {
    return readJsonIfPresent(await this.workingFile(page));
  }

  async writeWorking(page: WorkingSchemaPageRef, value: WorkingSchemaFile): Promise<void> {
    return this.writeJson(await this.workingFile(page), value);
  }

  async readRevision(page: WorkingSchemaPageRef, revisionId: string): Promise<RevisionSnapshot> {
    return readJson(await this.revisionFile(page, revisionId));
  }

  async readRevisionIfPresent(
    page: WorkingSchemaPageRef,
    revisionId: string,
  ): Promise<RevisionSnapshot | undefined> {
    return readJsonIfPresent(await this.revisionFile(page, revisionId));
  }

  // Recheck the file identity on every scan, including after external edits or replacement.
  private readonly metadataIndex = new Map<string, { stamp: string; value: RevisionMetadata }>();

  private async readMetadata(file: string, revisionId: string) {
    const stat = await lstat(file, { bigint: true }).catch((error: unknown) => {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
      throw error;
    });
    if (!stat) return undefined;
    if (stat.isSymbolicLink()) throw invalid('项目内部数据路径不能是符号链接');
    const stamp = [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
    const cached = this.metadataIndex.get(file);
    if (cached?.stamp === stamp) return cached.value;
    const value = await readJsonIfPresent<RevisionMetadata>(file).catch((error: unknown) => {
      if (error instanceof SyntaxError) return undefined;
      throw error;
    });
    if (value?.revisionId !== revisionId || typeof value.createdAt !== 'string') return undefined;
    if (this.metadataIndex.size >= 4096) this.metadataIndex.clear();
    const metadata = revisionMetadata(value);
    this.metadataIndex.set(file, { stamp, value: metadata });
    return metadata;
  }

  private async *revisionMetadataBatches(page: WorkingSchemaPageRef) {
    const directory = await metadataPath(projectPath(page), 'revisions', page.pageId);
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return;
      throw error;
    }
    const revisionFiles = entries.filter((entry) =>
      /^revision_[A-Za-z0-9_-]+\.json$/.test(entry.name),
    );
    for (let index = 0; index < revisionFiles.length; index += 16) {
      const metadataDirectory = await metadataPath(
        projectPath(page),
        'revision-metadata',
        page.pageId,
      );
      yield await Promise.all(
        revisionFiles.slice(index, index + 16).map(async (entry) => {
          if (entry.isSymbolicLink()) throw invalid('项目内部数据路径不能是符号链接');
          const revisionId = entry.name.slice(0, -5);
          const saved = await this.readMetadata(join(metadataDirectory, entry.name), revisionId);
          return saved ?? revisionMetadata(await this.readRevision(page, revisionId));
        }),
      );
    }
  }

  async latestRevisionTimes(page: WorkingSchemaPageRef, hashes: string[]) {
    const requested = new Set(hashes);
    const latest = new Map<string, string>();
    for await (const batch of this.revisionMetadataBatches(page)) {
      for (const { schemaHash, createdAt } of batch) {
        if (requested.has(schemaHash) && createdAt > (latest.get(schemaHash) ?? ''))
          latest.set(schemaHash, createdAt);
      }
    }
    return latest;
  }
  async listRevisions(page: WorkingSchemaPageRef, limit: number, offset: number) {
    const metadata: RevisionMetadata[] = [];
    for await (const batch of this.revisionMetadataBatches(page)) metadata.push(...batch);
    return metadata
      .sort(
        (left, right) =>
          right.createdAt.localeCompare(left.createdAt) ||
          right.revisionId.localeCompare(left.revisionId),
      )
      .slice(offset, offset + limit)
      .map((item) => structuredClone(item));
  }

  async writeRevision(page: WorkingSchemaPageRef, snapshot: RevisionSnapshot): Promise<void> {
    const metadataFile = await metadataPath(
      projectPath(page),
      'revision-metadata',
      page.pageId,
      `${snapshot.revisionId}.json`,
    );
    await this.writeJson(await this.revisionFile(page, snapshot.revisionId), snapshot);
    await this.writeJson(metadataFile, revisionMetadata(snapshot));
  }

  async readJournal(page: WorkingSchemaPageRef): Promise<CommitJournal | undefined> {
    return readJsonIfPresent(await this.journalFile(page));
  }

  async writeJournal(page: WorkingSchemaPageRef, journal: CommitJournal): Promise<void> {
    return this.writeJson(await this.journalFile(page), journal);
  }

  async removeJournal(page: WorkingSchemaPageRef): Promise<void> {
    return rm(await this.journalFile(page), { force: true });
  }

  async readAgentCommit(
    page: WorkingSchemaPageRef,
    runId: string,
  ): Promise<AgentWorkingCommitReceipt | undefined> {
    return readJsonIfPresent(await this.agentCommitFile(page, runId));
  }

  async writeAgentCommit(
    page: WorkingSchemaPageRef,
    receipt: AgentWorkingCommitReceipt,
  ): Promise<void> {
    return this.writeJson(await this.agentCommitFile(page, receipt.runId), receipt);
  }

  async removePage(page: WorkingSchemaPageRef): Promise<void> {
    const [working, revisions, revisionMetadata, journal, receipts] = await Promise.all([
      metadataPath(projectPath(page), 'pages', page.pageId),
      metadataPath(projectPath(page), 'revisions', page.pageId),
      metadataPath(projectPath(page), 'revision-metadata', page.pageId),
      this.journalFile(page),
      metadataPath(projectPath(page), 'apply-receipts', page.pageId),
    ]);
    await Promise.all([
      rm(working, { recursive: true, force: true }),
      rm(revisions, { recursive: true, force: true }),
      rm(revisionMetadata, { recursive: true, force: true }),
      rm(journal, { force: true }),
      rm(receipts, { recursive: true, force: true }),
    ]);
  }
}
