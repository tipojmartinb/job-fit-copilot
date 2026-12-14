import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // The e2e files share one Postgres database and some of them count rows
    // globally, so running files in parallel can make them interfere.
    fileParallelism: false,
  },
});
