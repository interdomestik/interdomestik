import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@interdomestik/domain-referrals': path.resolve(__dirname, '../domain-referrals/src'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    globalSetup:
      process.env.BILLING_RLS_INTEGRATION === '1' && process.env.DATABASE_URL
        ? ['./src/prior-paid-import/__tests__/command-template.setup.ts']
        : [],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html', 'lcov'],
      reportsDirectory: './coverage',
      exclude: ['node_modules/', 'src/test/', '**/*.d.ts'],
    },
  },
});
