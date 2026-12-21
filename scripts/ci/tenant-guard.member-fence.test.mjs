import assert from 'node:assert/strict';
import test from 'node:test';
import { assertRefused, run } from './tenant-guard-test-support.mjs';
import { memberFenceContracts } from './tenant-guard/member-fence-admission.mjs';

const reader = 'apps/web/src/lib/auth/member-sign-in-fence-reader.ts';
const plugin = 'apps/web/src/lib/auth/member-sign-in-fence.ts';
const empty = new Map();

test('the predecessor alone needs no reader contracts', () => {
  assert.deepEqual(memberFenceContracts(empty, { base: { files: empty } }), []);
  assert.deepEqual(run().violations, []);
});

test('any tracked half of the transition requires both fixed queries, including a deletion', () => {
  for (const side of ['base', 'candidate']) {
    for (const path of [reader, plugin]) {
      const files = new Map([[path, {}]]);
      const contracts = memberFenceContracts(empty, { [side]: { files } });
      assert.deepEqual(
        contracts.map(({ file, unit, kinds }) => [file, unit, kinds]),
        [
          [reader, 'memberSignInClosed', { execute: 1 }],
          [reader, 'mailboxSignInClosed', { execute: 1 }],
        ]
      );
      const result = run({}, { contracts });
      assert.equal(result.violations.filter(v => v.rule === 'contract').length, 2);
      assertRefused(result, 'contract', /execute: contract admits 1, source has 0/u);
    }
  }
});

test('an empty, partial or unrelated reader cannot consume the two contracts', () => {
  const drift = [
    "import { dbAdmin } from '@interdomestik/database/db';",
    'export async function memberSignInClosed() { return dbAdmin.execute("select 1"); }',
  ].join('\n');
  for (const changes of [{ [reader]: '' }, { [plugin]: 'export {}' }, { [reader]: drift }]) {
    const result = run(changes);
    assert.equal(result.violations.filter(v => v.rule === 'contract').length, 2);
    if (changes[reader] === drift)
      assertRefused(result, 'C3', /execute needs a source-bound contract/u);
  }
});

// The guard source ships ahead of the reader. Exercise the reviewed bytes even on main.
const reviewedReader = [
  "import { dbAdmin } from '@interdomestik/database/db';",
  "import { sql } from 'drizzle-orm';",
  '',
  '// The only privileged reads of the member sign-in fence. Each runs one fixed statement.',
  '// A missing or failed lookup is never permission. Keep the failure private and',
  '// make the provider perform its normal missing-identity work on an outage too.',
  'function unavailable() {',
  "  console.error('[auth] member fence unavailable');",
  '  return true;',
  '}',
  '',
  'export async function memberSignInClosed(subject: unknown) {',
  "  if (typeof subject !== 'string' || !subject) return true;",
  '  const id: string = subject;',
  '  try {',
  '    // db-access-guard: system-exempt -- reason: pre-session Better Auth identity check by ID',
  '    const [row] = await dbAdmin.execute<{ closed: boolean }>(',
  '      sql`select public.member_sign_in_closed(${id}) as closed`',
  '    );',
  '    return row?.closed !== false;',
  '  } catch {',
  '    return unavailable();',
  '  }',
  '}',
  '',
  'export async function mailboxSignInClosed(email: string) {',
  '  try {',
  '    // db-access-guard: system-exempt -- reason: pre-session Better Auth identity check by mailbox',
  '    const [row] = await dbAdmin.execute<{ closed: boolean }>(sql`',
  '      select exists(select from public."user" where email = ${email.trim().toLowerCase()}',
  '        and public.member_sign_in_closed(id)) as closed',
  '    `);',
  '    return row?.closed !== false;',
  '  } catch {',
  '    return unavailable();',
  '  }',
  '}',
  '',
].join('\n');

test('only the two reviewed fence calls pass the full evaluator', () => {
  const result = run({ [reader]: reviewedReader });
  assert.deepEqual(result.violations, []);
  assert.equal(result.telemetry.contractsUsed, 2);
});

test('R-a rejects a third query and any use of the privileged client in another unit', () => {
  for (const use of [
    'dbAdmin.select({ id: user.id }).from(user).limit(1)',
    'dbAdmin.execute("select 1")',
    'dbAdmin',
  ]) {
    const extended = reviewedReader + 'export function extra() { return ' + use + '; }\n';
    const result = run({ [reader]: extended });
    const blocked = result.violations.some(
      v =>
        v.rule === 'R-a' && v.file === reader && v.unit === 'extra' && v.detail.includes('#dbAdmin')
    );
    assert.equal(blocked, true, JSON.stringify(result.violations));
  }
});

test('R-a also rejects a changed operation inside a named reader', () => {
  const drift = reviewedReader.replace('dbAdmin.execute', 'dbAdmin.select');
  const result = run({ [reader]: drift });
  assert.ok(result.violations.some(v => v.rule === 'R-a' && v.unit === 'memberSignInClosed'));
  assertRefused(result, 'contract', /execute: contract admits 1, source has 0/u);
});
