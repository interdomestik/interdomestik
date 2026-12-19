import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { configureE2eDatabaseEnv } from './playwright-database-env';
import { resolvePlaywrightNetwork } from './playwright-network';
const { BASE_URL, BIND_HOST, PORT } = resolvePlaywrightNetwork();
const WEB_SERVER_SCRIPT = path.resolve(__dirname, '../../scripts/e2e-webserver.sh');
const doorBaseUrl = (hostWithPort: string, locale: string) => `http://${hostWithPort}/${locale}`;
const AUTH_DIR = path.resolve(__dirname, './e2e/.auth');
const KS_MEMBER_STATE = path.join(AUTH_DIR, 'ks', 'member.json');
const MK_MEMBER_STATE = path.join(AUTH_DIR, 'mk', 'member.json');
const DOOR_KS_MEMBER_STATE = path.join(AUTH_DIR, 'door-ks', 'member.json');
const GATE_STATE_DIR = path.resolve(__dirname, '.playwright', 'state');
const GATE_KS_STATE = path.join(GATE_STATE_DIR, 'ks.json');
const GATE_MK_STATE = path.join(GATE_STATE_DIR, 'mk.json');
const REQUESTED_EVIDENCE_LANE = process.env.PW_EVIDENCE_LANE ?? 'default';
let EVIDENCE_LANE: '' | 'pr-gate' | 'pr-smoke';
switch (REQUESTED_EVIDENCE_LANE) {
  case 'default':
    EVIDENCE_LANE = '';
    break;
  case 'pr-gate':
    EVIDENCE_LANE = 'pr-gate';
    break;
  case 'pr-smoke':
    EVIDENCE_LANE = 'pr-smoke';
    break;
  default:
    throw new Error('PW_EVIDENCE_LANE_INVALID');
}
const TEST_RESULTS_DIR = path.resolve(__dirname, 'test-results', EVIDENCE_LANE);
const HTML_REPORT_DIR = path.resolve(__dirname, 'playwright-report', EVIDENCE_LANE);
const JUNIT_REPORT_FILE = path.join(TEST_RESULTS_DIR, 'junit.xml');
const JSON_REPORT_FILE = path.join(TEST_RESULTS_DIR, 'report.json');
const GATE_DEFAULT_MATCH = ['gate/**/*.spec.ts'];
const GATE_SECURITY_MATCH = [
  'security/headers.spec.ts',
  'security/upload-cross-tenant.spec.ts',
  'security/csp-report-only-scripts.spec.ts',
];
const PILOT_MATRIX_MATCH_GUARD = '/pilot/';
const RUNNING_PILOT_MATRIX = process.argv.some(arg => arg.includes(PILOT_MATRIX_MATCH_GUARD));
const GATE_MK_PILOT_MATCH = [
  'pilot/c2-02-cross-tenant-artifact-isolation.spec.ts',
  'pilot/c2-03-cross-tenant-write-isolation.spec.ts',
  'pilot/c2-04-cross-tenant-staff-member-write-isolation.spec.ts',
];
const GATE_MK_CONTRACT_MATCH = [
  ...GATE_DEFAULT_MATCH,
  ...GATE_SECURITY_MATCH,
  'gate/seed-contract.spec.ts',
  'gate/tenant-resolution.spec.ts',
];
const GATE_AL_PILOT_MATCH = ['pilot/c2-03-cross-tenant-write-isolation.spec.ts'];
const GATE_KS_TEST_MATCH = [...GATE_DEFAULT_MATCH, ...GATE_SECURITY_MATCH];
const GATE_MK_TEST_MATCH = RUNNING_PILOT_MATRIX
  ? [...GATE_DEFAULT_MATCH, ...GATE_SECURITY_MATCH, ...GATE_MK_PILOT_MATCH]
  : [...GATE_DEFAULT_MATCH, ...GATE_SECURITY_MATCH];
const GATE_AL_TEST_MATCH = RUNNING_PILOT_MATRIX
  ? [...GATE_SECURITY_MATCH, ...GATE_AL_PILOT_MATCH]
  : [...GATE_SECURITY_MATCH];
