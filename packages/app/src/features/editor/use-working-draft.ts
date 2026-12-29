import { useWorkingSession } from './use-working-session';
import { ApiRequestError } from '@/services/request';
import { useBackendServices } from '@/services/context';
import { equalJson } from '@origamix/shared';

import type { OrigamixPageSchema } from '@origamix/shared';
import type { WorkingSnapshot } from './working-transaction';
import { flushWorkingDraft, type WorkingState } from './working-draft-sync';
import { useCallback, useEffect, useRef } from 'react';

export const useWorkingDraft = (
  projectId: string,
  pageId: string,
  readOnly: boolean,
  onWorkingCommitted?: (workingVersion: number, result: WorkingState) => void,
  readyToEdit = true,
  externalWorkingChange: number | symbol | null = null,
) => {
  const { schemaService } = useBackendServices();
  const {
    sessionRef,
    canvas,
    setCanvas,
    loaded,
    failure,
    setFailure,
    dirtySession,
    setDirtySession,
    retryLoad,
  } = useWorkingSession(projectId, pageId, readyToEdit, externalWorkingChange);
  const onWorkingCommittedRef = useRef(onWorkingCommitted);

  useEffect(() => {
    onWorkingCommittedRef.current = onWorkingCommitted;
  }, [onWorkingCommitted]);

  const flush = useCallback(async (): Promise<void> => {
    if (sessionRef.current.timer !== null) {
      window.clearTimeout(sessionRef.current.timer);
      sessionRef.current.timer = null;
    }
    try {
      await flushWorkingDraft(schemaService, sessionRef.current, readOnly, {
        onConfirmed: (working) => {
          setDirtySession(equalJson(sessionRef.current.draft, working.schema) ? null : sessionRef);
          onWorkingCommittedRef.current?.(working.workingVersion, working);
        },
        onRecovered: () => setFailure(null),
      });
    } catch (reason) {
      if (sessionRef.current.timer !== null) window.clearTimeout(sessionRef.current.timer);
      if (sessionRef.current.active) {
        sessionRef.current.failed = true;
        setFailure({
          sessionRef,
          conflict: reason instanceof ApiRequestError && reason.status === 409,
          message: reason instanceof Error ? reason.message : '草稿保存失败，编辑内容已保留',
        });
      }
      throw reason;
    }
  }, [readOnly, schemaService, sessionRef, setDirtySession, setFailure]);

  const generation = canvas?.generation;
  const onChange = (
    schema: OrigamixPageSchema,
    options?: {
      immediate: boolean;
    },
  ): void => {
    if (
      generation !== sessionRef.current.generation ||
      !sessionRef.current.active ||
      !sessionRef.current.ready ||
      readOnly
    )
      return;
    sessionRef.current.draft = schema;
    setCanvas({ generation, schema });
    const dirty = !equalJson(schema, sessionRef.current.confirmedWorkingSchema);
    setDirtySession(dirty ? sessionRef : null);
    if (!dirty) return;
    if (sessionRef.current.timer !== null) window.clearTimeout(sessionRef.current.timer);
    // A failed/ambiguous write needs an explicit flush; typing does not replay it.
    if (!sessionRef.current.failed)
      sessionRef.current.timer = window.setTimeout(
        () => void flush().catch(() => undefined),
        options?.immediate ? 0 : 700,
      );
  };

  const readLocalDraft = useCallback(() => {
    const current = sessionRef.current;
    return current.active &&
      current.draft &&
      !equalJson(current.draft, current.confirmedWorkingSchema)
      ? current.draft
      : null;
  }, [sessionRef]);

  const getConfirmedWorking = useCallback(() => {
    const current = sessionRef.current;
    if (
      !current.active ||
      !current.confirmedWorkingSchema ||
      current.failed ||
      !equalJson(current.confirmedWorkingSchema, current.draft)
    )
      return null;
    return {
      scope: current.scope,
      workingVersion: current.workingVersion,
    };
  }, [sessionRef]);

  const acknowledgeWorking = useCallback(
    (working: WorkingSnapshot): void => {
      const current = sessionRef.current;
      if (
        !current.active ||
        working.scope.projectId !== current.scope.projectId ||
        working.scope.pageId !== current.scope.pageId ||
        working.workingVersion <= current.workingVersion
      )
        return;
      if (!equalJson(working.schema, current.confirmedWorkingSchema))
        throw new Error('页面内容已变化，本地草稿已保留，请重新加载');
      current.workingVersion = working.workingVersion;
    },
    [sessionRef],
  );

  const current = loaded?.sessionRef === sessionRef ? loaded : null;
  const initial = current?.initial ?? null;
  // A canvas mount consumes the retained draft; ordinary saves do not change
  // this identity or reset the currently mounted editor's history.
  const snapshot =
    initial && canvas
      ? {
          schema: canvas.schema,
          sessionKey: `${projectId}:${pageId}:${generation}`,
        }
      : null;

  return {
    initial,
    hasLocalEdits: dirtySession === sessionRef,
    loading: !current,
    refreshing: Boolean(current && current.refreshKey !== externalWorkingChange),
    retryLoad,
    readLocalDraft,
    getConfirmedWorking,
    conflict: failure?.sessionRef === sessionRef && failure.conflict,
    error: failure?.sessionRef === sessionRef ? failure.message : (current?.error ?? null),
    flush,
    onChange,
    snapshot,
    acknowledgeWorking,
  };
};
