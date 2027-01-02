import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import yaml from 'js-yaml';

const root = path.resolve(import.meta.dirname, '../..');
const workflow = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8'));
const findStep = (steps, name) => steps.find(step => step?.name === name);

function assertRlsRun(command) {
  assert.equal(command, 'pnpm db:rls:test');
}

test('CI RLS contract rejects an early successful exit', () => {
  const rls = findStep(workflow.jobs['e2e-gate'].steps, 'RLS Integration Test');
  assert.throws(() => assertRlsRun(`exit 0\n${rls.run}`), { code: 'ERR_ASSERTION' });
});

test('CI audit preserves full E2E, tenant guard, and architecture guards', () => {
  const auditAction = './.github/actions/ci-audit-verdict';
  assert.ok(workflow.jobs.audit.steps.some(step => step.uses === auditAction));
  const { runs } = yaml.load(fs.readFileSync(path.join(root, auditAction, 'action.yml'), 'utf8'));
  const auditRun = findStep(runs.steps, 'Run Audits').run;
  assert.match(auditRun, /pnpm check:e2e-contracts\b/u);
  assert.doesNotMatch(auditRun, /check:e2e-contracts:base/u);
  assert.match(auditRun, /pnpm check:tenant-guard\b/u);
  assert.doesNotMatch(auditRun, /pnpm check:db-access\b/u);
  assert.match(auditRun, /pnpm check:architecture-boundaries/u);
});

