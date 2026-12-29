import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
export default [
  // Frontend lint only: backend/ (and its generated deploy_cpanel/ staging)
  // with their own checks (backend: npm test / npm run check).
  { ignores: ['dist', 'dev-dist', 'backend/**', 'deploy_cpanel/**'] },
  {
    ...js.configs.recommended,
    files: ['**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      // Spread recommended rules explicitly: a bare `rules` key here
      // overrides js.configs.recommended entirely, which silently
      // disabled no-undef and let a missing useApp import ship blank
      // (2026-12-24). Keep this spread.
      ...js.configs.recommended.rules,
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'off',
      'react-refresh/only-export-components': 'off',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^React$' }],
    },
  },
];
