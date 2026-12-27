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
  provider: ComponentDraftProvider,
  scope: ComponentOrigin,
): AgentEngineTool => {
  let pending: Promise<unknown> | undefined;
  let requested: string | undefined;
  return {
    name: 'generate_component_draft',
    description:
      '确认现有物料和 prepare_block 组合均无法实现关键需求时，调用 Component Agent 生成一个独立组件草稿。仅描述组件交互、布局与参数，不传真实数据、凭证或页面源码。生成后告知用户在「物料市场与生成」预览并确认安装，暂停依赖此组件的编辑，不要虚构已安装的组件。每轮限一个草稿。',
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
      pending = provider(
        { projectId, pageId, runId, conversationId, baseWorkingVersion },
        prompt,
        signal,
      ).then(({ id, name, version }) => {
        signal.throwIfAborted();
        return {
          id,
          name,
          version,
          status: 'awaiting_user_installation',
          next: '请用户打开物料市场与生成，确认预览并安装后继续原页面会话。',
        };
      });
      return pending;
    },
  };
};
