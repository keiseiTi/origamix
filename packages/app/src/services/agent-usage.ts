import type { AgentDailyUsage, AgentPageUsage, AgentUsageScope } from '@origamix/shared';
import { type HttpClient } from './request';

export const usageTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const createAgentUsageService = (client: HttpClient) => {
  const { readRequest } = client;
  const agentUsageService = {
    page: (scope: AgentUsageScope) =>
      readRequest<AgentPageUsage>('/agent/usage/page', { ...scope, timeZone: usageTimeZone() }),
    daily: (days: 1 | 7 | 30, timeZone: string, scope?: AgentUsageScope, detailDate?: string) =>
      readRequest<AgentDailyUsage>('/agent/usage/daily', { days, timeZone, scope, detailDate }),
  };

  return { agentUsageService };
};
