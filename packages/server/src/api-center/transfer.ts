import { validate } from '@scalar/openapi-validator';
import { Type } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import {
  ApiCenterProjectSchema,
  ApiScenarioSchema,
  type ApiCenterProject,
  type ApiExportRequest,
  type ApiScenario,
} from '@origamix/shared';
import {
  ApiDocumentError,
  convertDocument,
  inspectApiDocument,
  mergeDocuments,
  selectApiDocument,
  serializeDocument,
} from '@origamix/api-core';
import { invalid } from '../errors';
import { indexService, newService, stableId } from './edit-service';
import { checkScenario } from './scenarios';
import type { Source } from './storage';

const strict = { additionalProperties: false };
const { name, document, folders, environments, operations } =
  ApiCenterProjectSchema.properties.services.items.properties;
const { pointer, folder } = operations.items.properties;
const bundle = Type.Object(
  {
    format: Type.Literal('origamix.api'),
    version: Type.Literal(1),
    services: Type.Array(
      Type.Object(
        {
          name,
          document,
          folders,
          environments,
          entries: Type.Array(
            Type.Object(
              {
                pointer,
                folder,
                scenarios: Type.Array(
                  Type.Object({ name, outcome: ApiScenarioSchema.properties.outcome }, strict),
                ),
              },
              strict,
            ),
            { maxItems: 200 },
          ),
        },
        strict,
      ),
      { minItems: 1, maxItems: 50 },
    ),
  },
  strict,
);

export const exportPackage = (source: Source, request: ApiExportRequest) => {
  const { target, serviceId, operationKeys, format, merge } = request;
  const warnings: string[] = [];
  const services = source.project.services.filter((s) => !serviceId || s.serviceId === serviceId);
  if (!services.length || (operationKeys && (!serviceId || !operationKeys.length)))
    throw invalid('请选择要导出的服务或操作');
  if (target === 'native' && (merge || format !== 'json'))
    throw invalid('原生包使用独立服务和 JSON');
  try {
    const parts = services.map((service) => {
      const { operations } = inspectApiDocument(service.document);
      const entries = service.operations.filter(
        (o) => !operationKeys || operationKeys.includes(o.operationKey),
      );
      if (operationKeys && operationKeys.length !== entries.length) throw invalid('选择范围已变化');
      const input = operationKeys
        ? selectApiDocument(
            service.document,
            entries.map((op) => operations.get(op.pointer)!),
            true,
          )
        : service.document;
      const result = convertDocument(input, request);
      warnings.push(...result.warnings.map((message) => service.name + ' · ' + message));
      return {
        name: service.name,
        document: result.document,
        folders: service.folders,
        environments: request.addresses ? service.environments : [],
        entries: entries.map((op) => {
          const scenarios = [];
          if (target === 'native' && request.scenarios) {
            for (const item of source.scenarios.filter((s) => s.operationKey === op.operationKey)) {
              if (item.contractDigest !== op.contractDigest) {
                warnings.push('跳过失效场景 ' + item.name);
                continue;
              }
              checkScenario(service.document, op.pointer, item);
              scenarios.push({ name: item.name, outcome: item.outcome });
            }
          }
          return { pointer: op.pointer, folder: op.folder, scenarios };
        }),
      };
    });
    if (target === 'native') {
      const data = { format: 'origamix.api', version: 1, services: parts };
      if (!Check(bundle, data)) throw invalid('原生包结构无效，请检查导出范围');
      const text = JSON.stringify(data);
      if (Buffer.byteLength(text) > 1048576) throw invalid('原生包超过 1 MiB，请缩小选择范围');
      return { files: [{ name: 'origamix-api.json', text }], warnings };
    }
    if (merge && parts.length > 1) warnings.push('合并后使用首个服务的 info');
    const docs = merge
      ? [mergeDocuments(parts.map((p) => p.document))]
      : parts.map((p) => p.document);
    const files = docs.map((doc, i) => {
      const result = validate(doc);
      if (!result.valid) {
        const issue = result.errors?.[0];
        throw invalid('目标规范校验失败 · ' + (issue?.message ?? '请检查文档'));
      }
      return {
        name: 'service-' + (i + 1) + '-' + target + '.' + format,
        text: serializeDocument(doc, format),
      };
    });
    return { files, warnings };
  } catch (error) {
    if (error instanceof ApiDocumentError) throw invalid(error.pointer + ' ' + error.message);
    throw error;
  }
};

// No account, remote identities or installation history are accepted from the file.
export const copyPackage = async (project: ApiCenterProject, text: string) => {
  if (
    project.services.length !== 1 ||
    project.services[0].operations.length ||
    project.services[0].models.length ||
    project.revision !== 1
  )
    throw invalid('请在新建的空项目中导入原生包');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw invalid('原生包需要 JSON');
  }
  if (!Check(bundle, data)) throw invalid('原生包结构或版本无效');
  const services: ApiCenterProject['services'] = [];
  const scenarios: ApiScenario[] = [];
  const operations = [];
  const warnings = ['重新分配所有标识，导入后请核对服务地址。'];
  const { workspaceId, apiProjectId } = project;
  for (const part of data.services) {
    const serviceId = stableId('service', [apiProjectId, services.length]);
    const { document, folders, environments, entries } = part;
    const placements = new Map(entries.map((e) => [e.pointer, { folder: e.folder }]));
    const indexed = await indexService(
      project,
      { ...newService(serviceId, part.name), document, folders, environments },
      placements,
    );
    const service = indexed.service;
    if (entries.length !== placements.size || service.operations.length !== entries.length)
      throw invalid('原生包操作目录不完整');
    for (const entry of entries) {
      const op = service.operations.find((o) => o.pointer === entry.pointer);
      if (!op) throw invalid('原生包指向不存在的操作');
      const names = new Set<string>();
      for (const scene of entry.scenarios) {
        checkScenario(document, op.pointer, scene);
        if (names.has(scene.name)) throw invalid('同一操作下场景重名');
        names.add(scene.name);
        scenarios.push({
          ...scene,
          version: 1,
          workspaceId,
          apiProjectId,
          serviceId,
          operationKey: op.operationKey,
          contractDigest: op.contractDigest,
          revision: 1,
          scenarioId: stableId('scene', [apiProjectId, scenarios.length]),
        });
      }
    }
    services.push(service);
    operations.push(...indexed.operations);
    warnings.push(...indexed.warnings);
  }
  return {
    project: { ...project, services, revision: project.revision + 1 },
    archived: false,
    operations,
    warnings,
    scenarios,
  };
};
