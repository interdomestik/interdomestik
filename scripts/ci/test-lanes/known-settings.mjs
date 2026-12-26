// What each place on the way to a lane sets, exactly as somebody has read it. A setting that is new,
// gone or different is refused: its value alone can keep a lane from starting or leave out tests.
// The names are the places that the errors name.

const LOCAL_DATABASE = 'postgresql://postgres:postgres@127.0.0.1:5432/interdomestik_test';
const SECRET_DATABASE =
  "${{ secrets.E2E_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/interdomestik_test' }}";
const SECRET_RLS_DATABASE =
  "${{ secrets.E2E_DATABASE_URL_RLS || secrets.E2E_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/interdomestik_test' }}";
const TEST_SECRET = 'test-secret-for-ci-only-do-not-use-in-production';
const SECRET_OR_TEST =
  "${{ secrets.BETTER_AUTH_SECRET || 'test-secret-for-ci-only-do-not-use-in-production' }}";
const LOCAL_WEB = 'http://127.0.0.1:3000';
const JOB_DATABASE = '${{ env.DATABASE_URL }}';

/** The environment of a workflow, a job or a step; a place that is not here sets none. */
export const ENVIRONMENT = {
  'ci.yml': {
    DATABASE_URL: SECRET_DATABASE,
    BETTER_AUTH_SECRET: SECRET_OR_TEST,
    NEXT_PUBLIC_APP_URL: LOCAL_WEB,
    BETTER_AUTH_URL: LOCAL_WEB,
    PORT: 3000,
    CI: 'true',
    TURBO_TOKEN: "${{ github.event_name == 'push' && secrets.TURBO_TOKEN || '' }}",
    TURBO_TEAM:
      "${{ github.event_name == 'push' && (vars.TURBO_TEAM || secrets.TURBO_TEAM) || '' }}",
    TURBO_REMOTE_CACHE_SIGNATURE_KEY:
      "${{ github.event_name == 'push' && secrets.TURBO_REMOTE_CACHE_SIGNATURE_KEY || '' }}",
    INTERDOMESTIK_TURBO_REMOTE_CACHE_READ_ONLY:
      "${{ github.event_name == 'pull_request' && '1' || '0' }}",
  },
  'ci.yml, job unit': {
    UPSTASH_REDIS_REST_URL: 'http://localhost:8080',
    UPSTASH_REDIS_REST_TOKEN: 'dummy-token',
    TURBO_TOKEN: '',
    TURBO_TEAM: '',
    TURBO_REMOTE_CACHE_SIGNATURE_KEY: '',
    INTERDOMESTIK_TURBO_REMOTE_CACHE_READ_ONLY: '1',
  },
  'ci.yml, job unit, step Measure and resolve coverage reuse': {
    GITHUB_TOKEN: '${{ github.token }}',
  },
  'ci.yml, job unit, step Coverage evidence ${{ steps.main_coverage_reuse.outputs.identity }}': {
    EXPECTED_IDENTITY: '${{ steps.main_coverage_reuse.outputs.identity }}',
  },
  'ci.yml, job e2e-gate': {
    DATABASE_URL: LOCAL_DATABASE,
    NODE_OPTIONS: '--max-old-space-size=4096',
  },
  'ci.yml, job e2e-gate, step Prepare E2E Database': {
    REQUIRE_JOURNAL_SCHEMA_PARITY: '1',
    RELEASE_PHASE_DISPOSABLE_CLUSTER: '1',
    RELEASE_PHASE_CI_DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:55432/postgres',
  },
  'ci.yml, job e2e-gate, step RLS Integration Test': {
    REQUIRE_RLS_POOL_OF_ONE: '1',
    REQUIRE_RLS_INTEGRATION: '1',
    REQUIRE_RLS_COVERAGE: '1',
  },
  'ci-pg17-staging.yml, job qualify': {
    DATABASE_URL: '',
    REQUIRE_STAGING_PG17_FRESH_RELEASE: '1',
  },
  'database-lanes.yml, job database-lanes-advisory': {
    DATABASE_URL: LOCAL_DATABASE,
    BETTER_AUTH_SECRET: TEST_SECRET,
    NEXT_PUBLIC_APP_URL: LOCAL_WEB,
    BETTER_AUTH_URL: LOCAL_WEB,
    PORT: 3000,
    TURBO_TOKEN: '',
    TURBO_TEAM: '',
    TURBO_REMOTE_CACHE_SIGNATURE_KEY: '',
    INTERDOMESTIK_TURBO_REMOTE_CACHE_READ_ONLY: '1',
  },
  'database-lanes.yml, job database-lanes-advisory, step Run advisory PG database tests': {
    MIGRATION_OUTCOME: '${{ steps.migration.outcome }}',
  },
  'database-lanes.yml, job database-lanes-advisory, step Report database selection and run unit tests':
    {
      BASE_SHA: '${{ github.event.pull_request.base.sha }}',
      HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
      PR_DRAFT: '${{ github.event.pull_request.draft }}',
    },
  'e2e-pr.yml, job e2e-runner': {
    CI: '1',
    PLAYWRIGHT: '1',
    INTERDOMESTIK_LOCAL_E2E: '1',
    IDENTITY_PUBLIC_SIGN_UP: 'open',
    DEFAULT_PUBLIC_TENANT_ID: 'tenant_ks',
    NEXT_PUBLIC_BILLING_TEST_MODE: '1',
    PORT: 3000,
    NEXT_PUBLIC_APP_URL: LOCAL_WEB,
    BETTER_AUTH_URL: LOCAL_WEB,
    DATABASE_URL: SECRET_DATABASE,
    BETTER_AUTH_SECRET: SECRET_OR_TEST,
    NODE_OPTIONS: '--max-old-space-size=4096',
    INTERDOMESTIK_TURBO_REMOTE_CACHE_READ_ONLY: '1',
    EVIDENCE_HEAD_SHA: '${{ github.event.pull_request.head.sha || github.sha }}',
  },
  'e2e-pr.yml, job e2e-runner, step Run PR E2E Gate': {
    E2E_LANE: '${{ matrix.script_lane }}',
    E2E_DATABASE_URL: JOB_DATABASE,
    E2E_DATABASE_URL_RLS: JOB_DATABASE,
    E2E_MAILPIT_API: 'http://127.0.0.1:8025',
    E2E_OTP_PROOF_REQUIRED: '1',
    E2E_SMTP_HOST: '127.0.0.1',
    E2E_SMTP_PORT: '1025',
    OTP_RATE_LIMIT_HMAC_SECRET:
      "${{ secrets.OTP_RATE_LIMIT_HMAC_SECRET || 'test-otp-rate-secret-for-ci-only-not-production' }}",
    PW_EVIDENCE_LANE: 'pr-gate',
  },
  'e2e-pr.yml, job e2e-runner, step Run PR Smoke E2E': {
    E2E_DATABASE_URL: JOB_DATABASE,
    E2E_DATABASE_URL_RLS: JOB_DATABASE,
    PW_EVIDENCE_LANE: 'pr-smoke',
  },
  'e2e-nightly.yml, job e2e': {
    CI: '1',
    PLAYWRIGHT: '1',
    INTERDOMESTIK_LOCAL_E2E: '1',
    IDENTITY_PUBLIC_SIGN_UP: 'open',
    DEFAULT_PUBLIC_TENANT_ID: 'tenant_ks',
    NEXT_PUBLIC_BILLING_TEST_MODE: '1',
    PORT: 3000,
    NEXT_PUBLIC_APP_URL: LOCAL_WEB,
    BETTER_AUTH_URL: LOCAL_WEB,
    DATABASE_URL: SECRET_DATABASE,
    DATABASE_URL_RLS: SECRET_RLS_DATABASE,
    E2E_DATABASE_URL: SECRET_DATABASE,
    E2E_DATABASE_URL_RLS: SECRET_RLS_DATABASE,
    BETTER_AUTH_SECRET: SECRET_OR_TEST,
  },
  './.github/actions/setup, step Prepare private hosted Node cache': {
    RUNNER_ENVIRONMENT: '${{ runner.environment }}',
  },
  './.github/actions/setup, step Provision private hosted Node': {
    RUNNER_ENVIRONMENT: '${{ runner.environment }}',
    PRIVATE_NODE_CACHE: '${{ steps.private-node-cache.outputs.path }}',
  },
  './.github/actions/setup, step Ensure ripgrep': {
    GH_TOKEN: '${{ github.token }}',
  },
  './.github/actions/setup, step Verify private hosted Node': {
    RUNNER_ENVIRONMENT: '${{ runner.environment }}',
    PRIVATE_NODE_CACHE: '${{ steps.private-node-cache.outputs.path }}',
    NODE_SETUP_STARTED: '${{ steps.private-node-cache.outputs.started }}',
  },
  './.github/actions/validation-surface, step Resolve main E2E exact-tree reuse': {
    GITHUB_TOKEN: '${{ github.token }}',
  },
  './.github/actions/validation-surface, step Normalize main E2E reuse decision': {
    RESOLVER_RESULT:
      '${{ steps.main_e2e_reuse_raw.outcome }}:${{ steps.main_e2e_reuse_raw.outputs.reuse }}',
  },
  './.github/actions/validation-surface, step Select legacy validation surface': {
    BASE_SHA:
      "${{ github.event_name == 'pull_request' && github.event.pull_request.base.sha || github.event.before }}",
    HEAD_SHA:
      "${{ github.event_name == 'pull_request' && github.event.pull_request.head.sha || github.sha }}",
  },
};

