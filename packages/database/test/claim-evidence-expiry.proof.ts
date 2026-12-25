import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { eq, sql } from 'drizzle-orm';

import { user } from '../src/schema';
import type {
  openEvidenceConfirmationFixture,
  ProvisionerTx,
} from './claim-evidence-confirmation.fixture';
import { quoteIdentifier, TEST_DB_ROLE } from './rls-test-connection';

type Fixture = NonNullable<Awaited<ReturnType<typeof openEvidenceConfirmationFixture>>>;
type Input = Parameters<Fixture['confirm']>[0];
type Decide =
  typeof import('../../../apps/web/src/features/claims/upload/server/claim-document-write').decideClaimDocument;

const WINDOW_MS = 1500;
const nothing = { documents: 0, consents: 0, links: 0, audits: 0, aiRuns: 0 };
const one = { ...nothing, documents: 1, consents: 1 };
const expired = { message: 'evidence_upload_expired' };

/**
 * One upload, two connections: a confirmation that began in time and the retry after the expiry.
 * They meet on the locked claim, and the database's own time decides under that lock.
 */
export async function proveEvidenceExpiry(t: TestContext, f: Fixture): Promise<void> {
  const { decideClaimDocument } =
    await import('../../../apps/web/src/features/claims/upload/server/claim-document-write');

  async function databaseTime(): Promise<number> {
    const [row] = await f.adminDb.execute<{ now: number }>(
      sql`select (extract(epoch from clock_timestamp()) * 1000)::float8 as now`
    );
    return row.now;
  }
  async function pid(tx: ProvisionerTx): Promise<number> {
    const [row] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
    return row.pid;
  }
  async function openUpload(claimId: string) {
    const uploadExpiresAt = (await databaseTime()) + WINDOW_MS;
    return { ...f.input(claimId), uploadExpiresAt };
  }
  const passExpiry = () => delay(WINDOW_MS + 100);

  /** The product's own decision on the second connection, under the restricted role. */
  async function asRestrictedPeer(tx: ProvisionerTx, input: Input, replayOnly: boolean) {
    await tx.execute(sql.raw(`set local role ${quoteIdentifier(TEST_DB_ROLE)}`));
    await tx.execute(sql`
      select set_config('app.current_tenant_id', ${input.tenantId}, true),
             set_config('app.current_access_tenant_id', ${input.tenantId}, true),
             set_config('app.user_role', 'member', true)
    `);
    return decideClaimDocument(tx as unknown as Parameters<Decide>[0], input, replayOnly);
  }
  const retry = (input: Input) => f.peer.transaction(tx => asRestrictedPeer(tx, input, true));

  await t.test('a confirmation that wins the lock is what the late retry receives', async () => {
    const input = await openUpload(await f.makeClaim());
    let confirming: Promise<boolean> | undefined;
    let retrying: ReturnType<typeof retry> | undefined;
    await f.adminDb.transaction(async holder => {
      // The foreign key to the uploader stops the confirmation after it has locked the claim.
      await holder
        .select({ id: user.id })
        .from(user)
        .where(eq(user.id, input.userId))
        .for('update');
      confirming = f.confirm(input);
      void confirming.catch(() => undefined);
      const confirmationPid = await f.waitForWaiter(await pid(holder));
      await passExpiry();
      retrying = retry(input);
      void retrying.catch(() => undefined);
      await f.waitForWaiter(confirmationPid);
    });
    assert.equal(await confirming, true);
    assert.equal(await retrying, 'replayed');
    assert.equal(await retry(input), 'replayed');
    assert.deepEqual(await f.effects(input.fileId), one);
  });

  await t.test(
    'a retry that wins the lock closes the id for the waiting confirmation',
    async () => {
      const input = await openUpload(await f.makeClaim());
      let confirming: Promise<boolean> | undefined;
      await f.peer.transaction(async tx => {
        await tx.execute(sql`select id from claim where id = ${input.claimId} for update`);
        // Begun in time; from here on it waits for the claim.
        confirming = f.confirm(input);
        void confirming.catch(() => undefined);
        await f.waitForWaiter(await pid(tx));
        await passExpiry();
        assert.equal(await asRestrictedPeer(tx, input, true), 'expired');
      });
      await assert.rejects(confirming!, expired);
      assert.deepEqual(await f.effects(input.fileId), nothing);
    }
  );

  await t.test('a closed id stays closed, and another id is stored once', async () => {
    const claimId = await f.makeClaim();
    const input = await openUpload(claimId);
    assert.equal(await retry(input), 'open');
    await passExpiry();
    assert.equal(await retry(input), 'expired');
    await assert.rejects(f.confirm(input), expired);
    assert.equal(await retry(input), 'expired');
    assert.deepEqual(await f.effects(input.fileId), nothing);

    const next = await openUpload(claimId);
    assert.equal(await f.confirm(next), true);
    assert.deepEqual(await f.effects(next.fileId), one);
  });
}
