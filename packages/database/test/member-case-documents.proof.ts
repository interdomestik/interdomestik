import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import { mintTestTenantAuthority } from '../src/testing/tenant-authority';
import type { openEvidenceConfirmationFixture } from './claim-evidence-confirmation.fixture';
import { KS_TENANT_ID, MK_TENANT_ID } from './s8-claim-restricted-rls.fixture';

type Fixture = NonNullable<Awaited<ReturnType<typeof openEvidenceConfirmationFixture>>>;

/** One step after the other: the app has a single connection here. */
function inOrder<T>(items: readonly T[], step: (item: T) => Promise<void>): Promise<void> {
  return items.reduce((before, item) => before.then(() => step(item)), Promise.resolve());
}

/** The member's documents page reads through this one function, here under the restricted role. */
export async function proveMemberCaseDocuments(t: TestContext, f: Fixture): Promise<void> {
  const { getMemberCaseDocuments } =
    await import('../../domain-documents/src/member-case-documents');
  const readAs = (
    userId: string,
    role: string | null,
    options: { tenantId?: string; accessTenantId?: string; purpose?: 'session' | 'test' } = {}
  ) =>
    getMemberCaseDocuments(
      mintTestTenantAuthority(options.tenantId ?? KS_TENANT_ID, {
        userId,
        role,
        accessTenantId: options.accessTenantId,
        purpose: options.purpose ?? 'session',
      })
    );

  const claimId = await f.makeClaim();
  const own = f.input(claimId);
  assert.equal(await f.confirm(own), true);
  const neighbourClaimId = await f.makeClaim({ userId: f.otherUserId });
  const neighbour = f.input(neighbourClaimId, { actorId: f.otherUserId });
  assert.equal(await f.confirm(neighbour), true);

  await inOrder(['member', 'user'], role =>
    t.test(`a ${role} reads exactly the own cases`, async () => {
      const cases = await readAs(f.memberId, role);
      const [document, ...others] = cases?.find(({ id }) => id === claimId)?.documents ?? [];
      assert.equal(others.length, 0);
      assert.equal(document?.id, own.fileId);
      assert.equal(document?.name, own.originalName);
      assert.equal(document?.sentByMember, true);
      assert.ok(document?.storedAt);
      assert.equal(
        cases?.some(({ id }) => id === neighbourClaimId),
        false
      );
    })
  );

  await t.test('another member reads the other case and nothing of this one', async () => {
    const cases = await readAs(f.otherUserId, 'member');
    const documents = cases?.find(({ id }) => id === neighbourClaimId)?.documents;
    assert.deepEqual(
      documents?.map(({ id }) => id),
      [neighbour.fileId]
    );
    assert.equal(
      cases?.some(({ id }) => id === claimId),
      false
    );
  });

  await t.test('another tenant reads nothing of this one', async () => {
    assert.deepEqual(await readAs(f.memberId, 'member', { tenantId: MK_TENANT_ID }), []);
    const cases = await readAs(f.mkUserId, 'member', { tenantId: MK_TENANT_ID });
    assert.equal(
      cases?.some(({ id }) => id === claimId || id === neighbourClaimId),
      false
    );
  });

  // The owner's own id every time: only what the session is allows or refuses the read.
  const refused = [
    'staff',
    'agent',
    'admin',
    'tenant_admin',
    'super_admin',
    'branch_manager',
    null,
  ];
  await inOrder(refused, role =>
    t.test(`refuses the role ${role} under the owner's id`, async () => {
      assert.equal(await readAs(f.memberId, role), null);
    })
  );
  await t.test('refuses an authority that is not a session', async () => {
    assert.equal(await readAs(f.memberId, 'member', { purpose: 'test' }), null);
  });
  await t.test('refuses a session that reaches into another tenant', async () => {
    assert.equal(await readAs(f.memberId, 'member', { accessTenantId: MK_TENANT_ID }), null);
  });
}
