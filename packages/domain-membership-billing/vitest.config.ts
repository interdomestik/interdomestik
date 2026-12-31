import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@interdomestik/domain-leads/payment': path.resolve(
        __dirname,
        '../domain-leads/src/payment.ts'
      ),
      '@interdomestik/domain-leads/cash-decision': path.resolve(
        __dirname,
        '../domain-leads/src/cash-decision.ts'
      ),
      '@interdomestik/domain-leads/convert': path.resolve(
        __dirname,
        '../domain-leads/src/convert.ts'
      ),
      '@interdomestik/domain-referrals': path.resolve(__dirname, '../domain-referrals/src'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html', 'lcov'],
      reportsDirectory: './coverage',
      exclude: ['node_modules/', 'src/test/', '**/*.d.ts'],
    },
  },
});
