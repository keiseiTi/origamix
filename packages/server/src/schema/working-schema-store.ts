import { writeJsonAtomically } from '../infrastructure/atomic-file';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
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

const readJson = async <T>(path: string): Promise<T> => {
  return JSON.parse(await readFile(path, 'utf8')) as T;
};

const readJsonIfPresent = async <T>(path: string): Promise<T | undefined> => {
  try {
    return await readJson<T>(path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
};

const revisionMetadata = ({
  revisionId,
  parentRevisionId,
  schemaHash,
  createdAt,
  source,
}: RevisionSnapshot): RevisionMetadata => ({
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

  private async *revisionMetadataBatches(page: WorkingSchemaPageRef) {
    const directory = await metadataPath(projectPath(page), 'revisions', page.pageId);
    let entries: string[];
    try {
      entries = await readdir(directory);
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return;
      throw error;
    }
    const revisionFiles = entries.filter((entry) => /^revision_[A-Za-z0-9_-]+\.json$/.test(entry));
    for (let index = 0; index < revisionFiles.length; index += 16) {
      yield await Promise.all(
        revisionFiles.slice(index, index + 16).map(async (entry) => {
          const snapshotPath = await metadataPath(
            projectPath(page),
            'revisions',
            page.pageId,
            entry,
          );
          const metadataFile = await metadataPath(
            projectPath(page),
            'revision-metadata',
            page.pageId,
            entry,
          );
          const saved = await readJsonIfPresent<RevisionMetadata>(metadataFile).catch(
            (error: unknown) => {
              if (error instanceof SyntaxError) return undefined;
              throw error;
            },
          );
          if (saved?.revisionId === entry.slice(0, -5) && typeof saved.createdAt === 'string')
            return saved;
          return revisionMetadata(await readJson<RevisionSnapshot>(snapshotPath));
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
      .slice(offset, offset + limit);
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
