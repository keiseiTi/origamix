import { toast } from '@/lib/workbench-toast';
import { nanoid } from 'nanoid';
import { useCallback, useEffect, useRef, useState } from 'react';
import { schemaService } from '@/services/schema';
import type { ReloadFromProjectRequest } from '@origamix/shared';
import { pageOperationKey, usePendingOperations } from '@/store/pending-operations';
import { ApiRequestError, isMutationRejected, subscribeBackendReady } from '@/services/request';
import type { useWorkingDraft } from '@/features/editor/use-working-draft';

export type PageApplyStatus =
  | 'loading'
  | 'in_sync'
  | 'draft_unsaved'
  | 'saved_pending_apply'
  | 'external_change'
  | 'result_pending'
  | 'error';

export const usePageApplyState = ({
  projectId,
  pageId,
  externalWorkingChange,
  visualWorkingVersion = 0,
  visualCommit,
  active = true,
  isWeb = false,
  working,
  onSchemaCommitted,
  onWorkingObserved,
}: {
  projectId: string;
  pageId: string;
  externalWorkingChange: number | symbol | null;
  visualWorkingVersion?: number;
  visualCommit?: { version: number; dirty: boolean };
  active?: boolean;
  isWeb?: boolean;
  working: Pick<
    ReturnType<typeof useWorkingDraft>,
    'flush' | 'getConfirmedWorking' | 'acknowledgeWorking'
  >;
  onSchemaCommitted: (signal: number | symbol) => void;
  onWorkingObserved?: (version: number) => void;
}) => {
  const pageKey = pageOperationKey(projectId, pageId);
  const pendingApply = usePendingOperations((state) => state.applies[pageKey]);
  const [applyState, setApplyState] = useState<{
    pageKey: string;
    value: PageApplyStatus;
    reload?: ReloadFromProjectRequest;
    savedRevisionId?: string;
  }>({
    pageKey,
    value: 'loading',
  });
  const pageKeyRef = useRef(pageKey);
  const requests = useRef({ issued: 0, accepted: 0 });
  const consumedVisualCommit = useRef(visualCommit);

  useEffect(() => {
    pageKeyRef.current = pageKey;
    return () => {
      pageKeyRef.current = '';
    };
  }, [pageKey]);

  const applyStatus = pendingApply
    ? 'result_pending'
    : applyState.pageKey === pageKey
      ? applyState.value
      : 'loading';

  const setApplyStatus = useCallback(
    (value: PageApplyStatus, reload?: ReloadFromProjectRequest, savedRevisionId?: string): void =>
      setApplyState({ pageKey, value, reload, savedRevisionId }),
    [pageKey],
  );

  const refreshApplyState = useCallback(async (): Promise<void> => {
    const requestPageKey = pageOperationKey(projectId, pageId);
    const requestState = requests.current;
    const sequence = ++requestState.issued;
    const publish = (
      value: PageApplyStatus,
      version?: number,
      reload?: ReloadFromProjectRequest,
      savedRevisionId?: string,
    ) => {
      if (pageKeyRef.current !== requestPageKey || sequence <= requestState.accepted) return;
      requestState.accepted = sequence;
      if (version !== undefined) onWorkingObserved?.(version);
      setApplyStatus(value, reload, savedRevisionId);
    };
    try {
      if (isWeb) {
        const working = await schemaService.workingState(projectId, pageId);
        publish(
          working.workingHash === working.savedSchemaHash ? 'in_sync' : 'draft_unsaved',
          working.workingVersion,
        );
        return;
      }
      const state = await schemaService.applyState(projectId, pageId);
      publish(
        state.status,
        state.workingVersion,
        {
          expectedWorkingVersion: state.workingVersion,
          expectedTargetHash: state.targetSchemaHash,
        },
        state.savedRevisionId,
      );
    } catch {
      publish('error');
    }
  }, [isWeb, onWorkingObserved, pageId, projectId, setApplyStatus]);

  useEffect(() => {
    if (!active) return;
    const requestState = requests.current;
    const initial = window.setTimeout(() => void refreshApplyState(), 0);
    return () => {
      // Invalidate responses immediately when the page or Revision changes.
      requestState.accepted = ++requestState.issued;
      window.clearTimeout(initial);
    };
  }, [active, refreshApplyState, externalWorkingChange, visualWorkingVersion]);

  useEffect(() => {
    if (!isWeb || !visualCommit || consumedVisualCommit.current === visualCommit) return;
    consumedVisualCommit.current = visualCommit;
    const externalVersion = typeof externalWorkingChange === 'number' ? externalWorkingChange : 0;
    if (externalVersion > visualCommit.version) return;
    requests.current.accepted = ++requests.current.issued;
    const sequence = requests.current.accepted;
    queueMicrotask(() => {
      if (pageKeyRef.current === pageKey && requests.current.accepted === sequence)
        setApplyStatus(visualCommit.dirty ? 'draft_unsaved' : 'in_sync');
    });
  }, [isWeb, visualCommit, externalWorkingChange, pageKey, setApplyStatus]);

  useEffect(() => {
    if (!active) return;
    return subscribeBackendReady(() => void refreshApplyState());
  }, [active, refreshApplyState]);

  const applyPage = async (): Promise<void> => {
    const requestPageKey = pageOperationKey(projectId, pageId);
    const displayed =
      applyState.pageKey === requestPageKey &&
      applyState.value === 'saved_pending_apply' &&
      applyState.savedRevisionId &&
      applyState.reload
        ? {
            revisionId: applyState.savedRevisionId,
            workingVersion: applyState.reload.expectedWorkingVersion,
          }
        : null;
    const operations = usePendingOperations.getState();
    if (pageKeyRef.current !== requestPageKey) return;
    const previousRequest = operations.applies[requestPageKey];
    if (previousRequest?.inFlight) throw new Error('应用请求仍在处理中，请稍后重试');
    const request = previousRequest ?? (displayed && { ...displayed, clientRequestId: nanoid() });
    if (!request) throw new Error('请刷新应用状态后重新确认');
    operations.setApply(requestPageKey, { ...request, inFlight: true });
    let attempted = false;
    try {
      if (!previousRequest) await working.flush();
      if (pageKeyRef.current !== requestPageKey) {
        operations.finishApply(requestPageKey, request.clientRequestId, !previousRequest);
        return;
      }
      attempted = true;
      await schemaService.apply(
        projectId,
        pageId,
        request.revisionId,
        request.workingVersion,
        request.clientRequestId,
      );
      operations.finishApply(requestPageKey, request.clientRequestId, true);
      if (pageKeyRef.current !== requestPageKey) return;
      toast.add({ title: '已应用到项目', type: 'success' });
      await refreshApplyState();
    } catch (error) {
      const rejected = !attempted || isMutationRejected(error);
      if (pageKeyRef.current === requestPageKey)
        setApplyStatus(rejected ? 'error' : 'result_pending');
      operations.finishApply(requestPageKey, request.clientRequestId, rejected);
      if (rejected && pageKeyRef.current === requestPageKey) await refreshApplyState();
      throw error;
    }
  };

  const saveVersion = async (): Promise<void> => {
    const requestPageKey = pageOperationKey(projectId, pageId);
    await working.flush();
    if (pageKeyRef.current !== requestPageKey) return;
    const current = working.getConfirmedWorking();
    if (!current || current.scope.projectId !== projectId || current.scope.pageId !== pageId)
      throw new Error('页面尚未加载，请稍后再保存');
    const saved = await schemaService
      .saveRevision(projectId, pageId, current.workingVersion)
      .catch((error: unknown) => {
        if (
          error instanceof ApiRequestError &&
          error.status === 409 &&
          pageKeyRef.current === requestPageKey
        )
          onSchemaCommitted(Symbol('save conflict'));
        throw error;
      });
    if (pageKeyRef.current !== requestPageKey) return;
    working.acknowledgeWorking({
      scope: { projectId, pageId },
      schema: saved.schema,
      workingVersion: saved.workingVersion,
    });
    toast.add({ title: '已保存', type: 'success' });
    // Saving a checkpoint advances Working metadata without resetting canvas/history.
    await refreshApplyState();
  };

  const reloadFromProject = async (): Promise<void> => {
    const requestPageKey = pageOperationKey(projectId, pageId);
    if (
      applyState.pageKey !== requestPageKey ||
      applyState.value !== 'external_change' ||
      !applyState.reload
    )
      throw new Error('请刷新项目状态后重新确认');
    const result = await schemaService
      .reloadFromProject(projectId, pageId, applyState.reload)
      .catch(async (error: unknown) => {
        if (pageKeyRef.current === requestPageKey) await refreshApplyState();
        throw error;
      });
    if (pageKeyRef.current !== requestPageKey) return;
    onSchemaCommitted(result.workingVersion);
  };

  const undoAgentChange = async (conversationId: string, runId: string, version: number) => {
    const key = pageOperationKey(projectId, pageId);
    await working.flush();
    if (pageKeyRef.current !== key) throw new Error('页面已切换');
    try {
      const result = await schemaService.undoAgentChange(
        { projectId, pageId, conversationId, runId },
        version,
      );
      if (pageKeyRef.current === key) onSchemaCommitted(result.workingVersion);
    } catch (error) {
      if (pageKeyRef.current === key && !isMutationRejected(error)) {
        const latest = await schemaService.workingState(projectId, pageId);
        if (pageKeyRef.current === key && latest.workingVersion !== version)
          onSchemaCommitted(latest.workingVersion);
      }
      throw error;
    }
  };

  const restoreRevision = async (revisionId: string, expectedVersion: number): Promise<void> => {
    const requestPageKey = pageOperationKey(projectId, pageId);
    await working.flush();
    if (pageKeyRef.current !== requestPageKey) return;
    const current = await schemaService.workingState(projectId, pageId);
    if (pageKeyRef.current !== requestPageKey) return;
    if (current.workingVersion !== expectedVersion)
      throw new Error('草稿已更新，请重新查看差异后再恢复。');
    const restored = await schemaService.restoreRevision(
      projectId,
      pageId,
      revisionId,
      current.workingVersion,
    );
    if (pageKeyRef.current !== requestPageKey) return;
    onSchemaCommitted(restored.workingVersion);
  };

  return {
    applyStatus,
    refreshApplyState,
    saveVersion,
    applyPage,
    reloadFromProject,
    undoAgentChange,
    restoreRevision,
  };
};
