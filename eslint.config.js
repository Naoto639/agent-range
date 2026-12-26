import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**', '.superpowers/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['src/web/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
    },
  },
  {
    files: ['src/engine/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react',
              message: 'src/engine must remain framework-agnostic (no React imports).',
            },
            {
              name: 'react-dom',
              message: 'src/engine must remain framework-agnostic (no React DOM imports).',
            },
            {
              name: 'node:fs',
              message: 'src/engine must run in browser and Node without host filesystem APIs.',
            },
            {
              name: 'node:path',
              message: 'src/engine must run in browser and Node without host path APIs.',
            },
            {
              name: 'fs',
              message: 'src/engine must run in browser and Node without host filesystem APIs.',
            },
            {
              name: 'path',
              message: 'src/engine must run in browser and Node without host path APIs.',
            },
          ],
          patterns: [
            {
              group: ['react/*', 'react-dom/*', 'node:fs/*', 'node:path/*'],
              message: 'src/engine must not import React or Node filesystem modules.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        {
          name: 'window',
          message: 'src/engine must not reference browser DOM global window.',
        },
        {
          name: 'document',
          message: 'src/engine must not reference browser DOM global document.',
        },
        {
          name: 'localStorage',
          message: 'src/engine must not reference browser global localStorage.',
        },
        {
          name: 'sessionStorage',
          message: 'src/engine must not reference browser global sessionStorage.',
        },
      ],
    },
  },
);