test('CI RLS integration requires both integration and coverage guards', () => {
  const rls = findStep(workflow.jobs['e2e-gate'].steps, 'RLS Integration Test');
  assert.equal(rls.env.REQUIRE_RLS_INTEGRATION, '1');
  assert.equal(rls.env.REQUIRE_RLS_POOL_OF_ONE, '1');
  assert.equal(rls.env.REQUIRE_RLS_COVERAGE, '1');
  const checkout = workflow.jobs['e2e-gate'].steps.find(
    step => step.uses === 'actions/checkout@v5'
  );
  assert.equal(checkout.with['fetch-depth'], 0);
  assertRlsRun(rls.run);
  assert.equal(
    workflow.jobs['e2e-gate'].env.DATABASE_URL,
    'postgresql://postgres:postgres@127.0.0.1:5432/interdomestik_test'
  );
  const rootScripts = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts;
  const communicationsScripts = JSON.parse(
    fs.readFileSync(path.join(root, 'packages/domain-communications/package.json'), 'utf8')
  ).scripts;
  const billingScripts = JSON.parse(
    fs.readFileSync(path.join(root, 'packages/domain-membership-billing/package.json'), 'utf8')
  ).scripts;
  assert.equal(
    rootScripts['db:rls:test'],
    [
      'pnpm --filter @interdomestik/database test:rls',
      'pnpm --filter @interdomestik/domain-communications test:rls',
      'pnpm --filter @interdomestik/domain-membership-billing test:rls',
      'pnpm --filter @interdomestik/domain-users test:rls',
      'pnpm db:rls:test:staff-detail',
    ].join(' && ')
  );
  assert.equal(rootScripts['db:rls:test:staff-detail'], 'node scripts/run-staff-detail-rls.mjs');
  assert.equal(
    communicationsScripts['test:rls'],
    'pnpm --filter @interdomestik/domain-claims test:rls'
  );
  const claimsScripts = JSON.parse(
    fs.readFileSync(path.join(root, 'packages/domain-claims/package.json'), 'utf8')
  ).scripts;
  // Each message suite grants its own role on shared catalog rows, so files run one at a time.
  assert.equal(
    claimsScripts['test:rls'],
    [
      'MESSAGE_RLS_INTEGRATION=1 REQUIRE_RLS_INTEGRATION=1 node ../../scripts/ci/pool-proof/run.mjs vitest run --no-file-parallelism',
      'src/claims/message-integration/tenant-context.integration.test.ts',
      'src/claims/message-integration/send-negative-matrix.integration.test.ts',
      'src/claims/message-integration/send-idempotency.integration.test.ts',
      'src/claims/message-integration/send-idempotency-overlap.integration.test.ts',
      'src/claims/message-integration/send-reassignment.integration.test.ts',
      'src/claims/message-integration/public-reply-notification.integration.test.ts',
      'src/claims/jurist-projection.rls.test.ts',
      'src/claims/jurist-projection-concurrency.rls.test.ts',
      'src/claims/jurist-reference.rls.test.ts',
      'src/claims/jurist-writer.rls.test.ts',
    ].join(' ')
  );
  assert.equal(
    billingScripts['test:rls'],
    [
      'BILLING_RLS_INTEGRATION=1 REQUIRE_RLS_INTEGRATION=1 node ../../scripts/ci/pool-proof/run.mjs vitest run --no-file-parallelism',
      'src/port/individual-sales.rls.test.ts',
      'src/port/individual-sales-overlap.rls.test.ts',
      'src/port/individual-sale-age-boundary.rls.test.ts',
      'src/port/individual-sale-weekly-rate.rls.test.ts',
      'src/sponsors/sponsor-privacy.rls.test.ts',
      'src/sponsors/mail-outbox.delivery.rls.test.ts',
      'src/sponsors/mail-outbox.activation-races.rls.test.ts',
      'src/sponsors/mail-outbox.readers.rls.test.ts',
      'src/sponsors/mail-outbox.settlement.rls.test.ts',
      'src/expiry-deliveries/expiry-deliveries.rls.test.ts',
      'src/expiry-deliveries/expiry-authorization-race.rls.test.ts',
      'src/expiry-deliveries/expiry-slow-commit.rls.test.ts',
      'src/renewal-notices/renewal-notices.switch.rls.test.ts',
      'src/renewal-notices/renewal-notices.redelivery.rls.test.ts',
      'src/renewal-notices/renewal-notices.limit.rls.test.ts',
      'src/renewal-notices/renewal-notices.pages.rls.test.ts',
      'src/renewal-notices/renewal-notices.concurrency.rls.test.ts',
      'src/renewal-notices/renewal-notices.skiprace.rls.test.ts',
      'src/renewal-notices/renewal-notices.insert.rls.test.ts',
      'src/renewal-notices/renewal-notices.transitions.rls.test.ts',
      'src/renewal-notices/renewal-notices.cutoff.rls.test.ts',
      'src/renewal-notices/renewal-notices.lastday.rls.test.ts',
      'src/renewal-notices/renewal-notices.calendar.rls.test.ts',
      'src/renewal-notices/renewal-notices.unresolved.rls.test.ts',
      'src/renewal-notices/renewal-notices.named.rls.test.ts',
      'src/renewal-notices/renewal-notices.named-erasure.rls.test.ts',
      'src/renewal-notices/renewal-notices.named-left-company.rls.test.ts',
      'src/renewal-notices/renewal-notices.named-opt-out.rls.test.ts',
      'src/renewal-notices/renewal-notices.ambiguous.rls.test.ts',
      'src/renewal-notices/renewal-notices.classify.rls.test.ts',
      'src/renewal-notices/renewal-notices.lostfinish.rls.test.ts',
      'src/renewal-notices/renewal-notices.overlap.rls.test.ts',
      'src/renewal-notices/renewal-notices.overlapheld.rls.test.ts',
      'src/renewal-notices/renewal-notices.wrongscope.rls.test.ts',
      'src/period-eligibility/eligibility.rls.test.ts',
      'src/period-eligibility/eligibility-concurrency.rls.test.ts',
      'src/period-eligibility/eligibility-isolation.rls.test.ts',
      'src/prior-paid-import/authority.rls.test.ts',
      'src/prior-paid-import/commands.rls.test.ts',
      'src/prior-paid-import/company-proof.rls.test.ts',
      'src/prior-paid-import/consumption.rls.test.ts',
      'src/prior-paid-import/decisions-concurrency.rls.test.ts',
      'src/prior-paid-import/decisions.rls.test.ts',
      'src/prior-paid-import/finance-withdrawal.rls.test.ts',
      'src/prior-paid-import/invalidations.rls.test.ts',
      'src/prior-paid-import/journal-consistency.rls.test.ts',
      'src/prior-paid-import/lock-protocol.rls.test.ts',
      'src/prior-paid-import/principal-identity.rls.test.ts',
      'src/prior-paid-import/privacy.rls.test.ts',
      'src/prior-paid-import/source-recorder.rls.test.ts',
      'src/prior-paid-import/submission.rls.test.ts',
      'src/member-import/commands.rls.test.ts',
      '&& REQUIRE_RLS_INTEGRATION=1 node ../../scripts/ci/pool-proof/run.mjs tsx --test --test-concurrency=1 test/exchange-rates-port.test.ts test/exchange-rates-overlap.test.ts',
    ].join(' ')
  );
  assert.equal(billingScripts['test:rls:upgrade'], undefined);
});
