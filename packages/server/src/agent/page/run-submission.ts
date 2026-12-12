import type { PageAgentOutcome } from '@origamix/shared';
import type { AgentRunStore } from '../persistence/contracts';
import {
  AgentEngineError,
  workingCommitUnconfirmed,
  type AgentEngineEvent,
} from '../model/agent-engine';
import { safeToolError } from '../events/safe-error';
import { persistedTerminalResponse } from './run-settlement';

export const terminalToolName = 'complete_page_run';
export class RunSubmission {
  unconfirmedCommit = false;
  assistantText = '';
  resultWorkingVersion: number | undefined;
  terminalOutcome: PageAgentOutcome | undefined;
  terminalFailure: string | undefined;
  lastTerminalFailure: string | undefined;
  previousSubmission: unknown;

  constructor(private readonly maxBytes: number) {}
  observe(event: AgentEngineEvent) {
    if (event.type === 'tool_start' && event.toolName === terminalToolName) {
      const json = JSON.stringify(event.input);
      if (json && Buffer.byteLength(json, 'utf8') <= this.maxBytes)
        this.previousSubmission = JSON.parse(json) as unknown;
    }
    if (event.type === 'tool_end' && event.toolName === terminalToolName) {
      if (event.isError) {
        this.unconfirmedCommit ||=
          event.result instanceof AgentEngineError &&
          event.result.code === 'WORKING_COMMIT_UNCONFIRMED';
        this.terminalFailure = safeToolError(event.result);
        this.lastTerminalFailure = this.terminalFailure;
        return;
      }
      const terminal = event.result as {
        accepted?: unknown;
        outcome?: unknown;
        response?: unknown;
        resultWorkingVersion?: unknown;
      };
      if (terminal.accepted === true && typeof terminal.outcome === 'string') {
        this.terminalOutcome = terminal.outcome as PageAgentOutcome;
        if (typeof terminal.response === 'string') this.assistantText = terminal.response;
        if (typeof terminal.resultWorkingVersion === 'number') {
          this.resultWorkingVersion = terminal.resultWorkingVersion;
        }
      }
    }
  }
  async reconcile(runs: AgentRunStore, runId: string) {
    // Tool callbacks are transport evidence; the persisted terminal decision is
    // authoritative if a provider adapter delivers its completion event late.
    if (this.unconfirmedCommit) throw workingCommitUnconfirmed();
    if (this.terminalOutcome) return;
    const current = await runs.get(runId);
    const persistedTerminalAccepted =
      current?.status === 'deciding' ||
      current?.status === 'committing' ||
      current?.status === 'completed';
    if (current?.outcome && persistedTerminalAccepted) {
      this.terminalOutcome = current.outcome;
      this.assistantText = persistedTerminalResponse(current.outcomeJson) ?? this.assistantText;
      this.resultWorkingVersion = current.resultWorkingVersion ?? this.resultWorkingVersion;
      return;
    }

    return current;
  }
}
