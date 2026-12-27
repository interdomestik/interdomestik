// WP-13c slice 1 on a real database: which rows are the person's, and what the DPO must confirm.
// The numbers are the cases of the design's tests.md. The journal installs the reading rights.
import assert from 'node:assert/strict';
import test from 'node:test';

import { runSequentially } from './in-order';
import {
  add,
  changed,
  countOf,
  openAndReview,
  other,
  productRows,
  scopeRows,
  withPrivacyBench,
  type Bench,
} from './privacy-request.fixture';
import { attachment, pack } from './privacy-request-rows.fixture';
import { register } from './privacy-register.fixture';
import { agent, branch } from './privacy-rights-persons.fixture';
import { ownEntryElsewhere, sharedPrefix } from './privacy-rights-shared.fixture';
import { neighbour, subject, tenant } from './privacy-rights.fixture';

const now = new Date().toISOString();

async function namedContactsAreNotTaken(bench: Bench) {
  // One address for each tenant is unique as it is typed; another spelling is a second contact.
  const contact = (id: string, account: string | null, email: string) =>
    [
      'member_leads',
      {
        id,
        tenant_id: tenant,
        branch_id: branch,
        agent_id: agent,
        first_name: 'Someone',
        last_name: 'Else',
        email,
        phone: '+38970555999',
        status: 'new',
        converted_user_id: account,
        consent_notice_version: 'v1',
        consent_captured_at: now,
        capture_channel: 'public_form',
        updated_at: now,
      },
    ] as [string, Record<string, unknown>];
  await add(
    bench.admin,
    contact('contact-of-neighbour', neighbour.user, subject.email.toUpperCase()),
    contact('contact-open', null, subject.email.replace('s', 'S')),
    [
      'lead_payment_attempts',
      {
        id: 'attempt-other-tenant',
        tenant_id: other.tenant,
        lead_id: `${subject.user}-lead`,
        method: 'cash',
        status: 'succeeded',
        amount: 1,
        updated_at: now,
      },
    ]
  );
  const { number, lines } = await openAndReview(bench);
  assert.deepEqual(await scopeRows(bench.admin, number, 'member_leads'), [
    'contact-open confirm named',
    `${subject.user}-lead erase`,
  ]);
  // The shared fixture adds the neighbour's converted lead with the subject's email.
  assert.equal(countOf(lines, 'other_account', 'member_leads'), 2);
  assert.deepEqual(await scopeRows(bench.admin, number, 'lead_payment_attempts'), [
    `${subject.user}-cash erase`,
  ]);
  // The contact of the sales pipeline has no account key: three answers, and no value of the row.
  const [crm] = lines.filter(({ item, name }) => item === 'unproven' && name === 'crm_leads');
  const answers = ['created', 'key', 'nameIsAccount', 'olderThanAccount', 'phoneKnown'];
  assert.deepEqual(new Set(Object.keys(crm.facts ?? {})), new Set(answers));
  assert.equal(crm.facts?.nameIsAccount, true);
  assert.equal(crm.facts?.phoneKnown, true);
  const [open] = lines.filter(({ item, name }) => item === 'unproven' && name === 'member_leads');
  assert.equal(open.facts?.nameIsAccount, false);
  assert.equal(open.facts?.phoneKnown, false);
}

async function familyBelongsToItsAccount(bench: Bench) {
  await add(bench.admin, [
    'membership_family_members',
    {
      id: 'family-with-account',
      tenant_id: tenant,
      subscription_id: `${subject.user}-sub`,
      user_id: neighbour.user,
      name: neighbour.name,
    },
  ]);
  const holder = await openAndReview(bench);
  assert.deepEqual(await scopeRows(bench.admin, holder.number, 'membership_family_members'), [
    'family-with-account keep named',
    `${ownEntryElsewhere} delete`,
    `${sharedPrefix}family keep named`,
    `${subject.user}-family confirm named`,
  ]);
  // The shared fixture adds another row on this subscription linked to the neighbour.
  assert.equal(countOf(holder.lines, 'other_account', 'membership_family_members'), 2);
  const relative = await openAndReview(bench, { user: neighbour.user, email: neighbour.email });
  const entries = await scopeRows(bench.admin, relative.number, 'membership_family_members');
  assert.ok(entries.includes('family-with-account delete'), String(entries));
}

