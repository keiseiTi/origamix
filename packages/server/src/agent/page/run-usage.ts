import type {
  AgentUsageRepository,
  ModelTurn,
  ReportedUsage,
} from '../usage/agent-usage-repository';
import type { AgentModelUsageMetrics } from '../model/agent-engine';

export interface RunUsageSinks {
  recordReportedUsage?: AgentUsageRepository['record'];
  recordModelUsage?: (runId: string, requestIndex: number, metrics: AgentModelUsageMetrics) => void;
}

export const createRunUsageRecorder = (sinks: RunUsageSinks, runId: string, modelRef: string) => {
  // Re-save the bounded history with totals so a transient failure heals on the next turn.
  const modelTurns: ModelTurn[] = [];

  const reportedUsage: ReportedUsage = {
    reportedInputTokens: 0,
    reportedOutputTokens: 0,
    fullyReportedCalls: 0,
  };
  return async (metrics: AgentModelUsageMetrics, modelCalls: number) => {
    const modelRequestIndex = modelTurns.length + 1;

    modelTurns.push({
      ...metrics,
      requestIndex: modelRequestIndex,
      modelRef,
      recordedAt: new Date().toISOString(),
    });
    if (!metrics.inputUsageEstimated) reportedUsage.reportedInputTokens += metrics.inputTokens;
    if (!metrics.outputUsageEstimated) reportedUsage.reportedOutputTokens += metrics.outputTokens;
    if (!metrics.inputUsageEstimated && !metrics.outputUsageEstimated)
      reportedUsage.fullyReportedCalls += 1;
    try {
      await sinks.recordReportedUsage?.(runId, reportedUsage, modelCalls, modelTurns);
    } catch {
      // Keep editing available. The final budget metrics still flag missing usage.
    }
    try {
      sinks.recordModelUsage?.(runId, modelRequestIndex, metrics);
    } catch {
      // Diagnostics must not interrupt a page edit or expose logger errors.
    }
  };
};
