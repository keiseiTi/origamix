import {
  apiProjectionIssue,
  type ApiBindingDescription,
  type ApiExecutionManifest,
  type ApiSnapshot,
} from '@origamix/shared';
import {
  collectDependencies,
  expansionBudget,
  digestContract,
  type Diagnostic,
} from './dependencies.ts';
import { ApiDocumentError, inspectApiDocument, type Operation } from './document.ts';
import { readMedia, type Encoding } from './media.ts';
import { readParameters } from './parameters.ts';

type Service = ApiSnapshot['services'][number];
type Selected = Service['operations'][number];
type Selection = Omit<Selected, 'contractDigest' | 'modelIds'>;
export type ApiDraft = Omit<ApiSnapshot, 'services'> & {
  services: (Omit<Service, 'operations'> & {
    operations: Selection[];
  })[];
};
type Capabilities = {
  methods: readonly string[];
  encodings: readonly Encoding[];
  queryString: boolean;
};
export type ApiHost = { debug: Capabilities; execute: Capabilities };
type Issue = Diagnostic & { apiId: string; target: 'document' | 'debug' | 'execute' };

const unsupported = (
  host: Capabilities,
  method: string,
  encodings: Encoding[],
  rawQuery: boolean,
) => {
  if (!host.methods.includes(method)) return '宿主不支持该请求方法';
  if (encodings.some((type) => !host.encodings.includes(type))) return '宿主不支持该请求体编码';
  if (rawQuery && !host.queryString) return '宿主不支持整段查询串';
};

export const compileApiSnapshot = async (draft: ApiDraft, host: ApiHost) => {
  const { version, projectId, snapshotId, revision } = draft;
  const baseline = { version, projectId, snapshotId, revision };
  const snapshot: ApiSnapshot = { ...baseline, services: [] };
  const bindings: ApiBindingDescription = { ...baseline, operations: [] };
  const manifest: ApiExecutionManifest = { ...baseline, services: [], operations: [] };
  const diagnostics: Issue[] = [];
  const spend = expansionBudget();

  // The editor can keep changing its draft while Web Crypto is computing a digest.
  for (const service of structuredClone(draft.services)) {
    const { serviceId, document, auth, endpoints, responsePolicy } = service;
    const { operations, modelPointers, diagnostics: pathIssues } = inspectApiDocument(document);
    const models = new Map(service.models.map((model) => [model.pointer, model.modelId]));
    const known = new Set(modelPointers);
    if (
      models.size !== service.models.length ||
      service.models.some((model) => !known.has(model.pointer))
    )
      throw new ApiDocumentError('/models', '请检查模型位置和重复映射');
    const selected: Selected[] = [];
    const start = manifest.operations.length;

    for (const selection of service.operations) {
      const { pointer } = selection;
      const op = operations.get(pointer);
      if (!op) {
        const pathIssue = pathIssues.find((issue) =>
          pointer.startsWith(issue.pointer.slice(0, -'$ref'.length)),
        );
        throw pathIssue ?? new ApiDocumentError(pointer, '所选操作不存在');
      }
      const result = await compileOperation(op, selection, service, { known, models }, host, spend);
      selected.push(result.operation);
      bindings.operations.push(result.binding);
      if (result.plan) manifest.operations.push(result.plan);
      diagnostics.push(...result.diagnostics);
    }
    snapshot.services.push({ ...service, operations: selected });
    if (manifest.operations.length > start)
      manifest.services.push({ serviceId, auth, endpoints, responsePolicy });
  }
  const issue = apiProjectionIssue(snapshot, bindings, manifest);
  if (issue) throw new ApiDocumentError(issue.pointer, '产物校验失败 ' + issue.code);
  return { snapshot, bindings, manifest, diagnostics };
};

const compileOperation = async (
  op: Operation,
  selection: Selection,
  service: ApiDraft['services'][number],
  index: { known: Set<string>; models: Map<string, string> },
  host: ApiHost,
  spend: () => void,
) => {
  const { method, path, definition, pointer } = op;
  const { apiId } = selection;
  const { document, serviceId, responsePolicy } = service;
  const diagnostics: Issue[] = [];
  const { facts, references, issues, resolve } = collectDependencies(document, op, spend);
  const modelIds: string[] = [];
  for (const ref of references.keys()) {
    if (!index.known.has(ref)) continue;
    const id = index.models.get(ref);
    if (!id) throw new ApiDocumentError(ref, '引用模型缺少稳定身份');
    modelIds.push(id);
  }
  const contractDigest = await digestContract(facts);
  const operation = { ...selection, contractDigest, modelIds: modelIds.sort() };

  const { parameters, body } = readParameters(op, !!document.swagger, resolve, issues);
  const { bodies, responses, encoders, decoders } = readMedia(
    document,
    op,
    body,
    responsePolicy.dataPath,
    resolve,
    issues,
  );
  for (const issue of issues) diagnostics.push({ apiId, target: 'document', ...issue });
  const supported = { supported: true } as const;
  const capability = (target: keyof ApiHost) => {
    if (issues.length) return { supported: false, ...issues[0] } as const;
    const message = unsupported(
      host[target],
      method,
      encoders.map((b) => b.encoding),
      parameters.some((p) => p.in === 'querystring'),
    );
    if (!message) return supported;
    const issue = { code: 'UNSUPPORTED_HOST', pointer, message };
    diagnostics.push({ apiId, target, ...issue });
    return { supported: false, ...issue } as const;
  };

  const identity = { apiId, serviceId, contractDigest, method, path };
  const capabilities = {
    document: supported,
    debug: capability('debug'),
    execute: capability('execute'),
  };
  const label = [definition.summary, definition.operationId].find(
    (value) => typeof value === 'string' && value.trim(),
  );
  const binding: ApiBindingDescription['operations'][number] = {
    ...identity,
    name: String(label ?? method + ' ' + path).slice(0, 200),
    capabilities,
    parameters: parameters.map(({ in: location, name, required, type }) => ({
      in: location,
      name,
      required,
      type,
    })),
    bodies,
    responses,
  };
  const plan = capabilities.execute.supported
    ? { ...identity, parameters, bodies: encoders, responses: decoders }
    : undefined;
  return { operation, binding, plan, diagnostics };
};
