import { defineConfig } from 'tsdown';

const options: import('tsdown').UserConfig = {
  entry: {
    'antd/editor': 'antd/editor.ts',
  },
  format: ['esm'],
  platform: 'browser',
  fixedExtension: false,
  dts: true,
  deps: {
    neverBundle: ['@origamix/editor', '@origamix/runtime'],
    dts: {
      alwaysBundle: ['@origamix/shared', '@origamix/runtime'],
      neverBundle: [
        '@origamix/editor',
        '@sinclair/typebox',
        'ajv',
        'ajv-formats',
        'react',
        'react/jsx-runtime',
        'lucide-react',
        'antd',
        '@origamix/ui',
      ],
    },
  },
  clean: true,
  sourcemap: true,
};
export default defineConfig([
  { ...options, outDir: 'dist/internal' },
  {
    ...options,
    entry: {
      'antd/layout': 'antd/layout/index.tsx',
      'antd/runtime': 'antd/runtime.ts',
      'antd/manifest': 'antd/manifest.ts',
      'antd/validation': 'antd/validation.ts',
    },
    outDir: 'dist/public',
  },
]);