const CRM_VISUAL_TEST_MATCH = ['visual/crm-reporting.visual.spec.ts'];
const CRM_VISUAL_VIEWPORT = { width: 1280, height: 900 };
const FRONT_DOOR_TEST_MATCH = ['door/front-door-session-context.spec.ts'];
const DOOR_DASHBOARD_SMOKE_MATCH = ['smoke/ida-dashboard-smoke.spec.ts'];
// Front-door specs run only in the front-door and smoke-door projects, selected by project (the
// gate lanes match only gate/**) rather than skipped in the spec, so a lane can never pass by
// skipping every door test.
const FRONT_DOOR_ONLY_SPECS = [
  /door\/front-door-session-context\.spec\.ts$/,
  /smoke\/ida-dashboard-smoke\.spec\.ts$/,
];
const ENABLE_FRONT_DOOR_PROJECTS = process.env.PW_FRONT_DOOR === '1';
const STRICT_DESKTOP_TIMEOUTS = {
  actionTimeout: 20 * 1000,
  navigationTimeout: 60 * 1000,
};
function strictDesktopUse(
  baseURL: string,
  extraHTTPHeaders: Record<string, string>,
  extraUse: Record<string, unknown> = {}
) {
  return {
    ...devices['Desktop Chrome'],
    baseURL,
    extraHTTPHeaders,
    ...STRICT_DESKTOP_TIMEOUTS,
    ...extraUse,
  };
}
function setupUse(baseURL: string, extraHTTPHeaders: Record<string, string>) {
  return {
    ...devices['Desktop Chrome'],
    baseURL,
    extraHTTPHeaders,
  };
}
function requireState(statePath: string) {
  if (fs.existsSync(statePath)) return;
  throw new Error(
    [
      `Missing storageState: ${statePath}`,
      'Generate it with:',
      '  pnpm --filter @interdomestik/web test:e2e -- e2e/setup.state.spec.ts --project=setup-ks --project=setup-mk',
    ].join('\n')
  );
}
// Fail fast when running the fast gate lanes locally/CI.
// This prevents confusing auth redirect cascades.
if (process.env.PW_FAST_GATES === '1') {
  requireState(GATE_KS_STATE);
  requireState(GATE_MK_STATE);
}
// Manual env loading to satisfy track:audit (forbidden patterns avoided)
const envPaths = [
  path.resolve(__dirname, '../../.env'),
  path.resolve(__dirname, '../../.env.local'),
  path.resolve(__dirname, '.env'),
  path.resolve(__dirname, '.env.local'),
];
// Preserve explicit caller-provided env (including empty values), while still
// allowing later env files (e.g. .env.local) to override earlier ones.
const inheritedEnvKeys = new Set(Object.keys(process.env));
function loadEnvManual(envPath: string) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  content.split('\n').forEach(line => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const [key, ...values] = trimmed.split('=');
    if (key && values.length > 0) {
      const val = values.join('=').trim().replace(/^['"]/, '').replace(/['"]$/, '');
      if (inheritedEnvKeys.has(key)) return;
      process.env[key] = val;
    }
  });
}
envPaths.forEach(loadEnvManual);
function envOrFallback(name: string, fallback: string): string {
  const rawValue = process.env[name];
  if (typeof rawValue !== 'string') {
    return fallback;
  }

  const normalized = rawValue.trim();
  return normalized.length > 0 ? normalized : fallback;
}

const RAW_PADDLE_ENV = envOrFallback('NEXT_PUBLIC_PADDLE_ENV', 'sandbox').toLowerCase();
const NORMALIZED_PADDLE_ENV =
  RAW_PADDLE_ENV.split(/\s+/)[0] === 'production' ? 'production' : 'sandbox';
process.env.NEXT_PUBLIC_PADDLE_ENV = NORMALIZED_PADDLE_ENV;

