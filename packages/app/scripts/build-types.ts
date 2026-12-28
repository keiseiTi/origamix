import { build } from 'tsdown';
await build({
  config: false,
  entry: ['src/index.ts'],
  dts: true,
  outDir: 'out/types',
  tsconfig: 'tsconfig.json',
  platform: 'browser',
  clean: true,
});
