import { Type } from '@sinclair/typebox';
import { invalid } from '../../errors';
import type { AgentEngineTool } from '../model/agent-engine';
import { assertInput, strictObject } from './read-context';

export interface ComponentOrigin {
  projectId: string;
  pageId: string;
  runId: string;
  conversationId: string;
  baseWorkingVersion: number;
}
export type ComponentDraftProvider = (
  origin: ComponentOrigin,
  prompt: string,
  signal: AbortSignal,
) => Promise<{ id: string; name: string; version: string }>;
const parameters = strictObject({ description: Type.String({ minLength: 1, maxLength: 3000 }) });
export const createComponentDraftTool = (
  provider: ComponentDraftProvider | undefined,
  scope: ComponentOrigin,
  pause?: (
    description: string,
    draftId: string | undefined,
    signal: AbortSignal,
  ) => Promise<unknown>,
): AgentEngineTool => {
  let pending: Promise<unknown> | undefined;
  let requested: string | undefined;
  return {
    name: 'generate_component_draft',
    description:
      '确认现有物料和 prepare_block 组合均无法实现关键需求时，调用 Component Agent 生成一个独立组件草稿。仅描述组件交互、布局与参数，不传真实数据、凭证或页面源码。这是终态请求，等待用户在原会话确认或自行导入物料，暂停本轮编辑。',
    parameters,
    execute: async (raw, signal) => {
      const prompt = assertInput(parameters, raw).description.trim();
      if (!prompt) throw invalid('组件需求不能为空');
      signal.throwIfAborted();
      if (pending) {
        if (requested !== prompt) throw invalid('本轮已申请组件草稿');
        return pending;
      }
      requested = prompt;
      const { projectId, pageId, runId, conversationId, baseWorkingVersion } = scope;
      if (!provider && pause) return (pending = pause(prompt, undefined, signal));
      if (!provider) throw invalid('组件服务不可用');
      pending = provider(
        { projectId, pageId, runId, conversationId, baseWorkingVersion },
        prompt,
        signal,
      ).then(
        ({ id, name, version }) => {
          signal.throwIfAborted();
          if (pause) return pause(prompt, id, signal);
          return {
            id,
            name,
            version,
            status: 'awaiting_user_installation',
            next: '请用户在原对话审查并安装组件。',
          };
        },
        (error: unknown) => {
          signal.throwIfAborted();
          if (!pause) throw error;
          // Preserve the request so the user can retry or choose another model.
          return pause(prompt, undefined, signal);
        },
      );
      return pending;
    },
  };
};
