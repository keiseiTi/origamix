import { isFileSchemaPage, type SchemaPageRef } from './schema-contracts';
import type { SchemaStorage } from './schema-storage';
import { notFound, invalid } from '../errors';
import { hashSchema } from './schema-hash';
import { requireCompatibleSchema } from './schema-compatibility';

export interface CommittedRun {
  id: string;
  projectId: string;
  pageId: string;
  status: string;
  baseWorkingVersion: number;
  operationDigest?: string;
  resultWorkingVersion?: number;
  resultWorkingHash?: string;
}

export const readAgentSnapshots = async (
  store: SchemaStorage,
  page: SchemaPageRef,
  run: CommittedRun,
) => {
  if (
    run.pageId !== page.pageId ||
    (!isFileSchemaPage(page) && run.projectId !== page.projectId) ||
    run.status !== 'completed' ||
    !run.operationDigest ||
    run.resultWorkingVersion !== run.baseWorkingVersion + 1
  )
    throw notFound('本次运行没有可查看的修改记录');
  const receipt = await store.readAgentCommit(page, run.id);
  if (!receipt?.snapshots) throw notFound('该运行未保留修改快照');
  const { before, beforeHash, after } = receipt.snapshots;
  if (
    receipt.version !== 1 ||
    !['prepared', 'committed'].includes(receipt.state) ||
    receipt.runId !== run.id ||
    receipt.projectId !== run.projectId ||
    receipt.pageId !== page.pageId ||
    receipt.operationDigest !== run.operationDigest ||
    receipt.baseWorkingVersion !== run.baseWorkingVersion ||
    receipt.resultWorkingVersion !== run.resultWorkingVersion ||
    receipt.resultWorkingHash !== run.resultWorkingHash ||
    hashSchema(requireCompatibleSchema(after)) !== run.resultWorkingHash ||
    hashSchema(requireCompatibleSchema(before)) !== beforeHash ||
    beforeHash === run.resultWorkingHash
  )
    throw invalid('修改快照与运行记录不一致');
  return { before, after };
};