const PADDLE_SHARED_API_KEY = envOrFallback('PADDLE_API_KEY', 'pdl_api_key_e2e_shared');
const PADDLE_SHARED_WEBHOOK_SECRET = envOrFallback('PADDLE_WEBHOOK_SECRET_KEY', 'whsec_e2e_shared');
const PADDLE_API_KEY_KS = envOrFallback('PADDLE_API_KEY_KS', `${PADDLE_SHARED_API_KEY}_ks`);
const PADDLE_API_KEY_MK = envOrFallback('PADDLE_API_KEY_MK', `${PADDLE_SHARED_API_KEY}_mk`);
const PADDLE_API_KEY_AL = envOrFallback('PADDLE_API_KEY_AL', `${PADDLE_SHARED_API_KEY}_al`);
const PADDLE_WEBHOOK_SECRET_KEY_KS = envOrFallback(
  'PADDLE_WEBHOOK_SECRET_KEY_KS',
  `${PADDLE_SHARED_WEBHOOK_SECRET}_ks`
);
const PADDLE_WEBHOOK_SECRET_KEY_MK = envOrFallback(
  'PADDLE_WEBHOOK_SECRET_KEY_MK',
  `${PADDLE_SHARED_WEBHOOK_SECRET}_mk`
);
const PADDLE_WEBHOOK_SECRET_KEY_AL = envOrFallback(
  'PADDLE_WEBHOOK_SECRET_KEY_AL',
  `${PADDLE_SHARED_WEBHOOK_SECRET}_al`
);

process.env.PADDLE_API_KEY_KS = PADDLE_API_KEY_KS;
process.env.PADDLE_API_KEY_MK = PADDLE_API_KEY_MK;
process.env.PADDLE_API_KEY_AL = PADDLE_API_KEY_AL;
process.env.PADDLE_WEBHOOK_SECRET_KEY_KS = PADDLE_WEBHOOK_SECRET_KEY_KS;
process.env.PADDLE_WEBHOOK_SECRET_KEY_MK = PADDLE_WEBHOOK_SECRET_KEY_MK;
process.env.PADDLE_WEBHOOK_SECRET_KEY_AL = PADDLE_WEBHOOK_SECRET_KEY_AL;

// One entry door (owner, 2026-12-19): every lane uses the local door, never a tenant host. The
// app admits exactly the configured NEUTRAL_DOOR_HOST, so all lanes share one authority. Chromium
// treats `*.localhost` as a secure context, so the OTP secure-save and Better Auth origin checks
// run on the same door; CI maps the name to loopback (scripts/ci/ensure-local-test-hosts.mjs).
// The retired IDA_HOST name makes the app answer 503, so it is refused here first.
if (typeof process.env.IDA_HOST === 'string') {
  throw new TypeError('IDA_HOST is retired; set NEUTRAL_DOOR_HOST (exact host:port) instead');
}
const DOOR_HOST = envOrFallback('NEUTRAL_DOOR_HOST', `interdomestik.localhost:${PORT}`);
const DOOR_ORIGIN = `http://${DOOR_HOST}`;
process.env.NEUTRAL_DOOR_HOST = DOOR_HOST;
process.env.NEXT_PUBLIC_APP_URL = DOOR_ORIGIN;
process.env.BETTER_AUTH_URL = DOOR_ORIGIN;

fs.mkdirSync(TEST_RESULTS_DIR, { recursive: true });

