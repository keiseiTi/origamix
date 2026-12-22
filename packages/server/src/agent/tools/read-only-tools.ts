import type { AgentPageSnapshot } from '../context/context-assembler';
import type { AgentEngineTool } from '../model/agent-engine';
import { createBlockTools } from './block-tools';
import { createAgentElementIds, type AgentElementIds } from './element-ids';
import { createLogicReadTools } from './logic-tools';
import { createMaterialReadTools } from './material-read-tools';
import { createPageReadTools } from './page-read-tools';
import { createReadContext, type ReadOnlyToolScope } from './read-context';

/** Creates read-only tools whose project/page/Working authority is fixed for one Agent Run. */
export const createReadOnlyAgentTools = (
  scope: ReadOnlyToolScope,
  readSnapshot: () => Promise<AgentPageSnapshot>,
  elementIds: AgentElementIds = createAgentElementIds(),
): AgentEngineTool[] => {
  const context = createReadContext(scope, readSnapshot);
  const materials = createMaterialReadTools(context);
  const blocks = scope.pageId ? createBlockTools(context, elementIds) : undefined;
  const tools: AgentEngineTool[] = [
    ...(blocks ? [blocks.allocate] : []),
    materials.capabilities,
    ...(blocks ? [blocks.prepare] : []),
    ...(scope.pageId
      ? createLogicReadTools(async (signal) => {
          const current = await context.load(signal);
          return { ...current, materials: current.materials.manifest };
        })
      : []),
    ...createPageReadTools(context),
    materials.search,
    materials.manifest,
  ];
  return scope.pageId
    ? tools
    : tools.map((tool) => ({ ...tool, description: tool.description.replaceAll('页面', '布局') }));
};
