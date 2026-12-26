import { useWorkbench } from '@/store/workbench';
import { useBackendServices } from '@/services/context';
import { createRevisionActions } from './page-revision-actions';
import { toast } from '@/lib/workbench-toast';
import { nanoid } from 'nanoid';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { ReloadFromProjectRequest } from '@origamix/shared';
import { pageOperationKey } from '@/store/pending-operations';
import { isMutationRejected } from '@/services/request';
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
  exportsZip = false,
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
  exportsZip?: boolean;
  working: Pick<
    ReturnType<typeof useWorkingDraft>,
    'flush' | 'getConfirmedWorking' | 'acknowledgeWorking'
  >;
  onSchemaCommitted: (signal: number | symbol) => void;
  onWorkingObserved?: (version: number) => void;
}) => {
  const { usePendingOperations } = useWorkbench();
  const {
    schemaService,
    client: { subscribeBackendReady },
  } = useBackendServices();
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
      if (exportsZip) {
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
  }, [exportsZip, onWorkingObserved, pageId, projectId, schemaService, setApplyStatus]);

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
    if (!exportsZip || !visualCommit || consumedVisualCommit.current === visualCommit) return;
    consumedVisualCommit.current = visualCommit;
    const externalVersion = typeof externalWorkingChange === 'number' ? externalWorkingChange : 0;
    if (externalVersion > visualCommit.version) return;
    requests.current.accepted = ++requests.current.issued;
    const sequence = requests.current.accepted;
    queueMicrotask(() => {
      if (pageKeyRef.current === pageKey && requests.current.accepted === sequence)
        setApplyStatus(visualCommit.dirty ? 'draft_unsaved' : 'in_sync');
    });
  }, [exportsZip, visualCommit, externalWorkingChange, pageKey, setApplyStatus]);

  useEffect(() => {
    if (!active) return;
    return subscribeBackendReady(() => void refreshApplyState());
  }, [active, refreshApplyState, subscribeBackendReady]);

  const applyPage = async (): Promise<void> => {
    if (exportsZip) throw new Error('该项目只支持导出源码');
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

  const reloadFromProject = async (): Promise<void> => {
    if (exportsZip) throw new Error('该项目只支持导出源码');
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

  return {
    applyStatus,
    refreshApplyState,
    // eslint-disable-next-line react-hooks/refs
    ...createRevisionActions(schemaService, {
      projectId,
      pageId,
      working,
      isCurrent: () => pageKeyRef.current === pageKey,
      onSchemaCommitted,
      refreshApplyState,
    }),
    applyPage,
    reloadFromProject,
  };
};
