import type {
  AgentMaterialSummary,
  MaterialManifestCatalog,
  BlockDefinition,
} from '@origamix/shared';

export type ProjectMaterialReader = (projectPath: string) => Promise<{
  manifest: MaterialManifestCatalog;
  blocks?: readonly BlockDefinition[];
  agentCatalog: readonly AgentMaterialSummary[];
}>;
