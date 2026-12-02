import tseslint from 'typescript-eslint'

export default [
  { ignores: ['.next/**', 'dist/**', 'node_modules/**', 'next-env.d.ts'] },
  ...tseslint.configs.recommended,
]