async function sameIdIsNotSamePerson(bench: Bench) {
  const event = (id: string, type: string) =>
    [
      'domain_event_keys',
      { id, tenant_id: tenant, subject_type: type, subject_id: subject.user },
    ] as [string, Record<string, unknown>];
  await add(bench.admin, event('key-user', 'user'), event('key-claim', 'claim'));
  const { number } = await openAndReview(bench);
  assert.deepEqual(await scopeRows(bench.admin, number, 'domain_event_keys'), ['key-user record']);
  assert.deepEqual(await scopeRows(bench.admin, number, 'event_pii_keys'), [
    `${subject.user}-key destroy`,
  ]);
}

async function verificationMatchesCompleteIdentifiers(bench: Bench) {
  const { admin } = bench;
  const a = 'a@example.invalid';
  const b = 'b@example.invalid';
  await add(
    admin,
    ...[
      ['A', a],
      ['A:B', b],
    ].map(([id, email]): [string, Record<string, unknown>] => [
      'user',
      {
        id,
        tenant_id: tenant,
        name: 'Synthetic',
        email,
        emailVerified: true,
        role: 'member',
        createdAt: now,
        updatedAt: now,
      },
    ])
  );
  const token = 'Ab0123456789012345678901';
  const mailbox = `ida-reset-mailbox:${token}`;
  const rows = [
    ['a-current', 'ida-ui03b:A:current', '{}'],
    ['a-replacement', 'ida-ui03b:A:replacement', '{}'],
    ['b-current', 'ida-ui03b:A:B:current', '{}'],
    ['unknown-stage', 'ida-ui03b:A:unknown', 'A'],
    ['a-change', 'change-email-otp-A:new-a@example.invalid', 'synthetic'],
    ['b-change', 'change-email-otp-A:B:new-b@example.invalid', 'synthetic'],
    ['bad-change', 'change-email-otp-A:invalid', 'synthetic'],
    ['a-reset', `reset-password:${token}`, 'A'],
    ['bad-token', 'reset-password:another:token', 'A'],
    ['unrelated-value', 'unrelated', 'A'],
    ['a-mailbox', mailbox, JSON.stringify({ userId: 'A', email: a }, null, 2)],
    ['b-mailbox', mailbox, JSON.stringify({ userId: 'A:B', email: b })],
    ['bad-mailbox', mailbox, '{"userId":"A","email":"broken'],
    ['nested-mailbox', mailbox, '{"outer":{"userId":"A"},"email":"a@example.invalid"}'],
    ['duplicate-mailbox', mailbox, '{"userId":"A:B","userId":"A","email":"a@example.invalid"}'],
    ['wrong-kind-mailbox', 'unrelated', JSON.stringify({ userId: 'A', email: a })],
    ['a-sign-in', `sign-in-otp-${a}`, 'synthetic'],
    ['a-email-verification', `email-verification-otp-${a}`, 'synthetic'],
    ['a-forget-password', `forget-password-otp-${a}`, 'synthetic'],
    ['a-change-by-address', `change-email-otp-${a}`, 'synthetic'],
    ['extended-address', `sign-in-otp-${a}.other`, 'synthetic'],
  ];
  await add(
    admin,
    ...rows.map(([id, identifier, value]): [string, Record<string, unknown>] => [
      'verification',
      { id, identifier, value, expiresAt: now, createdAt: now, updatedAt: now },
    ])
  );
  const first = await openAndReview(bench, { user: 'A', email: a });
  assert.deepEqual(await scopeRows(admin, first.number, 'verification'), [
    'a-change delete',
    'a-change-by-address confirm named',
    'a-current delete',
    'a-email-verification confirm named',
    'a-forget-password confirm named',
    'a-mailbox delete',
    'a-replacement delete',
    'a-reset delete',
    'a-sign-in confirm named',
  ]);
  const second = await openAndReview(bench, { user: 'A:B', email: b });
  assert.deepEqual(await scopeRows(admin, second.number, 'verification'), [
    'b-change delete',
    'b-current delete',
    'b-mailbox delete',
  ]);
}

