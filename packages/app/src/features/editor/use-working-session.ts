import { errorMessage } from '@/lib/error-message';
import { useEffect, useMemo, useRef, useState } from 'react';
import { equalJson } from '@origamix/shared';
import { useBackendServices } from '@/services/context';
import type { Session, WorkingState } from './working-draft-sync';

// Version notifications may be stale. A manual reload still requires confirmation
// after the server responds if it would replace local edits.
const decideWorkingLoad = (session: Session, change: number | symbol | null, explicit: boolean) => {
  if (explicit) return 'load';
  if (typeof change === 'number' && session.workingVersion >= change) return 'current';
  const dirty = !equalJson(session.draft, session.confirmedWorkingSchema);
  if (typeof change === 'number' && session.draft && dirty) return 'conflict';
  return session.failed || dirty ? 'save-first' : 'load';
};

// Only a successful load advances the canvas generation. Saves keep the editor mounted.
export const useWorkingSession = (
  projectId: string,
  pageId: string,
  readyToEdit: boolean,
  externalWorkingChange: number | symbol | null,
) => {
  const {
    schemaService,
    client: { subscribeBackendReady },
  } = useBackendServices();
  // A new session per scope isolates queues even when an old request is pending.
  const sessionRef = useMemo<{ current: Session }>(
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
  const [canvas, setCanvas] = useState<{
    generation: number;
    schema: WorkingState['schema'];
    dirty: boolean;
  } | null>(null);
  const [loaded, setLoaded] = useState<{
    sessionRef: typeof sessionRef;
    initial: WorkingState | null;
    refreshKey: number | symbol | null;
    error: string | null;
  } | null>(null);
  const [failure, setFailure] = useState<{
    sessionRef: typeof sessionRef;
    message: string;
    conflict: boolean;
  } | null>(null);

  const explicitReload = useRef(false);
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
        const decision = decideWorkingLoad(ownedSession, externalWorkingChange, explicit);
        if (decision === 'conflict') {
          ownedSession.failed = true;
          if (ownedSession.timer !== null) window.clearTimeout(ownedSession.timer);
          setFailure({
            sessionRef,
            conflict: true,
            message: '共享页面已更新，请核对本地修改后加载最新版本',
          });
        }
        if (decision === 'conflict' || decision === 'current') {
          setLoaded((previous) =>
            previous?.sessionRef === sessionRef
              ? { ...previous, refreshKey: externalWorkingChange }
              : previous,
          );
          return;
        }
        if (decision === 'save-first')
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
        setCanvas({
          generation: ownedSession.generation,
          schema: result.schema,
          dirty: false,
        });
        ownedSession.draft = result.schema;
        ownedSession.confirmedWorkingSchema = result.schema;
        ownedSession.workingVersion = result.workingVersion;
        setLoaded({
          sessionRef,
          initial: result,
          refreshKey: externalWorkingChange,
          error: null,
        });
      } catch (reason) {
        if (active && request === sequence)
          setLoaded((previous) => ({
            sessionRef,
            initial: previous?.sessionRef === sessionRef ? previous.initial : null,
            refreshKey: externalWorkingChange,
            error: errorMessage(reason, '无法读取 Schema'),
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

  const current = loaded?.sessionRef === sessionRef ? loaded : null;
  const initial = current?.initial ?? null;
  // Only remounts need the bootstrap guard. A refresh notification alone must not
  // block edits on a canvas that is already accepting input.
  useEffect(() => {
    if (!readyToEdit || !initial) return;
    const ownedSession = sessionRef.current;
    const timer = window.setTimeout(() => {
      ownedSession.ready = ownedSession.active;
    }, 0);
    return () => {
      window.clearTimeout(timer);
      ownedSession.ready = false;
    };
  }, [initial, sessionRef, readyToEdit]);

  return {
    sessionRef,
    canvas,
    setCanvas,
    initial,
    loading: !current,
    refreshing: Boolean(current && current.refreshKey !== externalWorkingChange),
    conflict: failure?.sessionRef === sessionRef && failure.conflict,
    error: failure?.sessionRef === sessionRef ? failure.message : (current?.error ?? null),
    setFailure,
    retryLoad: () => {
      explicitReload.current = true;
      setRetry((value) => value + 1);
    },
  };
};
