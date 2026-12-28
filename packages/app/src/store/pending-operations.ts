import { create } from 'zustand';
import type {
  CreateAgentRunRequest,
  ProjectAgentDecision,
  ProjectAgentResume,
  ProjectAgentStart,
} from '@origamix/shared';

export const pageOperationKey = (projectId: string, pageId: string): string =>
  JSON.stringify([projectId, pageId]);

type ApplyRequest = {
  revisionId: string;
  workingVersion: number;
  clientRequestId: string;
  inFlight: boolean;
};
type AgentRequest = { input: CreateAgentRunRequest; inFlight: boolean };
type ProjectAgentRequest = { input: ProjectAgentStart; inFlight: boolean };

export type ProjectRunAction = {
  before: string;
  inFlight: boolean;
} & (
  { kind: 'resume'; input: ProjectAgentResume } | { kind: 'decide'; input: ProjectAgentDecision }
);

export interface PendingOperations {
  applies: Record<string, ApplyRequest>;
  agents: Record<string, AgentRequest>;
  agentPreparations: Record<string, string>;
  projectAgents: Record<string, ProjectAgentRequest>;
  projectRunActions: Record<string, ProjectRunAction>;
  setProjectRunAction: (action: ProjectRunAction) => void;
  finishProjectRunAction: (action: ProjectRunAction, confirmed: boolean) => void;
  setProjectAgent: (request: ProjectAgentRequest) => void;
  finishProjectAgent: (projectId: string, requestId: string, confirmed: boolean) => void;
  setApply: (key: string, request: ApplyRequest) => void;
  finishApply: (key: string, requestId: string, confirmed: boolean) => void;
  setAgent: (key: string, request: AgentRequest) => void;
  finishAgent: (key: string, requestId: string, confirmed: boolean) => void;
  reserveAgent: (key: string, preparationId: string) => boolean;
  finishAgentPreparation: (key: string, preparationId: string) => void;
}

// Window memory only. Unmounting a view must not discard an unresolved mutation.
// Settled requests are removed; uncertain requests survive until explicit retry.
export const createPendingOperations = () =>
  create<PendingOperations>((set, get) => ({
    applies: {},
    agents: {},
    agentPreparations: {},
    projectAgents: {},
    projectRunActions: {},
    setProjectRunAction: (action) =>
      set((state) => ({
        projectRunActions: { ...state.projectRunActions, [action.input.projectId]: action },
      })),
    finishProjectRunAction: (action, confirmed) =>
      set((state) => {
        const projectId = action.input.projectId;
        if (state.projectRunActions[projectId] !== action) return state;
        const projectRunActions = { ...state.projectRunActions };
        if (confirmed) delete projectRunActions[projectId];
        else projectRunActions[projectId] = { ...action, inFlight: false };
        return { projectRunActions };
      }),
    setProjectAgent: (request) =>
      set((state) => ({
        projectAgents: { ...state.projectAgents, [request.input.projectId]: request },
      })),
    finishProjectAgent: (projectId, requestId, confirmed) =>
      set((state) => {
        const request = state.projectAgents[projectId];
        if (request?.input.clientRequestId !== requestId) return state;
        const projectAgents = { ...state.projectAgents };
        if (confirmed) delete projectAgents[projectId];
        else projectAgents[projectId] = { ...request, inFlight: false };
        return { projectAgents };
      }),
    reserveAgent: (key, preparationId) => {
      if (get().agents[key] || get().agentPreparations[key]) return false;
      set((state) => ({
        agentPreparations: { ...state.agentPreparations, [key]: preparationId },
      }));
      return true;
    },
    finishAgentPreparation: (key, preparationId) =>
      set((state) => {
        if (state.agentPreparations[key] !== preparationId) return state;
        const agentPreparations = { ...state.agentPreparations };
        delete agentPreparations[key];
        return { agentPreparations };
      }),
    setApply: (key, request) => set((state) => ({ applies: { ...state.applies, [key]: request } })),
    finishApply: (key, requestId, confirmed) =>
      set((state) => {
        const request = state.applies[key];
        if (request?.clientRequestId !== requestId) return state;
        const applies = { ...state.applies };
        if (confirmed) delete applies[key];
        else applies[key] = { ...request, inFlight: false };
        return { applies };
      }),
    setAgent: (key, request) => set((state) => ({ agents: { ...state.agents, [key]: request } })),
    finishAgent: (key, requestId, confirmed) =>
      set((state) => {
        const request = state.agents[key];
        if (request?.input.clientRequestId !== requestId) return state;
        const agents = { ...state.agents };
        if (confirmed) delete agents[key];
        else agents[key] = { ...request, inFlight: false };
        return { agents };
      }),
  }));
