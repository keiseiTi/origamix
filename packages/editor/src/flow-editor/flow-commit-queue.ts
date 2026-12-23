export const createCommitQueue = (commit: () => void) => {
  // LogicFlow may emit several events inside one model mutation (e.g. deleting
  // a node also deletes edges). Read the completed graph after that mutation.
  let scheduled = false;
  let active = true;
  const scheduleCommit = (): void => {
    if (!active || scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      if (!active) return;
      scheduled = false;
      commit();
    });
  };

  return {
    scheduleCommit,
    dispose: () => {
      active = false;
      if (scheduled) commit();
    },
  };
};
