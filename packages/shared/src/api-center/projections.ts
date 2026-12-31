import { Check } from '@sinclair/typebox/value';
import { equalJson } from '../json.ts';
import { validApiBase } from '../project/api-catalog.ts';
import {
  ApiBindingDescriptionSchema,
  ApiExecutionManifestSchema,
  ApiSnapshotSchema,
  type ApiBindingDescription,
  type ApiExecutionManifest,
} from './contracts.ts';

export type ApiProjectionIssue = {
  code: 'INVALID_FORMAT' | 'STALE_SNAPSHOT' | 'INVALID_REFERENCE' | 'INCONSISTENT_PROJECTION';
  pointer: string;
};

// Both views use the same canonical order. Compare only fields shared by the editor and executor.
const sameCall = (
  binding: ApiBindingDescription['operations'][number],
  plan: ApiExecutionManifest['operations'][number],
) =>
  binding.method === plan.method &&
  binding.path === plan.path &&
  equalJson(
    binding.parameters,
    plan.parameters.map(({ in: location, name, required, type }) => ({
      in: location,
      name,
      required,
      type,
    })),
  ) &&
  binding.bodies.length === plan.bodies.length &&
  binding.bodies.every(
    ({ mediaType, required, fields }, i) =>
      mediaType === plan.bodies[i].mediaType &&
      required === plan.bodies[i].required &&
      equalJson(fields, plan.bodies[i].fields ?? []),
  ) &&
  binding.responses.length === plan.responses.length &&
  binding.responses.every(
    ({ mediaType, status }, i) =>
      mediaType === plan.responses[i].mediaType && status === plan.responses[i].status,
  );

// Check identity and coverage at the boundary without requiring a live connection to the source.
export const apiProjectionIssue = (
  snapshot: unknown,
  bindings: unknown,
  manifest: unknown,
): ApiProjectionIssue | null => {
  const issue = (code: ApiProjectionIssue['code'], pointer: string) => ({ code, pointer });
  if (!Check(ApiSnapshotSchema, snapshot)) return issue('INVALID_FORMAT', '/snapshot');
  if (!Check(ApiBindingDescriptionSchema, bindings)) return issue('INVALID_FORMAT', '/bindings');
  if (!Check(ApiExecutionManifestSchema, manifest)) return issue('INVALID_FORMAT', '/manifest');
  for (const key of ['projectId', 'snapshotId', 'revision'] as const) {
    if (snapshot[key] !== bindings[key]) return issue('STALE_SNAPSHOT', '/bindings/' + key);
    if (snapshot[key] !== manifest[key]) return issue('STALE_SNAPSHOT', '/manifest/' + key);
  }
  const services = new Map(manifest.services.map((s) => [s.serviceId, s]));
  const descriptions = new Map(bindings.operations.map((op) => [op.apiId, op]));
  const plans = new Map(manifest.operations.map((op) => [op.apiId, op]));
  if (services.size !== manifest.services.length)
    return issue('INVALID_REFERENCE', '/manifest/services');
  if (descriptions.size !== bindings.operations.length)
    return issue('INVALID_REFERENCE', '/bindings/operations');
  if (plans.size !== manifest.operations.length)
    return issue('INVALID_REFERENCE', '/manifest/operations');
  const seen = new Set<string>();
  for (const [i, service] of snapshot.services.entries()) {
    const at = '/snapshot/services/' + i;
    if (seen.has(service.serviceId)) return issue('INVALID_REFERENCE', at + '/serviceId');
    seen.add(service.serviceId);
    const models = new Set(service.models.map((model) => model.modelId));
    if (models.size !== service.models.length) return issue('INVALID_REFERENCE', at + '/models');
    if (service.source) {
      const ids = new Set(service.source.contracts.map((item) => item.operationKey));
      if (
        ids.size !== service.operations.length ||
        ids.size !== service.source.contracts.length ||
        service.operations.some((op) => !ids.has(op.operationKey))
      )
        return issue('INVALID_REFERENCE', at + '/source/contracts');
    }
    const keys = new Set<string>();
    let executable = false;
    for (const [j, op] of service.operations.entries()) {
      const path = at + '/operations/' + j;
      if (keys.has(op.operationKey)) return issue('INVALID_REFERENCE', path + '/operationKey');
      keys.add(op.operationKey);
      if (op.modelIds.some((id) => !models.has(id)))
        return issue('INVALID_REFERENCE', path + '/modelIds');
      const binding = descriptions.get(op.apiId);
      if (!binding || binding.serviceId !== service.serviceId)
        return issue('INVALID_REFERENCE', path + '/apiId');
      descriptions.delete(op.apiId);
      if (binding.contractDigest !== op.contractDigest)
        return issue('STALE_SNAPSHOT', path + '/contractDigest');
      if (!binding.capabilities.execute.supported) continue;
      executable = true;
      const plan = plans.get(op.apiId);
      if (!plan || plan.serviceId !== service.serviceId)
        return issue('INVALID_REFERENCE', path + '/apiId');
      plans.delete(op.apiId);
      if (plan.contractDigest !== op.contractDigest)
        return issue('STALE_SNAPSHOT', path + '/contractDigest');
      if (!sameCall(binding, plan)) return issue('INCONSISTENT_PROJECTION', path);
    }
    if (!executable) continue;
    const target = services.get(service.serviceId);
    if (
      !target ||
      target.auth !== service.auth ||
      !equalJson(target.endpoints, service.endpoints) ||
      !equalJson(target.responsePolicy, service.responsePolicy)
    )
      return issue('INCONSISTENT_PROJECTION', at);
    if (
      !target.endpoints.length ||
      new Set(target.endpoints.map((e) => e.environmentId)).size !== target.endpoints.length ||
      target.endpoints.some((e) => !validApiBase(e.baseUrl))
    )
      return issue('INVALID_REFERENCE', at + '/endpoints');
    services.delete(service.serviceId);
  }
  if (descriptions.size) return issue('INVALID_REFERENCE', '/bindings/operations');
  if (plans.size) return issue('INVALID_REFERENCE', '/manifest/operations');
  if (services.size) return issue('INVALID_REFERENCE', '/manifest/services');
  return null;
};

export const isApiExecutionManifest = (value: unknown): value is ApiExecutionManifest => {
  if (!Check(ApiExecutionManifestSchema, value)) return false;
  const services = new Set<string>();
  for (const service of value.services) {
    if (services.has(service.serviceId)) return false;
    services.add(service.serviceId);
    const environments = new Set<string>();
    for (const { environmentId, baseUrl } of service.endpoints) {
      if (environments.has(environmentId) || !validApiBase(baseUrl)) return false;
      environments.add(environmentId);
    }
  }
  const ids = new Set<string>();
  for (const op of value.operations) {
    if (ids.has(op.apiId) || !services.has(op.serviceId)) return false;
    ids.add(op.apiId);
  }
  return true;
};
