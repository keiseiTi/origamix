import { resultUsages, type PageFlow, type ProjectManifest } from '@origamix/shared';
import { hashJson } from '../infrastructure/json-hash';
import { inspectApiReferences } from '../schema/schema-service';
import type { SchemaPageRef } from '../schema/schema-contracts';
import type { Inspection } from './storage';

type Reference = Inspection['references'][number];
type Page = ProjectManifest['pages'][number];
const labels = { working: '工作副本', revision: '历史版本', applied: '已应用文件' };

// Inspect retained pages without opening a new Working copy or running any user code.
export const inspectApplication = async (
  manifest: ProjectManifest,
  resolve: (page: Page) => SchemaPageRef | Promise<SchemaPageRef>,
): Promise<Inspection> => {
  const references: Reference[] = [];
  const baselines: string[] = [];
  const inspectFlow = (flow: PageFlow, origin: Omit<Reference, 'nodeId' | 'outputs' | 'apiId'>) => {
    for (const node of Object.values(flow.nodes)) {
      const location = origin.location + ' · 节点 ' + node.id;
      if (node.type === 'customJS') {
        references.push({
          ...origin,
          nodeId: node.id,
          location: location + ' · 动态脚本需人工核对',
          outputs: [],
        });
      }
      if (node.type !== 'interfaceRequest' || typeof node.props.apiId !== 'string') continue;
      references.push({
        ...origin,
        nodeId: node.id,
        location,
        apiId: node.props.apiId,
        outputs: resultUsages(flow, node.id),
      });
    }
  };
  const app = manifest.application;
  if (app) {
    for (const key of ['loginApiId', 'refreshApiId', 'userApiId', 'logoutApiId'] as const) {
      const apiId = app.auth[key];
      if (apiId)
        references.push({
          apiId,
          scope: 'auth',
          nodeId: key,
          location: '应用认证 · ' + key,
          outputs: [],
        });
    }
    if (app.onInit)
      inspectFlow(app.onInit.flow, { scope: 'initialization', location: '应用初始化' });
  }
  for (const page of manifest.pages) {
    await inspectApiReferences(await resolve(page), (schema, scope, revisionId) => {
      const location = [page.name, labels[scope], revisionId].filter(Boolean).join(' · ');
      baselines.push(hashJson([page.pageId, scope, revisionId ?? null, schema.flows]));
      for (const [flowId, flow] of Object.entries(schema.flows))
        inspectFlow(flow, {
          scope,
          pageId: page.pageId,
          revisionId,
          flowId,
          location: location + ' · 流程 ' + flowId,
        });
    });
  }
  return { references, digest: hashJson([manifest.application ?? null, baselines]) };
};
