import { createHash } from 'node:crypto';
import { invalid } from '../../errors';
import { AgentEngineError } from '../model/agent-engine';

const docs = 'search_product_docs';
const terminal = 'complete_page_run';
const reads = new Set([
  docs,
  'search_project_apis',
  'get_project_api_contracts',
  'search_materials',
  'get_capability_manifests',
  'get_material_manifest',
  'get_flow_node_manifest',
  'get_schema_fragment',
  'get_schema_outline',
  'get_event_flow',
  'get_page_context',
  'get_page_logic_context',
  'get_page_diagnostics',
]);

// Scope counters to the admitted Run, including separate engine invocations for repairs.
// Never share results across ownership/version checks or deduplicate ID allocation.
export const createExplorationGuard = () => {
  let searches = 0;
  let consecutive = 0;
  let stalled = 0;
  let terminalErrors = 0;
  const seen = new Set<string>();
  const available = (name: string) => {
    if (name === terminal) return true;
    if (stalled >= 3 && reads.has(name)) return false;
    return name !== docs || (searches < 5 && consecutive < 3);
  };
  const begin = (name: string) => {
    if (!available(name)) {
      if (++stalled >= 5)
        throw new AgentEngineError('BUDGET_EXCEEDED', '重复探索未取得进展，请明确需求后重试');
      throw invalid('已暂停重复查询，请复用已读信息，直接提交或澄清缺失的关键条件');
    }
    if (name === docs) {
      searches++;
      consecutive++;
    } else consecutive = 0;
  };
  const success = (name: string, result: unknown) => {
    if (!reads.has(name)) {
      stalled = 0;
      return;
    }
    const signature = createHash('sha256')
      .update(JSON.stringify([name, result]))
      .digest('hex');
    if (seen.has(signature)) stalled++;
    else {
      seen.add(signature);
      stalled = 0;
    }
  };
  const failure = (name: string, code: string) => {
    if (name === terminal) {
      if (code !== 'INVALID_TOOL_INPUT') terminalErrors = 0;
      else if (++terminalErrors >= 3)
        throw new AgentEngineError('BUDGET_EXCEEDED', '终态参数连续无效，请检查需求后重试');
    } else if (reads.has(name)) stalled++;
  };
  return { available, begin, success, failure };
};
