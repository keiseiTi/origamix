import { AgentEngineError } from './agent-engine';
import type { RunBudget } from '@origamix/shared';

// One policy for Desktop and Web. Per-request input depends on the active model.
export const DEFAULT_AGENT_RUN_BUDGET = {
  maxModelCalls: 180,
  maxToolCalls: 480,
  maxInputTokens: 6_000_000,
  maxOutputTokens: 384_000,
  maxTotalTokens: 6_384_000,
  maxRequestOutputTokens: 96_000,
  maxDurationMs: 15 * 60_000,
  maxSchemaBytes: 1536 * 1024,
  maxOperationBytes: 768 * 1024,
  maxRepairAttempts: 3,
} satisfies RunBudget;

export const PROJECT_EXECUTION_MINUTES = 90;

export const projectPlanningBudget = (budget: RunBudget): RunBudget => ({
  ...budget,
  maxDurationMs: Math.min(budget.maxDurationMs, 9 * 60_000),
  maxModelCalls: Math.min(budget.maxModelCalls, 18),
  maxRequestOutputTokens: Math.min(budget.maxRequestOutputTokens ?? 24_000, 24_000),
});

export const requestInputLimit = (contextWindow: number) =>
  Number.isSafeInteger(contextWindow) && contextWindow > 0 ? Math.floor(contextWindow * 0.8) : 0;

export class RunBudgetController {
  private inputTokens = 0;
  private reservedInput = 0;
  private modelCalls = 0;
  private toolCalls = 0;
  private outputTokens = 0;
  private repairAttempts = 0;
  private readonly startedAt = Date.now();

  constructor(readonly budget: RunBudget) {}

  beforeRequest(
    estimatedInputTokens: number,
    contextWindow: number,
    providerMaxOutput: number,
  ): number {
    this.assertDuration();
    this.inputTokens += this.reservedInput;
    this.reservedInput = 0;
    const limit = requestInputLimit(contextWindow);
    if (
      !limit ||
      estimatedInputTokens > Math.min(limit, this.budget.maxRequestInputTokens ?? limit)
    )
      this.exceeded('单次输入 Token 预估');
    if (
      this.inputTokens + this.reservedInput + estimatedInputTokens >
      (this.budget.maxInputTokens ?? DEFAULT_AGENT_RUN_BUDGET.maxInputTokens)
    )
      this.exceeded('累计输入 Token');
    const available =
      (this.budget.maxTotalTokens ?? DEFAULT_AGENT_RUN_BUDGET.maxTotalTokens) -
      this.inputTokens -
      this.reservedInput -
      this.outputTokens -
      estimatedInputTokens;
    const output = Math.floor(
      Math.min(
        this.budget.maxRequestOutputTokens ?? DEFAULT_AGENT_RUN_BUDGET.maxRequestOutputTokens,
        this.budget.maxOutputTokens - this.outputTokens,
        available,
        contextWindow - estimatedInputTokens,
        providerMaxOutput,
      ),
    );
    if (!Number.isSafeInteger(output) || output < 1) this.exceeded('模型上下文或剩余 Token');
    this.consumeModelCall();
    this.reservedInput += estimatedInputTokens;
    return output;
  }

  recordUsage(usage: { inputTokens: number; outputTokens: number }): void {
    this.inputTokens += usage.inputTokens > 0 ? usage.inputTokens : this.reservedInput;
    this.reservedInput = 0;
    this.recordOutputTokens(usage.outputTokens);
    if (this.inputTokens > (this.budget.maxInputTokens ?? DEFAULT_AGENT_RUN_BUDGET.maxInputTokens))
      this.exceeded('累计输入 Token');
    if (
      this.inputTokens + this.outputTokens >
      (this.budget.maxTotalTokens ?? DEFAULT_AGENT_RUN_BUDGET.maxTotalTokens)
    )
      this.exceeded('累计 Token');
  }

  consumeModelCall(): void {
    this.assertDuration();
    if (this.modelCalls >= this.budget.maxModelCalls) this.exceeded('模型调用次数');
    this.modelCalls += 1;
  }

  remainingModelCalls(): number {
    return Math.max(0, this.budget.maxModelCalls - this.modelCalls);
  }

  remainingHint(): string {
    const { maxDurationMs, maxInputTokens, maxOutputTokens, maxTotalTokens, maxToolCalls } =
      this.budget;
    const used = this.snapshot();
    const limits = [
      ['时间(ms)', maxDurationMs, used.durationMs],
      ['输入', maxInputTokens ?? DEFAULT_AGENT_RUN_BUDGET.maxInputTokens, used.inputTokens],
      ['输出', maxOutputTokens, used.outputTokens],
      [
        '总 Token',
        maxTotalTokens ?? DEFAULT_AGENT_RUN_BUDGET.maxTotalTokens,
        used.inputTokens + used.outputTokens,
      ],
      ['工具', maxToolCalls, used.toolCalls],
    ] as const;
    const fraction = Math.min(...limits.map(([, max, count]) => (max - count) / max));
    const advice =
      fraction <= 0.15
        ? '立即收尾，提交满足要求的合法结果或说明阻塞原因，禁止虚报完成。'
        : fraction <= 0.3
          ? '优先提交，停止可选预检。'
          : fraction <= 0.5
            ? '减少非必要读取，不扩展任务范围。'
            : '';
    return (
      '剩余预算：' +
      limits.map(([label, max, count]) => label + ' ' + Math.max(0, max - count)).join('，') +
      '。' +
      advice
    );
  }

  consumeToolCall(): void {
    this.assertDuration();
    this.toolCalls += 1;
    if (this.toolCalls > this.budget.maxToolCalls) this.exceeded('工具调用次数');
  }

  recordOutputTokens(tokens: number): void {
    this.outputTokens += Math.max(0, tokens);
    if (this.outputTokens > this.budget.maxOutputTokens) this.exceeded('输出 Token');
  }

  consumeRepair(): void {
    this.repairAttempts += 1;
    if (this.repairAttempts > this.budget.maxRepairAttempts) this.exceeded('Schema 修复次数');
  }

  assertDuration(): void {
    if (Date.now() - this.startedAt > this.budget.maxDurationMs) this.exceeded('运行时长');
  }

  snapshot() {
    return {
      modelCalls: this.modelCalls,
      inputTokens: this.inputTokens + this.reservedInput,
      toolCalls: this.toolCalls,
      outputTokens: this.outputTokens,
      repairAttempts: this.repairAttempts,
      durationMs: Date.now() - this.startedAt,
    };
  }

  private exceeded(subject: string): never {
    throw new AgentEngineError('BUDGET_EXCEEDED', `${subject}已超过本次运行预算`);
  }
}
