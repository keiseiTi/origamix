import { ApiRequestError } from '@/services/request';
import { useBackendServices } from '@/services/context';
import { equalJson } from '@origamix/shared';

import type { OrigamixPageSchema } from '@origamix/shared';
import type { WorkingSnapshot } from './working-transaction';
import { flushWorkingDraft, type Session, type WorkingState } from './working-draft-sync';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export const useWorkingDraft = (
  projectId: string,
  pageId: string,
  readOnly: boolean,
  onWorkingCommitted?: (workingVersion: number, result: WorkingState) => void,
  readyToEdit = true,
  externalWorkingChange: number | symbol | null = null,
) => {
  const {
    schemaService,
    client: { subscribeBackendReady },
  } = useBackendServices();
  // A new ref cell per scope isolates queues even when an old request is pending.
  const sessionRef = useMemo<{
    current: Session;
  }>(
    () => ({
      current: {
        scope: { projectId, pageId },
        active: false,
        ready: false,
        generation: 0,
        draft: null,
        confirmedWorkingSchema: null,
        workingVersion: 0,
        pending: null,
        timer: null,
        failed: false,
        uncertainSchema: null,
      },
    }),
    [projectId, pageId],
  );
  const [loaded, setLoaded] = useState<{
    sessionRef: {
      current: Session;
    };
    initial: WorkingState | null;
    refreshKey: number | symbol | null;
    error: string | null;
  } | null>(null);
  const [failure, setFailure] = useState<{
    sessionRef: {
      current: Session;
    };
    message: string;
    conflict: boolean;
  } | null>(null);

  const onWorkingCommittedRef = useRef(onWorkingCommitted);

  useEffect(() => {
    onWorkingCommittedRef.current = onWorkingCommitted;
  }, [onWorkingCommitted]);

  const explicitReload = useRef(false);
  const [dirtySession, setDirtySession] = useState<typeof sessionRef | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const ownedSession = sessionRef.current;
    ownedSession.active = true;
    return () => {
      ownedSession.active = false;
      ownedSession.ready = false;
      if (ownedSession.timer !== null) window.clearTimeout(ownedSession.timer);
    };
  }, [sessionRef]);

  useEffect(() => {
    const guardUnload = (event: BeforeUnloadEvent) => {
      const session = sessionRef.current;
      if (
        !session.active ||
        (!session.pending &&
          !session.uncertainSchema &&
          (!session.draft || equalJson(session.draft, session.confirmedWorkingSchema)))
      )
        return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', guardUnload);
    return () => window.removeEventListener('beforeunload', guardUnload);
  }, [sessionRef]);

  useEffect(() => {
    let active = true;
    const ownedSession = sessionRef.current;
    let sequence = 0;
    const explicit = explicitReload.current;
    explicitReload.current = false;
    const load = async () => {
      const request = ++sequence;
      try {
        if (ownedSession.pending) await ownedSession.pending;
        if (!active || request !== sequence) return;
        if (
          !explicit &&
          typeof externalWorkingChange === 'number' &&
          ownedSession.workingVersion >= externalWorkingChange
        ) {
          setLoaded((previous) =>
            previous?.sessionRef === sessionRef
              ? { ...previous, refreshKey: externalWorkingChange }
              : previous,
          );
          return;
        }
        if (
          !explicit &&
          typeof externalWorkingChange === 'number' &&
          ownedSession.draft &&
          !equalJson(ownedSession.draft, ownedSession.confirmedWorkingSchema)
        ) {
          ownedSession.failed = true;
          if (ownedSession.timer !== null) window.clearTimeout(ownedSession.timer);
          setFailure({
            sessionRef,
            conflict: true,
            message: '共享页面已更新，请核对本地修改后加载最新版本',
          });
          setLoaded((previous) =>
            previous ? { ...previous, refreshKey: externalWorkingChange } : previous,
          );
          return;
        }
        if (
          !explicit &&
          (ownedSession.failed ||
            !equalJson(ownedSession.draft, ownedSession.confirmedWorkingSchema))
        )
          throw new Error('Working 已更新，本地草稿已保留；请先重试保存草稿，再重试加载');
        const draftBeforeRead = ownedSession.draft;
        const baseVersion = ownedSession.workingVersion;
        const result = await schemaService.workingState(projectId, pageId);
        if (!active || request !== sequence) return;
        // Editing may have continued while the read was in flight.
        if (
          ownedSession.workingVersion !== baseVersion ||
          ownedSession.pending ||
          ownedSession.draft !== draftBeforeRead
        )
          throw new Error('加载期间出现本地编辑，草稿已保留，请重试加载');
        if (
          explicit &&
          ownedSession.draft &&
          !equalJson(ownedSession.draft, result.schema) &&
          !equalJson(ownedSession.draft, ownedSession.confirmedWorkingSchema) &&
          !window.confirm('加载服务器版本会放弃本地未提交的修改，是否继续？')
        )
          return;
        ownedSession.failed = false;
        ownedSession.uncertainSchema = null;
        setFailure(null);
        ownedSession.generation += 1;
        setDirtySession(null);
        ownedSession.draft = result.schema;
        ownedSession.confirmedWorkingSchema = result.schema;
        ownedSession.workingVersion = result.workingVersion;
        setLoaded({ sessionRef, initial: result, refreshKey: externalWorkingChange, error: null });
      } catch (reason) {
        if (active && request === sequence)
          setLoaded((previous) => ({
            sessionRef,
            initial: previous?.sessionRef === sessionRef ? previous.initial : null,
            refreshKey: externalWorkingChange,
            error: reason instanceof Error ? reason.message : '无法读取 Schema',
          }));
      }
    };
    void load();
    const unsubscribe = subscribeBackendReady(() => {
      // A retained local draft must never be replaced by recovery reads.
      if (!ownedSession.draft) void load();
    });
    return () => {
      unsubscribe();
      active = false;
    };
  }, [
    projectId,
    pageId,
    sessionRef,
    externalWorkingChange,
    retry,
    subscribeBackendReady,
    schemaService,
  ]);

  useEffect(() => {
    if (!readyToEdit || loaded?.sessionRef !== sessionRef || !loaded.initial) return;
    const ownedSession = sessionRef.current;
    const timer = window.setTimeout(() => {
      ownedSession.ready = ownedSession.active;
    }, 0);
    return () => {
      window.clearTimeout(timer);
      ownedSession.ready = false;
    };
  }, [loaded, sessionRef, readyToEdit]);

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
  }, [readOnly, schemaService, sessionRef]);

  const generation = sessionRef.current.generation;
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
    initial && sessionRef.current.draft
      ? {
          schema: sessionRef.current.draft,
          sessionKey: `${projectId}:${pageId}:${generation}`,
        }
      : null;

  return {
    initial,
    hasLocalEdits: dirtySession === sessionRef,
    loading: !current,
    refreshing: Boolean(current && current.refreshKey !== externalWorkingChange),
    retryLoad: () => {
      explicitReload.current = true;
      setRetry((value) => value + 1);
    },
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
