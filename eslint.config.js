import { dirname, resolve, sep } from 'node:path'
import js from '@eslint/js'
import tseslint from 'typescript-eslint'

// Keep cross-workspace imports on the public entry points, including re-exports.
const allowed = {
  'apps/web': ['react', 'react-dom/client', '@flush/protocol'],
  'apps/server': [
    'node:crypto',
    'node:path',
    'node:sqlite',
    'node:perf_hooks',
    'node:fs',
    '@fastify/websocket',
    '@fastify/cookie',
    '@fastify/static',
    'fastify',
    '@flush/poker',
    '@flush/protocol',
  ],
  'packages/protocol': ['zod'],
  'packages/poker': [],
}

const boundaries = {
  create(context) {
    const file = context.filename
    const root = Object.keys(allowed).find((dir) => file.startsWith(resolve(dir, 'src') + sep))
    if (!root) return {}

    function check({ source }) {
      if (!source) return
      const specifier = source.value
      if (typeof specifier === 'string') {
        if (allowed[root].includes(specifier)) return
        if (
          specifier.startsWith('.') &&
          resolve(dirname(file), specifier).startsWith(resolve(root, 'src') + sep)
        )
          return
      }
      context.report({
        node: source,
        message: `Import outside the allowed dependencies of ${root}.`,
      })
    }

    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
      TSImportType: (node) => check({ source: node.argument.literal }),
    }
  },
}

export default tseslint.config(
  { ignores: ['**/dist/**', '**/coverage/**', '.omc/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['apps/*/src/**/*.{ts,tsx,js,jsx}', 'packages/*/src/**/*.{ts,tsx,js,jsx}'],
    plugins: { workspace: { rules: { boundaries } } },
    rules: { 'workspace/boundaries': 'error' },
  },
  {
    files: ['packages/poker/src/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        'fetch',
        'setTimeout',
        'setInterval',
        'WebSocket',
        'document',
        'window',
      ],
    },
  },
)
