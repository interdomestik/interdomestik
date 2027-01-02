import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import test from 'node:test';
import { assertRefused, KERNEL, run } from './tenant-guard-test-support.mjs';
import {
  assertWp11AdmissionShape,
  judgeWp11,
  runAdmitted,
  wp11BundleDrifts,
} from './tenant-guard.wp11.test-support.mjs';
import {
  MEMBER_FENCE_ADMISSIONS,
  memberFenceContracts,
} from './tenant-guard/member-fence-admission.mjs';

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

const db = 'packages/database/src';
const communications = 'packages/domain-communications/src';
const registrar = `${db}/tenant-authority-registrar.ts`;
const authority = `${db}/auth-delivery-authority.ts`;
const delivery = `${communications}/auth-delivery.ts`;
const auth = 'apps/web/src/lib/auth';
const binding = `${auth}/mail-delivery-binding.ts`;
const verification = 'apps/web/src/features/admin/verification/server/mutations';
const invite = 'apps/web/src/lib/member-activation-invite.ts';
const sponsorMail = 'apps/web/src/app/api/cron/sponsors/_mail.ts';
const unrelated = 'apps/web/src/unrelated-caller.ts';
const mintExport = "export { mintAuthDeliveryAuthority } from './auth-delivery-authority';\n";

const capabilities = [
  [authority, 'mintAuthDeliveryAuthority', delivery, registrar],
  [authority, 'requireAuthDeliveryBinding', registrar],
  [registrar, 'runAuthDeliveryTransaction', delivery],
  [delivery, 'deliverAuthMail', `${auth}/mail-delivery.ts`],
  [`${communications}/notification-deliveries/outcomes.ts`, 'updateDeliveryOutcome', delivery],
  [delivery, 'finishUnsentActivation', `${auth}/mail-delivery.ts`],
  [binding, 'withSignInMailBinding', 'apps/web/src/app/api/auth/[...all]/neutral-otp-route.ts'],
  [binding, 'withActivationMailBinding', 'apps/web/src/lib/member-activation-invite.ts'],
  [binding, 'withSponsorActivationScope', 'apps/web/src/lib/member-activation-invite.ts'],
  [invite, 'sendSponsorActivationInvite', sponsorMail],
  [binding, 'registerActivationMailBinding', `${verification}/activation-invite-outcome.ts`],
];

function specifier(from, to) {
  const path = posix.relative(posix.dirname(from), to).replace(/\.ts$/u, '');
  return path.startsWith('.') ? path : `./${path}`;
}

for (const [origin, name, admitted, via = origin] of capabilities) {
  const definitions = {
    [origin]: `${KERNEL[origin] ?? ''}export function ${name}() { return 1; }\n`,
    ...(via === registrar && via !== origin ? { [via]: KERNEL[via] + mintExport } : {}),
  };
  const routeTo = file =>
    via === registrar ? '@interdomestik/database/tenant-authority-registrar' : specifier(file, via);
  const call = file =>
    `${KERNEL[file] ?? ''}import { ${name} } from '${routeTo(file)}';\n` +
    `export function consume() { return ${name}(); }\n`;

  test(`R-a admits only the bound direct caller of ${name}`, () => {
    assert.deepEqual(run({ ...definitions, [admitted]: call(admitted) }).violations, []);
    const { violations } = run({ ...definitions, [unrelated]: call(unrelated) });
    assert.ok(
      violations.some(
        v =>
          v.rule === 'R-a' &&
          v.file === unrelated &&
          v.detail === `${origin}#${name} is not available to this file`
      ),
      JSON.stringify(violations)
    );
  });

  test(`R-a refuses a re-export of ${name} from its admitted caller`, () => {
    const { violations } = run({
      ...definitions,
      [admitted]: `${KERNEL[admitted] ?? ''}export { ${name} } from '${routeTo(admitted)}';\n`,
    });
    assert.ok(
      violations.some(
        v =>
          v.rule === 'R-a' && v.file === admitted && v.detail === `re-export of ${origin}#${name}`
      ),
      JSON.stringify(violations)
    );
  });
}

const refusedHandoff = name =>
  new RegExp(`hands its transaction to changed code \\(${name}\\)`, 'u');

test('WP-11 binds the reviewed successors and keeps the predecessor behavior', () => {
  assertWp11AdmissionShape();
  const prior = judgeWp11({ predecessor: true, priorGuard: true });
  assert.deepEqual(prior.violations, []);
  assert.equal(prior.telemetry.c1Admissions, 2);
  assert.deepEqual(judgeWp11({ predecessor: true }), prior);
  const reviewed = judgeWp11();
  assert.deepEqual(reviewed.violations, []);
  assert.equal(reviewed.telemetry.c1Admissions, 2);
  const oldGuard = judgeWp11({ priorGuard: true });
  for (const unit of ['buildAuthProviders', 'protectNeutralOtpSession']) {
    assertRefused(oldGuard, 'C1', refusedHandoff(unit));
  }
});

for (const [label, changes, unit] of wp11BundleDrifts) {
  test(`WP-11 refuses ${label}`, () => {
    const result = judgeWp11({ changes });
    assert.equal(result.telemetry.c1Admissions, 1);
    assertRefused(result, 'C1', refusedHandoff(unit));
  });
}

test('the sponsor invite is called by the sponsor mail file only, as a direct call', () => {
  const name = 'sendSponsorActivationInvite';
  const source = {
    [invite]: `export function ${name}() {}\n`,
  };
  const from = file => `import { ${name} } from '${specifier(file, invite)}';\n`;
  const sibling = 'apps/web/src/app/api/cron/sponsors/_core.ts';
  for (const caller of [unrelated, sibling]) {
    const result = run({ ...source, [caller]: `${from(caller)}${name}();` });
    assertRefused(result, 'R-a', /sendSponsorActivationInvite is not available/u);
  }
  const stored = run({
    ...source,
    [sponsorMail]: `${from(sponsorMail)}export const send = ${name};`,
  });
  assertRefused(stored, 'R-a', /sendSponsorActivationInvite/u);
});

test('the sponsor mail file gains no other bound function', () => {
  for (const name of ['withSponsorActivationScope', 'withActivationMailBinding']) {
    const result = run({
      [binding]: `export function ${name}() {}\n`,
      [sponsorMail]: `import { ${name} } from '${specifier(sponsorMail, binding)}';\n${name}();`,
    });
    assertRefused(result, 'R-a', new RegExp(`${name} is not available to this file`, 'u'));
  }
});

test('only the reviewed sponsor binding activates the successor bundle', () => {
  const admission = MEMBER_FENCE_ADMISSIONS.find(
    ({ id }) => id === 'wp11-sponsor-callback-preparation-2026-12'
  );
  const sources = Object.fromEntries(
    admission.files.map(({ file }) => [file, readFileSync(file, 'utf8')])
  );
  assert.equal(runAdmitted(sources, [admission]).telemetry.c1Admissions, 1);
  const drifted = { ...sources, [binding]: sources[binding] + '\n' };
  assert.equal(runAdmitted(drifted, [admission]).telemetry.c1Admissions, 0);
});
