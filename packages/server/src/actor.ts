import type { ApiCenterResponse } from '@origamix/shared';
import { AsyncLocalStorage } from 'node:async_hooks';

import { ApiError } from './errors';

export interface Actor {
  readonly subject: string;
  readonly workspaceId: string;
}

export type ProjectAccessPolicy = (input: {
  actor: Actor;
  action: 'create' | 'read' | 'write' | 'delete' | 'export';
  project: { id: string; workspaceId: string; createdBy: string };
  transaction: {
    readForShare: (
      table: string,
      column: string,
      keys: Record<string, string>,
    ) => Promise<string | undefined>;
  };
}) => boolean | Promise<boolean>;

export type ApiAssetAccess = ApiCenterResponse['list'][number]['access'];

// A missing creator is a request to create a new source. Null denies even discovery.
export type ApiAssetPolicy = (input: {
  actor: Actor;
  asset: { id: string; workspaceId: string; createdBy: string | null };
  transaction: Parameters<ProjectAccessPolicy>[0]['transaction'];
}) => ApiAssetAccess | null | Promise<ApiAssetAccess | null>;

const actors = new AsyncLocalStorage<Actor>();
const selfHosted = Object.freeze({ subject: 'self-hosted', workspaceId: 'default' });
export const currentActor = () => actors.getStore() ?? selfHosted;
// File-backed desktop step IDs must remain stable.
export const actorNamespace = () => (actorKey() === 'default/self-hosted' ? [] : [actorKey()]);
export const actorKey = () => {
  const { workspaceId, subject } = currentActor();
  return workspaceId + '/' + subject;
};
export const withActor = <T>(
  identity: { subject: string; workspaceId?: string } | undefined,
  action: (actor: Actor) => T,
) => {
  const subject = identity ? identity.subject : selfHosted.subject;
  const workspaceId = identity?.workspaceId ?? selfHosted.workspaceId;
  for (const id of [subject, workspaceId])
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_@.:-]{1,128}$/.test(id))
      throw new ApiError('身份验证失败', 401);
  const actor = Object.freeze({ subject, workspaceId });
  return actors.run(actor, action, actor);
};
