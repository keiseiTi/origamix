import { Type, type Static, type TSchema } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import type { AgentPageSnapshot } from '../context/context-assembler';
import { conflict, invalid, notFound } from '../../errors';

export interface ReadOnlyToolScope {
  runId: string;
  projectId: string;
  pageId?: string;
  workingVersion: number;
  workspaceVersion?: () => number;
}

export const strictObject = <T extends Record<string, TSchema>>(properties: T) =>
  Type.Object(properties, { additionalProperties: false });

export const assertInput = <T extends TSchema>(schema: T, input: unknown): Static<T> => {
  if (!Value.Check(schema, input)) throw invalid('只读工具参数无效');
  return input;
};

export const createReadContext = (
  scope: ReadOnlyToolScope,
  readSnapshot: () => Promise<AgentPageSnapshot>,
) => {
  const cache = new Map<string, Promise<unknown>>();
  type Catalog = AgentPageSnapshot['materials']['manifest'];
  const indexes = new WeakMap<Catalog, Map<string, Catalog['materials'][number]>>();
  const load = async (signal: AbortSignal) => {
    signal.throwIfAborted();
    const { manifest, working, materials } = await readSnapshot();
    signal.throwIfAborted();
    if (
      manifest.projectId !== scope.projectId ||
      !manifest.pages.some((page) => page.pageId === scope.pageId)
    )
      throw notFound('页面不存在或不属于该项目');
    if (working.workingVersion !== scope.workingVersion) throw conflict('页面草稿已变化');
    let byType = indexes.get(materials.manifest);
    if (!byType) {
      byType = new Map(materials.manifest.materials.map((item) => [item.type, item]));
      indexes.set(materials.manifest, byType);
    }
    return { ...working, materials, manifest, byType };
  };

  const cached = async <T>(key: string, factory: () => Promise<T>): Promise<T> => {
    key = (scope.workspaceVersion?.() ?? 0) + ':' + key;
    const existing = cache.get(key);
    if (existing) return existing as Promise<T>;
    const pending = factory();
    cache.set(key, pending);
    try {
      return await pending;
    } catch (error) {
      if (cache.get(key) === pending) cache.delete(key);
      throw error;
    }
  };

  return { load, cached, scope };
};

export type ReadContext = ReturnType<typeof createReadContext>;