const restrictedServerPrefix = configureE2eDatabaseEnv();
const useExternalWebServer = process.env.PW_EXTERNAL_SERVER === '1';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 4 : '50%',
  reporter: process.env.CI
    ? [
        ['html', { outputFolder: HTML_REPORT_DIR }],
        ['list'],
        ['junit', { outputFile: JUNIT_REPORT_FILE }],
        ['json', { outputFile: JSON_REPORT_FILE }],
      ]
    : [
        ['list'],
        ['junit', { outputFile: JUNIT_REPORT_FILE }],
        ['json', { outputFile: JSON_REPORT_FILE }],
      ],
  timeout: 60 * 1000,
  outputDir: path.join(TEST_RESULTS_DIR, 'artifacts'),
  snapshotDir: './e2e/snapshots',
  expect: {
    timeout: 5 * 1000,
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.1,
    },
  },
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    video: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 15 * 1000,
    navigationTimeout: 60 * 1000,
    contextOptions: {
      reducedMotion: 'reduce',
    },
  },
  projects: [
    // ═══════════════════════════════════════════════════════════════════════════
    // FAST GATE LANES (No deps)
    // - Runs only e2e/gate/**
    // - Does not generate state
    // - Uses prebuilt storageState under .playwright/state
    // Enable fail-fast state validation by setting PW_FAST_GATES=1.
    // ═══════════════════════════════════════════════════════════════════════════
    {
      name: 'gate-ks-sq',
      testMatch: GATE_KS_TEST_MATCH,
      use: strictDesktopUse(doorBaseUrl(DOOR_HOST, 'sq'), {}, { storageState: GATE_KS_STATE }),
    },
    {
      name: 'gate-mk-mk',
      testMatch: GATE_MK_TEST_MATCH,
      use: strictDesktopUse(doorBaseUrl(DOOR_HOST, 'mk'), {}, { storageState: GATE_MK_STATE }),
    },
    {
      name: 'gate-mk-contract',
      testMatch: GATE_MK_CONTRACT_MATCH,
      use: strictDesktopUse(doorBaseUrl(DOOR_HOST, 'mk'), {}, { storageState: GATE_MK_STATE }),
    },
    {
      name: 'gate-al-sq',
      testMatch: GATE_AL_TEST_MATCH,
      use: strictDesktopUse(doorBaseUrl(DOOR_HOST, 'sq'), {}),
    },

    ...(ENABLE_FRONT_DOOR_PROJECTS
      ? [
          {
            name: 'front-door-ks',
            testMatch: FRONT_DOOR_TEST_MATCH,
            use: strictDesktopUse(doorBaseUrl(DOOR_HOST, 'sq'), { 'x-tenant-id': 'tenant_ks' }),
          },
          {
            name: 'front-door-mk',
            testMatch: FRONT_DOOR_TEST_MATCH,
            use: strictDesktopUse(doorBaseUrl(DOOR_HOST, 'mk'), { 'x-tenant-id': 'tenant_mk' }),
          },
        ]
      : []),

    // ═══════════════════════════════════════════════════════════════════════════
    // CRM VISUAL BASELINE LANES (opt-in)
    // - Runs only the CRM visual baseline spec.
    // - Not wired into e2e:gate, pr:verify, or required merge gates.
    // ═══════════════════════════════════════════════════════════════════════════
    {
      name: 'crm-visual-ks-sq',
      testMatch: CRM_VISUAL_TEST_MATCH,
      grep: /@crm-visual-ks-sq/,
      retries: process.env.CI ? 1 : 0,
      use: strictDesktopUse(
        doorBaseUrl(DOOR_HOST, 'sq'),
        {},
        { viewport: CRM_VISUAL_VIEWPORT, colorScheme: 'light' }
      ),
    },
    {
      name: 'crm-visual-mk-mk',
      testMatch: CRM_VISUAL_TEST_MATCH,
      grep: /@crm-visual-mk-mk/,
      retries: process.env.CI ? 1 : 0,
      use: strictDesktopUse(
        doorBaseUrl(DOOR_HOST, 'mk'),
        {},
        { viewport: CRM_VISUAL_VIEWPORT, colorScheme: 'light' }
      ),
    },

    // ═══════════════════════════════════════════════════════════════════════════
    // SETUP PROJECTS - Generate auth states per tenant
    // ═══════════════════════════════════════════════════════════════════════════
    {
      name: 'setup-ks',
      testMatch: /setup\.state\.spec\.ts/,
      use: setupUse(doorBaseUrl(DOOR_HOST, 'sq'), {}),
    },
    {
      name: 'setup-mk',
      testMatch: /setup\.state\.spec\.ts/,
      use: setupUse(doorBaseUrl(DOOR_HOST, 'mk'), {}),
    },
    {
      name: 'setup-door-ks',
      testMatch: /setup\.state\.spec\.ts/,
      use: setupUse(doorBaseUrl(DOOR_HOST, 'sq'), { 'x-tenant-id': 'tenant_ks' }),
    },

    // ═══════════════════════════════════════════════════════════════════════════
    // TEST LANES - Isolated by Tenant + Locale
    // ═══════════════════════════════════════════════════════════════════════════
    {
      name: 'ks-sq',
      dependencies: ['setup-ks'],
      use: {
        ...devices['Desktop Chrome'],
        baseURL: doorBaseUrl(DOOR_HOST, 'sq'),
        storageState: KS_MEMBER_STATE,
      },
      testIgnore: [
        /setup\.state\.spec\.ts/,
        /claim-resolver-isolation\.spec\.ts/,
        /visual\/.*\.spec\.ts/,
        ...FRONT_DOOR_ONLY_SPECS,
      ], // Ignore MK tests, opt-in visual baselines and door-only specs
    },
    {
      name: 'mk-mk',
      dependencies: ['setup-mk'],
      use: {
        ...devices['Desktop Chrome'],
        baseURL: doorBaseUrl(DOOR_HOST, 'mk'),
        storageState: MK_MEMBER_STATE,
      },
      // Mirror the ks-sq lane: run the normal E2E suite against the MK tenant + mk locale.
      testIgnore: [/setup\.state\.spec\.ts/, /visual\/.*\.spec\.ts/, ...FRONT_DOOR_ONLY_SPECS],
    },
    {
      name: 'pilot-mk',
      use: {
        ...devices['Desktop Chrome'],
        baseURL: doorBaseUrl(DOOR_HOST, 'en'),
      },
      testMatch: ['pilot/**/*.spec.ts'],
    },

    // ═══════════════════════════════════════════════════════════════════════════
    // SMOKE (canonical door lane)
    // ═══════════════════════════════════════════════════════════════════════════
    {
      name: 'smoke-door',
      dependencies: ['setup-door-ks'],
      testMatch: DOOR_DASHBOARD_SMOKE_MATCH,
      use: strictDesktopUse(
        doorBaseUrl(DOOR_HOST, 'sq'),
        { 'x-tenant-id': 'tenant_ks' },
        { storageState: DOOR_KS_MEMBER_STATE }
      ),
    },

    // ═══════════════════════════════════════════════════════════════════════════
    // SMOKE (KS member on the door)
    // ═══════════════════════════════════════════════════════════════════════════
    {
      name: 'smoke',
      dependencies: ['setup-ks'], // Default to KS for general smoke
      testMatch: /.*\.spec\.ts/,
      testIgnore: [/visual\/.*\.spec\.ts/, ...FRONT_DOOR_ONLY_SPECS],
      use: strictDesktopUse(doorBaseUrl(DOOR_HOST, 'sq'), {}, { storageState: KS_MEMBER_STATE }),
    },
  ],
  webServer: useExternalWebServer
    ? undefined
    : {
        // E2E runs against a production server (Next `start`) for artifact consistency.
        // Orchestration (build/migrate/seed) is explicit and performed outside Playwright.
        command: `${restrictedServerPrefix}bash ${WEB_SERVER_SCRIPT}`,
        // Use a static readiness URL. DB correctness is enforced by gatekeeper before
        // Playwright starts; /api/health can report degraded states unrelated to
        // webserver boot and block test startup.
        url: `${BASE_URL}/robots.txt`,
        reuseExistingServer: process.env.PW_REUSE_SERVER === '1',
        timeout: 300 * 1000,
        // Playwright inherits process.env; never list secrets here because JSON reports serialize env.
        env: {
          NODE_ENV: 'production',
          PORT: String(PORT),
          HOSTNAME: BIND_HOST,
          NODE_OPTIONS: [process.env.NODE_OPTIONS, '--dns-result-order=ipv4first']
            .filter(Boolean)
            .join(' '),
          NEXT_PUBLIC_APP_URL: DOOR_ORIGIN,
          BETTER_AUTH_URL: DOOR_ORIGIN,
          NEUTRAL_DOOR_HOST: DOOR_HOST,
          BETTER_AUTH_TRUSTED_ORIGINS: DOOR_ORIGIN,
          INTERDOMESTIK_AUTOMATED: '1',
          INTERDOMESTIK_LOCAL_E2E: '1',
          IDENTITY_PUBLIC_SIGN_UP: 'open',
          DEFAULT_PUBLIC_TENANT_ID: process.env.DEFAULT_PUBLIC_TENANT_ID || 'tenant_ks',
          INTERDOMESTIK_E2E_DIAGNOSTICS: '1',
          INTERDOMESTIK_E2E_FAKE_STORAGE_SIGNING: '1',
          PLAYWRIGHT: '1',
          BILLING_TEST_MODE: '1',
          NEXT_PUBLIC_BILLING_TEST_MODE: '1',
          // Disable Sentry noise in E2E (placeholder DSNs cause console errors that break tests).
          SENTRY_DSN: '',
          NEXT_PUBLIC_SENTRY_DSN: '',
          // Disable rate limiting completely by unsetting Upstash vars
          UPSTASH_REDIS_REST_URL: '',
          UPSTASH_REDIS_REST_TOKEN: '',
        },
      },
});
