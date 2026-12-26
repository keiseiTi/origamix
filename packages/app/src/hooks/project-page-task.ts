import { create } from 'zustand';
import type { ProjectAgentRun } from '@origamix/shared';

export type PageDestination = {
  projectId: string;
  mode: 'edit' | 'chat' | 'preview';
  conversationId?: string;
};
type TaskUpdate = { projectId: string; pageId: string; conversationId: string; runId: string };
type Navigation = { projectId: string; pageId: string; conversationId: string };

// Transient signals only. Conversations, messages and commits are read from Server.
export const createTaskSignals = () => {
  const useTaskNavigation = create<{ target?: Navigation }>(() => ({}));
  const pageTaskUpdates = create<{ update?: TaskUpdate }>(() => ({}));
  const projectTaskUpdates = create<{ run?: ProjectAgentRun }>(() => ({}));

  return { useTaskNavigation, pageTaskUpdates, projectTaskUpdates };
};
