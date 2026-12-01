import { rm as cleanOutput } from 'node:fs/promises';
import { build as buildEntries, type InlineConfig } from 'tsdown';

export const buildEntriesSequentially = async (config: InlineConfig) => {
  if (config.clean && config.outDir)
    await cleanOutput(config.outDir, { recursive: true, force: true });
  for (const [name, entry] of Object.entries(config.entry as Record<string, string>)) {
    await buildEntries({ ...config, entry: { [name]: entry }, clean: false });
  }
};
