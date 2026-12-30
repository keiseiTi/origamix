import { workspaceImports } from './scripts/lib/workspace-imports.ts';
import { serverBoundaries } from './packages/server/scripts/eslint-boundaries.ts';
import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import { defineConfig, globalIgnores } from 'eslint/config';
import { builtinModules } from 'node:module';

const runtimeRestrictions = [
  'node:*',
  '@origamix/editor',
  '@origamix/editor/*',
  '@origamix/materials',
  '@origamix/materials/*',
  '@origamix/app',
  '@origamix/app/*',
  '@origamix/server',
  '@origamix/server/*',
  '@origamix/desktop',
  '@origamix/desktop/*',
];

export default defineConfig([
  globalIgnores(['**/dist/**', 'packages/materials/antd/generated/**']),
  {
    files: ['**/*.{ts,tsx,cts}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: {
      parserOptions: {
        project: true, // or './tsconfig.json'
        tsconfigRootDir: import.meta.dirname, // Tells ESLint to look relative to this file
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [1],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'FunctionDeclaration[body.type="BlockStatement"]:not([generator=true])',
          message: 'Use an arrow-function expression for standalone functions.',
        },
        {
          selector: 'VariableDeclarator > FunctionExpression:not([generator=true])',
          message: 'Use an arrow-function expression for standalone functions.',
        },
      ],
      'prefer-arrow-callback': 'error',
    },
  },
  {
    files: [
      'packages/*/src/**/*.{ts,tsx}',
      'packages/materials/antd/**/*.{ts,tsx}',
      'apps/desktop/src/**/*.ts',
    ],
    plugins: { workspace: { rules: { imports: workspaceImports } } },
    rules: {
      'workspace/imports': 'error',
      'no-duplicate-imports': ['error', { allowSeparateTypeImports: true }],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: ['packages/server/**/*.ts'],
    plugins: { architecture: { rules: { 'server-boundaries': serverBoundaries } } },
    rules: { 'architecture/server-boundaries': 'error' },
  },
  {
    files: ['packages/app/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: { globals: globals.browser },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [...builtinModules, 'electron'],
          patterns: [
            'node:*',
            '@origamix/server',
            '@origamix/server/*',
            '../../**',
            '@base-ui/react',
            '@base-ui/react/*',
          ],
        },
      ],
    },
  },
  {
    files: ['packages/api-core/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [...builtinModules, 'electron', 'react', 'react-dom', 'fastify'],
          patterns: ['node:*', '@origamix/*', '!@origamix/shared'],
        },
      ],
    },
  },
  {
    files: ['packages/shared/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [...builtinModules, 'electron', 'react', 'react-dom', 'fastify'],
          patterns: ['node:*', '@origamix/*'],
        },
      ],
    },
  },
  {
    files: ['packages/editor/src/**/*.{ts,tsx}', 'packages/ui/src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [...builtinModules, 'electron'],
          patterns: [
            'node:*',
            '@origamix/app',
            '@origamix/app/**',
            '@origamix/materials',
            '@origamix/materials/**',
            '@origamix/server',
            '@origamix/server/**',
            '@origamix/desktop',
            '@origamix/desktop/**',
            '**/app/src/**',
            '**/materials/**',
            '**/server/**',
            '**/desktop/**',
          ],
        },
      ],
    },
  },
  {
    files: ['packages/editor/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['packages/ui/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: { globals: globals.browser },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [...builtinModules, 'electron'],
          patterns: [
            'node:*',
            '@origamix/*',
            '!@origamix/ui',
            '!@origamix/ui/**',
            '**/app/src/**',
            '**/editor/src/**',
            '**/shared/src/**',
            '**/materials/**',
            '**/runtime/**',
            '**/server/**',
            '**/desktop/**',
          ],
        },
      ],
    },
  },
  {
    files: ['packages/materials/**/*.{ts,tsx}'],
    ignores: ['packages/materials/scripts/**'],
    languageOptions: { globals: globals.browser },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }],
      'no-restricted-imports': [
        'error',
        {
          paths: [...builtinModules, 'electron', '@origamix/app', '@origamix/server'],
          patterns: ['node:*', '@origamix/app/*', '@origamix/server/*', '@origamix/desktop/*'],
        },
      ],
    },
  },
  {
    files: ['packages/materials/scripts/**/*.ts'],
    languageOptions: { globals: globals.node },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: ['electron', '@origamix/app', '@origamix/server', '@origamix/desktop'],
          patterns: ['@origamix/app/*', '@origamix/server/*', '@origamix/desktop/*'],
        },
      ],
    },
  },
  {
    files: ['packages/runtime/**/*.{ts,tsx}'],
    ignores: ['**/*.test.*', '**/*.config.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [...builtinModules, 'electron'],
          patterns: runtimeRestrictions,
        },
      ],
    },
  },
  {
    files: ['packages/runtime/src/core/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [...builtinModules, 'electron', '..', '../..', '../index', '../../index'],
          patterns: [
            ...runtimeRestrictions,
            'react',
            'react/*',
            'react-dom',
            'react-dom/*',
            '**/react/**',
            '@origamix/runtime',
            '@/index',
          ],
        },
      ],
    },
  },
  {
    files: ['apps/desktop/src/**/*.ts', 'packages/server/**/*.ts', 'packages/app/*.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['**/*.config.ts'],
    languageOptions: {
      globals: globals.node,
      parserOptions: { project: false },
    },
  },
  {
    files: ['scripts/**/*.ts'],
    languageOptions: {
      globals: globals.node,
      parserOptions: { project: './tsconfig.scripts.json' },
    },
  },
  {
    files: [
      'apps/desktop/scripts/**/*.ts',
      'apps/desktop/test/**/*.{ts,cts}',
      'packages/app/scripts/**/*.ts',
    ],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['**/*.d.ts'],
    languageOptions: { parserOptions: { project: false } },
  },
]);
