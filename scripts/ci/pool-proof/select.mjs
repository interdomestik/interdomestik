// Run one literal selector at a time so an earlier failure cannot mask a later defect.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { provisionE2eRuntimeRole } from '../../e2e-runtime-role.mjs';
import { execute } from './run.mjs';
import { root } from './observer.mjs';
import { staffFiles } from './contracts.mjs';

const groups = {
  pilot: ['pilot-lead-sales.cash.contract', 'pilot-lead-sales.cash-overlap.contract']
    .map(name => 'apps/web/src/actions/leads/' + name + '.test.ts')
    .filter(path => existsSync(join(root, path))),
  staff: staffFiles(),
  vehicle: ['command', 'race'].map(
    kind => 'packages/database/test/vehicle-transition-evidence-' + kind + '.rls.test.ts'
  ),
  billing: ['packages/domain-membership-billing/src/port/individual-sales.rls.test.ts'],
  scratch: ['apps/web/src/actions/membership-billing/record-rate-verification.rls.test.ts'],
};
const batches = [];
for (const name of ['database', 'domain-claims', 'domain-membership-billing', 'domain-users']) {
  const pkg = 'packages/' + name;
  const script = JSON.parse(readFileSync(join(root, pkg, 'package.json'), 'utf8')).scripts[
    'test:rls'
  ];
  batches.push(
    ...script
      .split(' ')
      .filter(item => item.endsWith('.test.ts'))
      .map(item => pkg + '/' + item)
  );
}
const request = process.argv[2];
const selected =
  request === 'all' ? [...batches, ...groups.staff, ...groups.pilot] : groups[request];
if (!selected?.length || !process.env.DATABASE_URL)
  throw new Error('expected fixture and nonempty selection');
const adminUrl = process.env.DATABASE_URL;
const runtime = await provisionE2eRuntimeRole({ adminUrl });
const failed = [];
async function runSelector(file) {
  const project = file.split('/').slice(0, 2).join('/');
  const env = {
    ...process.env,
    REQUIRE_RLS_INTEGRATION: '1',
    REQUIRE_RLS_POOL_OF_ONE: '1',
    REQUIRE_DOMAIN_EVENT_RELAY_SQL_PROOF: '1',
    REQUIRE_RLS_COVERAGE: '1',
    DATABASE_URL_RLS: runtime,
  };
  if (project.endsWith('/domain-claims')) env.MESSAGE_RLS_INTEGRATION = '1';
  if (project.endsWith('/domain-membership-billing')) env.BILLING_RLS_INTEGRATION = '1';
  if (groups.pilot.includes(file))
    Object.assign(env, {
      REQUIRE_PILOT_SALES_CONTRACT: '1',
      PILOT_SALES_CONTRACT_DATABASE_URL: adminUrl,
      PILOT_SALES_CONTRACT_DATABASE_URL_RLS: runtime,
    });
  const staff = groups.staff.includes(file);
  if (staff)
    Object.assign(env, {
      E2E_DATABASE_URL: adminUrl,
      S8_STAFF_DETAIL_DB_PROOF: '1',
      S8_STAFF_DETAIL_RUN_TOKEN: randomBytes(8).toString('hex'),
    });
  const args = file.includes('/test/')
    ? ['tsx', '--test']
    : [
        'vitest',
        'run',
        '--no-file-parallelism',
        ...(staff ? ['--environment=node', '--maxWorkers=1', '--testTimeout=30000'] : []),
      ];
  console.log('pool-proof: starting', file);
  try {
    await execute([...args, file.slice(project.length + 1)], join(root, project), env);
  } catch (error) {
    failed.push(file);
    console.error('pool-proof: refused', file);
    for (const line of String(error.message).split('\n'))
      if (
        /^(?:pool-proof:|packages\/|apps\/|incomplete test|missing result|failed cases|skipped cases|no passing)/u.test(
          line
        )
      )
        console.error(line);
  }
}
await selected.reduce((done, file) => done.then(() => runSelector(file)), Promise.resolve());
console.log('pool-proof: total', selected.length, 'refused', failed.length);
if (failed.length) process.exitCode = 1;
