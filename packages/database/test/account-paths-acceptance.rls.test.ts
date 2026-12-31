// Part 6.2, line 8: whichever path created the account, the person has no member access until both
// legal documents are accepted, and the acceptance is stored with its version and time.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createCompanyRosterAccount,
  createSoldAccounts,
  seedSellingTenant,
} from './account-paths-acceptance.fixture';
import { runSequentially } from './in-order';
import { ids } from './k1-role-writer.fixture';
import {
  importApplicationExport,
  withLegalAcceptanceApplication,
} from './legal-acceptance-application.test-support';
import {
  approveLegalAcceptanceFixture,
  fixtureWithText,
} from './legal-acceptance-command.test-support';
import type { ScratchClient } from './pg/scratch-database';
import { createPilotAccounts, type CreatedAccount } from './pilot-accounts.fixture';

const expectedPaths = [
  'agent list',
  'agent sale',
  'company roster',
  'imported member',
  'office registration',
];

async function proveAcceptance(admin: ScratchClient, account: CreatedAccount) {
  const { acceptLegalDocuments, currentLegalDocuments, readOwnAcceptanceState } =
    await importApplicationExport('@interdomestik/domain-privacy/acceptance');
  const { mintTenantAuthority } = await import('../src/tenant-authority-registrar');
  const { path, tenant, email } = account;

  const people = await admin<{ id: string; role: string }[]>`
    select id, role from "user" where tenant_id = ${tenant} and email = ${email}`;
  assert.equal(people.length, 1, `${path}: one account`);
  const [{ id, role }] = people;
  assert.equal(role, 'member', `${path}: the role that the acceptance gate covers`);
  const stored = () => admin<{ kind: string; version: string; at: Date }[]>`
    select document_kind as kind, document_version as version, accepted_at as at
    from legal_acceptances where tenant_id = ${tenant} and subject_user_id = ${id}
    order by document_kind`;
  assert.deepEqual([...(await stored())], [], `${path}: creating an account accepts nothing`);

  const authority = mintTenantAuthority({
    tenantId: tenant,
    purpose: 'session',
    principal: { userId: id, role, branchId: null, agentId: null },
  });
  const text = fixtureWithText(currentLegalDocuments, 'de', true);
  assert.deepEqual(await readOwnAcceptanceState(authority, true), {
    accepted: false,
    missing: currentLegalDocuments,
  });
  assert.deepEqual(
    await acceptLegalDocuments(
      authority,
      { documents: currentLegalDocuments, attestations: { termsAccepted: true } },
      text
    ),
    { ok: false, code: 'invalid_attestations' },
    `${path}: one of two confirmations is refused`
  );
  assert.deepEqual([...(await stored())], []);

  const [{ now: before }] = await admin<{ now: Date }[]>`select clock_timestamp() as now`;
  assert.deepEqual(
    await acceptLegalDocuments(
      authority,
      {
        documents: currentLegalDocuments,
        attestations: { termsAccepted: true, privacyNoticeAcknowledged: true },
      },
      text
    ),
    { ok: true }
  );
  const [{ now: after }] = await admin<{ now: Date }[]>`select clock_timestamp() as now`;
  const rows = await stored();
  assert.deepEqual(
    new Map(rows.map(entry => [entry.kind, entry.version])),
    new Map(
      currentLegalDocuments.map((doc: { kind: string; version: string }) => [doc.kind, doc.version])
    ),
    `${path}: both versions are stored`
  );
  for (const { at } of rows) {
    assert.ok(at >= before && at <= after, `${path}: the time is the database time`);
  }
  assert.deepEqual(await readOwnAcceptanceState(authority, true), { accepted: true });
}

test('every way an account is created leaves it closed until both acceptances are stored', async t => {
  let pilot: CreatedAccount[] = [];
  await withLegalAcceptanceApplication(t, 'wp13_paths', {
    seedHistoricalAttempts: async (admin, url) => {
      pilot = await createPilotAccounts(admin, url);
      await seedSellingTenant(admin);
    },
    prepare: async admin => {
      await approveLegalAcceptanceFixture(admin, ids.pilot);
    },
    run: async admin => {
      const accounts = [
        ...pilot,
        await createCompanyRosterAccount(admin),
        ...(await createSoldAccounts(admin)),
      ];
      assert.equal(accounts.length, expectedPaths.length);
      assert.deepEqual(new Set(accounts.map(({ path }) => path)), new Set(expectedPaths));
      await runSequentially(accounts, account =>
        t.test(`${account.path}: refused, then stored with version and time`, () =>
          proveAcceptance(admin, account)
        )
      );
    },
  });
});