async function approvedCaseDecides(bench: Bench) {
  await add(
    bench.admin,
    pack('pack-own', subject.user),
    attachment(
      'pack-own-file',
      'share_pack',
      'pack-own',
      `pii/tenants/${tenant}/share-packs/o.pdf`
    ),
    pack('pack-case', subject.user, { entity_type: 'claim', entity_id: subject.case }),
    attachment(
      'pack-case-file',
      'share_pack',
      'pack-case',
      `pii/tenants/${tenant}/share-packs/c.pdf`
    )
  );
  const kept = await openAndReview(bench);
  assert.deepEqual(await scopeRows(bench.admin, kept.number, 'claim'), [`${subject.case} keep`]);
  assert.equal(countOf(kept.lines, 'erase', 'claim_messages'), 0);
  assert.equal(countOf(kept.lines, 'end', 'share_packs'), 0);
  const approved = await openAndReview(bench, { kind: 'erase', cases: [subject.case] });
  assert.deepEqual(await scopeRows(bench.admin, approved.number, 'claim'), [
    `${subject.case} erase`,
  ]);
  assert.equal(countOf(approved.lines, 'erase', 'claim_messages'), 1);
  assert.equal(countOf(approved.lines, 'delete', 'claim_tracking_tokens'), 1);
  // Both packs linked to the approved case end. The pack without a case stays.
  assert.deepEqual(await scopeRows(bench.admin, approved.number, 'share_packs'), [
    'pack-case end',
    'pack-own keep',
    `${subject.case}-pack end`,
  ]);
  const documents = await scopeRows(bench.admin, approved.number, 'documents');
  assert.ok(documents.includes('pack-case-file erase') && documents.includes('pack-own-file keep'));
}

async function eachSeededRowHasTheActionOfTheRegister(bench: Bench) {
  const { lines } = await openAndReview(bench, { kind: 'erase', cases: [subject.case] });
  const wanted: Record<string, string[]> = {
    delete: ['delete', 'delete_confirmed', 'unproven'],
    anonymise: ['erase', 'end', 'record', 'destroy', 'unproven'],
    'by trigger': ['by_trigger'],
    keep: ['keep'],
  };
  const seeded = await bench.admin<{ name: string }[]>`select distinct table_name as name
    from privacy_scope_rows where table_name <> 'user' order by 1`;
  assert.ok(seeded.length > 35, `only ${seeded.length} tables were seeded`);
  for (const { name } of seeded) {
    const entry = register[name];
    if (entry?.holds !== 'member') continue;
    const items = lines.filter(line => line.name === name).map(({ item }) => item);
    assert.ok(
      items.some(item => wanted[entry.erasure].includes(item)),
      `${name}: ${entry.erasure}, but the review says ${items}`
    );
  }
}

test('the scope holds the rows of one person and names the rest', async t => {
  await withPrivacyBench(t, 'privacy_scope', async bench => {
    const steps: [string, (bench: Bench) => Promise<void>][] = [
      ['1, 13, 43: a contact by address only is listed, not taken', namedContactsAreNotTaken],
      ['3, 50: a family entry belongs to the account it names', familyBelongsToItsAccount],
      ['4: a claim with the id of the account is not the account', sameIdIsNotSamePerson],
      ['67: an approved case decides what the scope does with its rows', approvedCaseDecides],
      [
        'verification compares complete identifiers and structured value formats',
        verificationMatchesCompleteIdentifiers,
      ],
      ['each seeded row has the action of the register', eachSeededRowHasTheActionOfTheRegister],
    ];
    await runSequentially(steps, async ([name, step]) => {
      await t.test(name, () => step(bench));
    });

    await t.test('8: a contact that moves to another account leaves the scope', async () => {
      const move = (account: string) =>
        `update member_leads set converted_user_id = '${account}' where id = '${subject.user}-lead'`;
      await changed(bench.admin, move(neighbour.user), move(subject.user), async () => {
        const { number } = await openAndReview(bench);
        const leads = await scopeRows(bench.admin, number, 'member_leads');
        assert.ok(!leads.some(row => row.startsWith(`${subject.user}-lead`)), String(leads));
      });
    });

    await t.test('40: opening and reviewing change no product row', async () => {
      const before = await productRows(bench.admin);
      await openAndReview(bench, { kind: 'erase', cases: [subject.case] });
      assert.deepEqual(await productRows(bench.admin), before);
    });
  });
});