/** The inputs of the actions; those at a fixed commit stand in known-forms.mjs. */
export const INPUTS = {
  'ci.yml, job validation-surface, step 1': {
    'fetch-depth': 0,
  },
  'ci.yml, job unit, step 1': {
    ref: '${{ github.sha }}',
  },
  'ci.yml, job e2e-gate, step 1': {
    'fetch-depth': 0,
  },
  'ci.yml, job e2e-gate, step 2': {
    'install-playwright': "${{ github.event_name != 'pull_request' }}",
  },
  'ci-pg17-staging.yml, job qualify, step 1': {
    'persist-credentials': false,
  },
  'contracts-nightly.yml, job contracts, step 1': {
    ref: '${{ github.sha }}',
    'fetch-depth': 0,
    'persist-credentials': false,
  },
  'database-lanes.yml, job advisory-validation-surface, step 1': {
    'fetch-depth': 0,
    'persist-credentials': false,
  },
  'database-lanes.yml, job database-lanes-advisory, step 1': {
    'fetch-depth': 0,
    'persist-credentials': false,
  },
  'e2e-pr.yml, job e2e-preflight, step 1': {
    'fetch-depth': 1,
  },
  'e2e-pr.yml, job e2e-runner, step 1': {
    ref: '${{ github.event.pull_request.head.sha || github.sha }}',
    'fetch-depth': 1,
  },
  'e2e-pr.yml, job e2e-runner, step 2': {
    'install-playwright': true,
  },
  'e2e-nightly.yml, job e2e, step Setup': {
    'install-playwright': true,
  },
  'test-lanes.yml, job membership, step 1': {
    'persist-credentials': false,
  },
  'test-lanes.yml, job tools, step 1': {
    ref: '${{ github.sha }}',
    'fetch-depth': 0,
    'persist-credentials': false,
  },
  './.github/actions/setup, step Setup pnpm': {
    version: '10.28.2',
  },
  './.github/actions/setup, step Setup Node': {
    'node-version-file': '.nvmrc',
    cache: 'pnpm',
  },
  './.github/actions/setup, step Playwright Browser Cache': {
    path: '~/.cache/ms-playwright',
    key: "${{ runner.os }}-playwright-${{ hashFiles('pnpm-lock.yaml') }}",
    'restore-keys': '${{ runner.os }}-playwright-\n',
  },
  './.github/actions/validation-surface, step 1': {
    'node-version-file': '.nvmrc',
    'package-manager-cache': false,
  },
};
