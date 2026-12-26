import type { BackendServices } from '@/services/backend';
import { toast } from '@/lib/workbench-toast';

import { ApiRequestError, isMutationRejected } from '@/services/request';
import type { useWorkingDraft } from '@/features/editor/use-working-draft';

export const createRevisionActions = (
  schemaService: BackendServices['schemaService'],
  {
    projectId,
    pageId,
    working,
    isCurrent,
    onSchemaCommitted,
    refreshApplyState,
  }: {
    projectId: string;
    pageId: string;
    working: Pick<
      ReturnType<typeof useWorkingDraft>,
      'flush' | 'getConfirmedWorking' | 'acknowledgeWorking'
    >;
    isCurrent: () => boolean;
    onSchemaCommitted: (signal: number | symbol) => void;
    refreshApplyState: () => Promise<void>;
  },
) => {
  const saveVersion = async (): Promise<void> => {
    await working.flush();
    if (!isCurrent()) return;
    const current = working.getConfirmedWorking();
    if (!current || current.scope.projectId !== projectId || current.scope.pageId !== pageId)
      throw new Error('页面尚未加载，请稍后再保存');
    const saved = await schemaService
      .saveRevision(projectId, pageId, current.workingVersion)
      .catch((error: unknown) => {
        if (error instanceof ApiRequestError && error.status === 409 && isCurrent())
          onSchemaCommitted(Symbol('save conflict'));
        throw error;
      });
    if (!isCurrent()) return;
    working.acknowledgeWorking({
      scope: { projectId, pageId },
      schema: saved.schema,
      workingVersion: saved.workingVersion,
    });
    toast.add({ title: '已保存', type: 'success' });
    // Saving a checkpoint advances Working metadata without resetting canvas/history.
    await refreshApplyState();
  };

  const undoAgentChange = async (conversationId: string, runId: string, version: number) => {
    await working.flush();
    if (!isCurrent()) throw new Error('页面已切换');
    try {
      const result = await schemaService.undoAgentChange(
        { projectId, pageId, conversationId, runId },
        version,
      );
      if (isCurrent()) onSchemaCommitted(result.workingVersion);
    } catch (error) {
      if (isCurrent() && !isMutationRejected(error)) {
        const latest = await schemaService.workingState(projectId, pageId);
        if (isCurrent() && latest.workingVersion !== version)
          onSchemaCommitted(latest.workingVersion);
      }
      throw error;
    }
  };

  const restoreRevision = async (revisionId: string, expectedVersion: number): Promise<void> => {
    await working.flush();
    if (!isCurrent()) return;
    const current = await schemaService.workingState(projectId, pageId);
    if (!isCurrent()) return;
    if (current.workingVersion !== expectedVersion)
      throw new Error('草稿已更新，请重新查看差异后再恢复。');
    const restored = await schemaService.restoreRevision(
      projectId,
      pageId,
      revisionId,
      current.workingVersion,
    );
    if (!isCurrent()) return;
    onSchemaCommitted(restored.workingVersion);
  };

  return { saveVersion, restoreRevision, undoAgentChange };
};
