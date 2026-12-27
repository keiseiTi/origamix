import type { ApiReview, ProjectApiDocument, ProjectManifest } from '@origamix/shared';
import { conflict } from '../../errors';
import { hashJson } from '../../infrastructure/json-hash';
import { inspectApiReferences, inspectApiNodes } from '../../schema/schema-service';
import type { SchemaPageRef } from '../../schema/schema-contracts';
import { reviseApiDocument } from './project-assets';

const authReferences = (
  auth: unknown,
  visit: (id: string, location: string) => void,
  path = '应用认证',
) => {
  if (!auth || typeof auth !== 'object') return;
  for (const [key, item] of Object.entries(auth)) {
    if (typeof item === 'string' && /apiId$/i.test(key)) visit(item, path + '.' + key);
    else authReferences(item, visit, path + '.' + key);
  }
};

export const reviewApi = async (
  manifest: ProjectManifest,
  current: ProjectApiDocument,
  next: ProjectApiDocument,
  active: boolean,
  pageRef: (page: ProjectManifest['pages'][number]) => SchemaPageRef | Promise<SchemaPageRef>,
  save?: { confirmation?: string },
): Promise<ApiReview> => {
  reviseApiDocument(current, next);
  const impacts: ApiReview['impacts'] = [];
  const operations = new Map(next.operations.map((o) => [o.apiId, o]));
  const services = new Map(next.services.map((s) => [s.serviceId, s]));
  const changedServices = new Set(
    current.services
      .filter((s) => hashJson(s) !== hashJson(services.get(s.serviceId) ?? null))
      .map((s) => s.serviceId),
  );
  const changed = new Set(
    current.operations
      .filter(
        (o) =>
          changedServices.has(o.serviceId) ||
          hashJson(o) !== hashJson(operations.get(o.apiId) ?? null),
      )
      .map((o) => o.apiId),
  );
  const visit = (apiId: string, location: string) => {
    if (changed.has(apiId)) impacts.push({ apiId, location, blocked: !operations.has(apiId) });
  };
  if (active)
    impacts.push({
      apiId: '',
      location: '项目或页面 Agent 正在运行，请等待完成或停止任务',
      blocked: true,
    });
  if (changed.size) {
    authReferences(manifest.application?.auth, visit);
    const init = manifest.application?.onInit;
    if (init) inspectApiNodes(init.flow.nodes, '应用初始化', visit);
    for (const page of manifest.pages) {
      await inspectApiReferences(await pageRef(page), (id, source) =>
        visit(id, page.name + ' (' + page.slug + ') · ' + source),
      );
    }
  }
  const confirmation = hashJson({ current, next, impacts });
  if (save) {
    const blocked = impacts.find((i) => i.blocked);
    if (blocked) throw conflict('无法更新项目 API · ' + blocked.location);
    const previousIds = new Set(current.operations.map((o) => o.apiId));
    const requiresReview =
      changed.size > 0 ||
      changedServices.size > 0 ||
      (current.environments.length > 0 &&
        hashJson(current.environments) !== hashJson(next.environments)) ||
      next.operations.some((o) => o.source && !previousIds.has(o.apiId));
    if ((requiresReview || save.confirmation !== undefined) && confirmation !== save.confirmation)
      throw conflict('请重新核对 API 变更和引用后确认保存');
  }
  return { confirmation, impacts };
};
