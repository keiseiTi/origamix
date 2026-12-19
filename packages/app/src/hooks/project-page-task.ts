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
export const useTaskNavigation = create<{ target?: Navigation }>(() => ({}));
export const pageTaskUpdates = create<{ update?: TaskUpdate }>(() => ({}));
export const projectTaskUpdates = create<{ run?: ProjectAgentRun }>(() => ({}));
