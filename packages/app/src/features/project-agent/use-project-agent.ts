import { useProjectHistory } from './session/use-project-history';
import { useProjectSubmission } from './session/use-project-submission';
import { useProjectPages } from './session/use-project-pages';

export const useProjectAgent = (projectId: string, active: boolean) => {
  const history = useProjectHistory(projectId, active);
  const refreshPages = useProjectPages(projectId, history.runs);
  const submission = useProjectSubmission(projectId, active, history);
  return {
    ...submission,
    refreshPages,
    runs: history.runs,
    activeRun: history.activeRun,
    loading: history.loading,
    historyReady: history.historyReady,
    failure: history.failure,
    conversationId: history.conversationId,
    conversations: history.conversations,
    loadEarlier: history.loadEarlier,
    loadMore: history.loadMore,
    loadingMore: history.loadingMore,
    moreFailure: history.moreFailure,
    retryLoad: history.retryLoad,
    retryStatus: history.retryStatus,
  };
};
