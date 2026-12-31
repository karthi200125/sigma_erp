import ts from 'typescript-eslint'
export default ts.config(
  {
    ignores: [
      '**/.data/lab/**',
      '**/dist/**',
      '**/release/**',
      '**/out/**',
      '**/.expo/**',
      '**/.wrangler/**',
    ],
  },
  ...ts.configs.recommended,
  {
    files: [
      'apps/admin/src/**/*.{ts,tsx}',
      'apps/mobile/**/*.{ts,tsx}',
      'apps/desktop/src/renderer/**/*.{ts,tsx}',
      'packages/{domain,validation,types,api-client,design-tokens,ui-desktop,sync-core,permissions,utils}/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            'node:*',
            'electron',
            'better-sqlite3',
            '@neondatabase/*',
            '@saree/db-*',
            'cloudflare:*',
          ],
        },
      ],
    },
  },
)
