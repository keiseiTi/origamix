import { Type } from '@sinclair/typebox';
import { CompletePageRunToolParametersSchema } from '@origamix/shared';
import type { AgentEngineTool } from './agent-engine';
import { invalid } from '../../errors';

const fields = CompletePageRunToolParametersSchema.properties;
const strict = { additionalProperties: false };
const complete = 'complete_page_run';
export const canonicalToolName = (name: string) =>
  name === 'generate_component_draft' ||
  name === 'request_clarification' ||
  name === 'finish_page_run'
    ? complete
    : name;

// Present narrow choices to the model. All three use the same registered,
// audited terminal tool, including its authority check and validationId lookup.
export const providerTools = (tool: AgentEngineTool): AgentEngineTool[] => {
  if (!tool.pageTerminal) return [tool];
  return [
    {
      ...tool,
      description:
        '修改页面。outcome=apply_changes，提交完整 operations、预检成功的 validationId 或已分批构建的 workspaceVersion，三选一。response 为用户可见回复。',
      parameters: Type.Object(
        {
          outcome: Type.Literal('apply_changes'),
          operations: fields.operations,
          workspaceVersion: Type.Optional(Type.Integer({ minimum: 1 })),
          validationId: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
          response: Type.String({ minLength: 1, maxLength: 40000 }),
          answeredQuestion: fields.answeredQuestion,
        },
        strict,
      ),
    },
    {
      name: 'request_clarification',
      description: '关键条件缺失时立即提问。仅选择已有元素时传真实 candidates，不修改页面。',
      parameters: Type.Object(
        { question: Type.String({ minLength: 1, maxLength: 2000 }), candidates: fields.candidates },
        strict,
      ),
      execute: async (raw, signal) =>
        tool.execute({ ...(raw as object), outcome: 'needs_clarification' }, signal),
    },
    {
      name: 'finish_page_run',
      description:
        '仅回答 answer_only；无需修改 no_change_needed 必填 reason；拒绝 refused 必填 reasonCode。',
      parameters: Type.Object(
        {
          outcome: Type.Union([
            Type.Literal('answer_only'),
            Type.Literal('no_change_needed'),
            Type.Literal('refused'),
          ]),
          response: Type.String({ minLength: 1, maxLength: 40000 }),
          reason: fields.reason,
          reasonCode: fields.reasonCode,
        },
        strict,
      ),
      execute: async (raw, signal) => {
        if (
          !raw ||
          typeof raw !== 'object' ||
          !('outcome' in raw) ||
          !['answer_only', 'no_change_needed', 'refused'].includes(String(raw.outcome))
        )
          throw invalid('请选择有效的非写入终态');
        return tool.execute(raw, signal);
      },
    },
  ];
};
