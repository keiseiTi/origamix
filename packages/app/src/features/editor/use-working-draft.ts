import { equalJson } from '@origamix/shared';
import { isMutationRejected, subscribeBackendReady } from '@/services/request';
import type { OrigamixPageSchema } from '@origamix/shared';
import type { WorkingTransaction, WorkingSnapshot } from './working-transaction';
import { createWorkingTransaction } from './create-working-transaction';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { schemaService } from '@/services/schema';

type WorkingState = Awaited<ReturnType<typeof schemaService.workingState>>;

type Session = {
  scope: {
    projectId: string;
    pageId: string;
  };
  active: boolean;
  ready: boolean;
  generation: number;
  draft: OrigamixPageSchema | null;
  savedSchema: OrigamixPageSchema | null;
  workingVersion: number;
  pending: Promise<void> | null;
  timer: number | null;
  failed: boolean;
  uncertainSchema: OrigamixPageSchema | null;
};

export const useWorkingDraft = (
  projectId: string,
  pageId: string,
  readOnly: boolean,
  onWorkingCommitted?: (workingVersion: number, result: WorkingState) => void,
  readyToEdit = true,
  externalWorkingChange: number | symbol | null = null,
) => {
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
        savedSchema: null,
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
          (!session.draft || equalJson(session.draft, session.savedSchema)))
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
          (ownedSession.failed || !equalJson(ownedSession.draft, ownedSession.savedSchema))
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
          !equalJson(ownedSession.draft, ownedSession.savedSchema) &&
          !window.confirm('加载服务器版本会放弃本地未提交的修改，是否继续？')
        )
          return;
        ownedSession.failed = false;
        ownedSession.uncertainSchema = null;
        setFailure(null);
        ownedSession.generation += 1;
        setDirtySession(null);
        ownedSession.draft = result.schema;
        ownedSession.savedSchema = result.schema;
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
  }, [projectId, pageId, sessionRef, externalWorkingChange, retry]);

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
      while (sessionRef.current.active) {
        if (sessionRef.current.pending) {
          await sessionRef.current.pending;
          continue;
        }
        const session = sessionRef.current;
        if (session.uncertainSchema) {
          const candidate = session.uncertainSchema;
          const recovery = schemaService
            .workingState(projectId, pageId)
            .then((working) => {
              if (!session.active) throw new Error('编辑会话已关闭');
              if (
                working.workingVersion === session.workingVersion + 1 &&
                equalJson(working.schema, candidate)
              ) {
                session.workingVersion = working.workingVersion;
                session.savedSchema = working.schema;
                if (equalJson(session.draft, working.schema)) setDirtySession(null);
                onWorkingCommittedRef.current?.(session.workingVersion, working);
              } else if (
                working.workingVersion !== session.workingVersion ||
                !equalJson(working.schema, session.savedSchema)
              ) {
                throw new Error('服务器页面已变化，本地草稿已保留。请核对修改后重试加载');
              }
              session.uncertainSchema = null;
              session.failed = false;
              setFailure(null);
            })
            .finally(() => {
              session.pending = null;
            });
          session.pending = recovery;
          await recovery;
          continue;
        }
        const draft = session.draft;
        if (!draft || equalJson(draft, sessionRef.current.savedSchema)) return;
        if (readOnly) throw new Error('当前页面暂时只读，请稍后再试');
        const candidate = structuredClone(draft);
        const transaction: WorkingTransaction = createWorkingTransaction(
          {
            scope: sessionRef.current.scope,
            workingVersion: sessionRef.current.workingVersion,
            schema: sessionRef.current.savedSchema!,
          },
          candidate,
        );
        const request = schemaService.applyWorkingOperations(
          transaction.scope.projectId,
          transaction.scope.pageId,
          transaction.baseWorkingVersion,
          transaction.operations,
        );
        const operation = request
          .then((result) => {
            if (!sessionRef.current.active) throw new Error('编辑会话已切换，旧请求结果已忽略');
            sessionRef.current.workingVersion = result.workingVersion;
            sessionRef.current.savedSchema = result.schema;
            setDirtySession(equalJson(session.draft, result.schema) ? null : sessionRef);
            sessionRef.current.failed = false;
            setFailure(null);
            onWorkingCommittedRef.current?.(session.workingVersion, result);
          })
          .catch((error: unknown) => {
            if (!isMutationRejected(error)) session.uncertainSchema = candidate;
            throw error;
          })
          .finally(() => {
            if (sessionRef.current.pending === operation) sessionRef.current.pending = null;
          });
        sessionRef.current.pending = operation;
        await operation;
      }
      throw new Error('编辑会话已关闭');
    } catch (reason) {
      if (sessionRef.current.timer !== null) window.clearTimeout(sessionRef.current.timer);
      if (sessionRef.current.active) {
        sessionRef.current.failed = true;
        setFailure({
          sessionRef,
          message: reason instanceof Error ? reason.message : '草稿保存失败，编辑内容已保留',
        });
      }
      throw reason;
    }
  }, [readOnly, sessionRef, projectId, pageId]);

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
    const dirty = !equalJson(schema, sessionRef.current.savedSchema);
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

  const getConfirmedWorking = useCallback(() => {
    const current = sessionRef.current;
    if (
      !current.active ||
      !current.savedSchema ||
      current.failed ||
      !equalJson(current.savedSchema, current.draft)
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
      if (!equalJson(working.schema, current.savedSchema))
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
    getConfirmedWorking,
    error: failure?.sessionRef === sessionRef ? failure.message : (current?.error ?? null),
    flush,
    onChange,
    snapshot,
    acknowledgeWorking,
  };
};
