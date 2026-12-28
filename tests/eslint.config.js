import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['playwright-report', 'test-results'] },
  { extends: [js.configs.recommended, ...tseslint.configs.recommended], files: ['**/*.ts'] },
);
