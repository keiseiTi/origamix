import { AgentEngineError, type AgentEngineRequest } from './agent-engine';

// The overall deadline includes tool execution. The idle deadline applies only to a provider stream.
export const createRequestLifetime = () => {
  const controller = new AbortController();
  let timedOut = false;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const stopWatching = () => {
    clearTimeout(idleTimer);
    idleTimer = undefined;
  };
  return {
    signal: controller.signal,
    get timedOut() {
      return timedOut;
    },
    abort: (error: AgentEngineError) => controller.abort(error),
    watchStream: () => {
      if (idleTimer) idleTimer.refresh();
      else
        idleTimer = setTimeout(() => {
          controller.abort(new AgentEngineError('TIMEOUT', '模型连续 3 分钟未返回数据', true));
        }, 180_000);
    },
    refreshStream: () => idleTimer?.refresh(),
    stopWatching,
    start: (
      { signal, timeoutMs }: Pick<AgentEngineRequest, 'signal' | 'timeoutMs'>,
      onAbort: () => void,
    ) => {
      const forwardAbort = () => controller.abort(signal?.reason);
      controller.signal.addEventListener('abort', onAbort, { once: true });
      if (signal?.aborted) forwardAbort();
      else signal?.addEventListener('abort', forwardAbort, { once: true });
      const timer = timeoutMs
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeoutMs)
        : undefined;
      return () => {
        stopWatching();
        clearTimeout(timer);
        signal?.removeEventListener('abort', forwardAbort);
        controller.signal.removeEventListener('abort', onAbort);
      };
    },
  };
};
