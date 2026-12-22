import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    env: { JWT_SECRET: 'unit-test-secret-not-used-anywhere-else-0000', NODE_ENV: 'test' },
  },
});
