export const createProjectPageEvents = () => {
  const listeners = new Set<(projectId: string) => void>();
  const notifyProjectPagesChanged = (projectId: string) => {
    for (const listener of listeners) listener(projectId);
  };
  const subscribeProjectPagesChanged = (projectId: string, listener: () => void) => {
    const receive = (changed: string) => {
      if (changed === projectId) listener();
    };
    listeners.add(receive);
    return () => {
      listeners.delete(receive);
    };
  };
  return { notifyProjectPagesChanged, subscribeProjectPagesChanged };
};
