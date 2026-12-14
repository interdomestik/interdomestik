import { packageCommandRuntime } from '../../package-command-runtime.mjs';
// Prepare one disposable local mutation. Never patch the candidate checkout.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { root } from './observer.mjs';
import { confinedPath } from './paths.mjs';

const [mode, destination] = process.argv.slice(2);
const base = 'a96862494de6c2a7f68cfa595052104ae28f02f5';
const git = (...args) =>
  execFileSync('/usr/bin/git', args, { cwd: root, encoding: 'utf8' }).trimEnd();
const candidate = git('rev-parse', 'HEAD');
const baseline = ['baseline', 'capacity-off'].includes(mode);
assert.ok(
  destination &&
    [
      'baseline',
      'capacity-off',
      'peer',
      'renamed-peer',
      'cash',
      'sponsor',
      'vehicle-env',
      'vehicle-missing',
      'vehicle-query',
      'vehicle-alias',
      'vehicle-four',
      'vehicle-shared',
      'fallback',
      'no-fixture',
      'serialized',
    ].includes(mode)
);
const out = confinedPath(tmpdir(), resolve(destination));
assert.ok(!existsSync(out) && !out.startsWith(root + sep), 'use a new external directory');
git('worktree', 'add', '--detach', out, baseline ? base : candidate);
console.log('pool-proof: variant', mode, 'baseline', base, 'candidate', candidate, 'checkout', out);
const read = path => readFileSync(confinedPath(out, path), 'utf8');
const write = (path, data) => writeFileSync(confinedPath(out, path), data);
function replace(path, pattern, next) {
  const text = read(path);
  const changed = text.replace(pattern, next);
  assert.notEqual(text, changed, 'mutation not applied ' + path);
  write(path, changed);
}
const database = 'packages/database/test/';
const scripts = 'scripts/ci/pool-proof/';
const web = 'apps/web/src/';
const envFile = database + 'vehicle-transition-evidence-command.fixture.ts';
const child = database + 'vehicle-transition-evidence-command.test-support.ts';
const race = database + 'vehicle-transition-evidence-race.rls.test.ts';
if (baseline) {
  for (const path of [
    scripts,
    'scripts/ci/db-lanes/execution.mjs',
    'scripts/ci/pool-proof.test.mjs',
    'scripts/ci/pool-proof-provenance.test.mjs',
  ])
    cpSync(join(root, path), confinedPath(out, path), { recursive: true });
  for (const pkg of ['database', 'domain-users', 'domain-claims', 'domain-membership-billing']) {
    const path = 'packages/' + pkg + '/package.json';
    const json = JSON.parse(read(path));
    json.scripts['test:rls'] = json.scripts['test:rls'].replace(
      /(?:vitest run|tsx --test)/gu,
      'node ../../' + scripts + 'run.mjs $&'
    );
    write(path, JSON.stringify(json, null, 2) + '\n');
  }
  replace(
    'package.json',
    'REQUIRE_RLS_INTEGRATION=1 REQUIRE_RLS_COVERAGE=1',
    'REQUIRE_RLS_INTEGRATION=1 REQUIRE_RLS_POOL_OF_ONE=1 REQUIRE_RLS_COVERAGE=1'
  );
  const runner = 'scripts/run-staff-detail-rls.mjs';
  const current = readFileSync(join(root, runner), 'utf8');
  write(
    runner,
    current.replace(/^.*cash-needs-info(?:-rollback)?\.rls\.integration\.test\.ts.*\n/gmu, '')
  );
  replace(scripts + 'supervisor.mjs', /,\s*DB_MAX_CONNECTIONS: '1'(?=\s*[,}])/u, '');
  write(scripts + 'overlaps.mjs', 'export const overlaps = {};\n');
  if (mode === 'capacity-off') {
    // Remove both publication-time capacity checks. Keep the independent
    // supervisor's receipt check and both identity probes intact.
    replace(scripts + 'observer.mjs', 'max !== expected', 'false');
    replace(scripts + 'observer.mjs', 'contention(admin, declared?.admin ?? cap())', 'null');
    replace(scripts + 'observer.mjs', 'contention(rls, cap())', 'null');
  }
}
if (mode === 'peer' || mode === 'renamed-peer') {
  const path = database + 'exchange-rates.fixture.ts';
  const old = git('show', base + ':' + path);
  const restore = old.slice(
    old.indexOf('export function withPaymentPortTestTransaction'),
    old.indexOf('export function withExchangeRateFixture')
  );
  const imports = old
    .split('\n')
    .filter(
      line => line.startsWith('import { drizzle }') || line.startsWith('import * as schema ')
    );
  assert.equal(imports.length, 2);
  write(
    path,
    imports.join('\n') +
      '\n' +
      read(path) +
      '\n' +
      restore.replace('withPaymentPortTestTransaction', 'restoredTransaction')
  );
  const target =
    'packages/domain-membership-billing/src/test/__tests__/individual-sales/individual-sale-coverage.test-support.ts';
  replace(
    target,
    '  withPaymentPortTestTransaction,',
    '  withPaymentPortTestTransaction,\n  restoredTransaction,'
  );
  replace(
    target,
    /return withPaymentPortTestTransaction\(\s*who.authority,/u,
    'return restoredTransaction(f.peer,f.tenantId,who.role,'
  );
  if (mode === 'renamed-peer') {
    replace(
      target,
      'const { recordSaleInTx } = await import(',
      'const { recordSaleInTx: record } = await import('
    );
    replace(target, 'tx => recordSaleInTx(tx, who.authority,', 'tx => record(tx, who.authority,');
  }
}
if (mode === 'cash') {
  const file = web + 'features/admin/verification/server/mutations/verify-attempt.ts';
  write(
    file,
    "import {getNotificationRecipientRole} from '@/lib/notifications/recipient-role';\n" +
      read(file)
  );
  replace(
    file,
    'decideCash(authority, input, paymentCopy)',
    'decideCash(authority, input, paymentCopy, getNotificationRecipientRole)'
  );
  const command = 'packages/domain-leads/src/cash-decision.ts';
  replace(
    command,
    /export async function decideCash\(\s*authority: TenantAuthority,\s*input: Decision,\s*copy: PaymentCopy\s*\)/u,
    'export async function decideCash(authority: TenantAuthority, input: Decision, copy: PaymentCopy, recipientRole: (a: TenantAuthority,id: string) => Promise<unknown>)'
  );
  replace(
    command,
    'const noticeId = intentId',
    "console.error('F1_ACQUIRE_cash');await recipientRole(authority,lead.agentId); const noticeId = intentId"
  );
}
if (mode === 'sponsor') {
  const dir = web + 'app/[locale]/(app)/member/membership/';
  const old = git('show', 'c06d90aef^:' + dir + '_entity-disclosure.ts');
  const current = read(dir + '_entity-disclosure.ts');
  const fn = 'export async function attachMembershipEntityDisclosure(';
  const end = 'export async function attachMembershipEntityDisclosures(';
  const restore = old
    .slice(old.indexOf(fn), old.indexOf(end))
    .replace(
      '  return toSubscriptionRecord(',
      "  if(sponsor)console.error('F1_ACQUIRE_sponsor');\n  return toSubscriptionRecord("
    );
  assert.ok(
    restore.includes('F1_ACQUIRE_sponsor') && restore.includes('getSponsorEntityDisclosureCore')
  );
  write(
    dir + '_entity-disclosure.ts',
    "import type { TenantAuthority } from '@interdomestik/database/tenant-authority';\n" +
      current
        .slice(0, current.indexOf(fn))
        .replace('readSponsorEntityDisclosure', 'getSponsorEntityDisclosureCore') +
      restore +
      current.slice(current.indexOf(end))
  );
  replace(
    dir + '_core.ts',
    '{ tx, tenantId, coverage: effective }',
    '{ authority, coverage: effective }'
  );
}
if (mode === 'vehicle-env' || mode === 'vehicle-missing') {
  for (const path of [envFile, race]) {
    if (mode === 'vehicle-env')
      replace(
        path,
        'env: proof.env,',
        'env: Object.fromEntries(Object.entries(proof.env).filter(([key])=>key!=="REQUIRE_RLS_POOL_OF_ONE")),'
      );
    else {
      replace(path, '...proof.args, ', '');
      replace(path, 'env: proof.env,', 'env: vehicleChildEnv(runtimeUrl,cases,phase),');
    }
  }
}
if (mode === 'vehicle-query') {
  for (const key of ['DATABASE_URL', 'DATABASE_URL_RLS'])
    replace(envFile, key + ': runtimeUrl,', key + ': runtimeUrl+"?application_name=forbidden",');
}
if (mode === 'vehicle-alias')
  replace(child, /const rls = openDisposableClient\([^;]+\);/u, 'const rls = admin;');
if (mode === 'vehicle-four' || mode === 'vehicle-shared') {
  write(
    child,
    git('show', base + ':' + child).replace(
      /void main\(\)\.catch[\s\S]+$/u,
      "void main().catch(error=>{ console.error(/^pool-proof:/.test(error.message)?error.message:'child refused');process.exitCode=1; });"
    )
  );
  if (mode === 'vehicle-four')
    replace(
      scripts + 'supervisor.mjs',
      /DB_MAX_CONNECTIONS: '1',\s*POOL_PROOF_RUN:/u,
      "DB_MAX_CONNECTIONS: '4', POOL_PROOF_RUN:"
    );
}
if (mode === 'fallback' || mode === 'no-fixture') {
  replace(
    '.github/workflows/ci.yml',
    '- name: RLS Integration Test',
    '- name: RLS Integration Test\n        if: false'
  );
  if (mode === 'no-fixture')
    replace(
      'scripts/ci/db-lanes/run.mjs',
      "S8_STAFF_DETAIL_DB_PROOF: '1',",
      "S8_STAFF_DETAIL_DB_PROOF: '0',"
    );
}
if (mode === 'serialized')
  replace(
    web + 'actions/leads/pilot-lead-sales.cash-concurrency.contract-test-support.ts',
    'await start(second, 2);',
    'release();await actions[0];await start(second, 2);'
  );
const pnpm = packageCommandRuntime('pnpm');
execFileSync(pnpm.executable, ['install', '--offline', '--frozen-lockfile', '--ignore-scripts'], {
  cwd: out,
  env: pnpm.env,
  stdio: 'inherit',
});
