import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';
import { configureManagedRuntimeDatabaseEnv } from './playwright-database-env';
import { resolvePlaywrightNetwork } from './playwright-network';

// WP-18 managed built-app lane. Selected only with --config, inside the environment that
// e2e/gate/wp18-managed-harness.ts allows. It loads no .env file and provisions no role.
if (process.env.WP18_MANAGED_RUNTIME_ONLY !== '1') {
  throw new Error('playwright.wp18.config.ts requires WP18_MANAGED_RUNTIME_ONLY=1');
}
if (process.env.PW_EXTERNAL_SERVER !== '0' || process.env.PW_REUSE_SERVER !== '0') {
  throw new Error(
    'The managed WP-18 run starts its own server: set PW_EXTERNAL_SERVER=0 and PW_REUSE_SERVER=0'
  );
}
configureManagedRuntimeDatabaseEnv();

const { BASE_URL, BIND_HOST, PORT } = resolvePlaywrightNetwork();
const RESULTS = path.resolve(__dirname, 'test-results', 'wp18');
const project = (name: string, tenant: string, locale: string) => {
  const host = `${tenant}.${BIND_HOST}.nip.io:${PORT}`;
  return {
    name,
    use: {
      ...devices['Desktop Chrome'],
      baseURL: `http://${host}/${locale}`,
      extraHTTPHeaders: { 'x-forwarded-host': host },
    },
  };
};

export default defineConfig({
  testDir: './e2e',
  testMatch: [
    'gate/staff-member-import.spec.ts',
    'gate/admin-member-import-review.spec.ts',
    'gate/wp18-session-outage.spec.ts',
  ],
  forbidOnly: true,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  outputDir: path.join(RESULTS, 'artifacts'),
  reporter: [['list'], ['json', { outputFile: path.join(RESULTS, 'report.json') }]],
  use: {
    // Traces and videos would record cookies and uploaded rows.
    trace: 'off',
    video: 'off',
    screenshot: 'off',
    actionTimeout: 20_000,
    navigationTimeout: 60_000,
    contextOptions: { reducedMotion: 'reduce' },
  },
  projects: [project('gate-ks-sq', 'ks', 'sq'), project('gate-mk-mk', 'mk', 'mk')],
  webServer: {
    command: 'node e2e/gate/wp18-managed-server.mjs',
    url: `${BASE_URL}/robots.txt`,
    reuseExistingServer: false,
    timeout: 120_000,
    // Reports serialize this object. Credentials reach the launcher by inheritance.
    env: { NODE_ENV: 'production', PORT: String(PORT), HOSTNAME: BIND_HOST },
  },
});
