import { overlap } from './pool-proof.fixture';
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { eq, sql } from 'drizzle-orm';

import { user } from '../src/schema';
import {
  openEvidenceConfirmationFixture,
  type ProvisionerTx,
} from './claim-evidence-confirmation.fixture';

const WINDOW_MS = 1500;
const nothing = { documents: 0, consents: 0, links: 0, audits: 0, aiRuns: 0 };
const one = { ...nothing, documents: 1, consents: 1 };
const expired = { message: 'evidence_upload_expired' };
const closing = { message: 'evidence_upload_closing' };
/** "Expired" is said this long after the signed end; until then an upload with no document is closing. */
const MARGIN_MS = 5 * 60_000;

const passExpiry = () => delay(WINDOW_MS + 100);

async function pid(tx: ProvisionerTx): Promise<number> {
  const [row] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
  return row.pid;
}

/** The same upload at a clock that shows so much more: the end lies further back by as much. */
function atLaterClock<T extends { uploadExpiresAt: number }>(input: T, ms: number): T {
  return { ...input, uploadExpiresAt: input.uploadExpiresAt - ms };
}

/** Keeps a rejection for the assertion that follows after the other connection has let go. */
function started<T>(work: Promise<T>): Promise<T> {
  void work.catch(() => undefined);
  return work;
}

/**
 * One upload, two connections of the app: a confirmation that began in time and the retry after
 * the expiry. They meet on the locked claim, and the database's time decides under that lock.
 */
test('an upload is decided once around its expiry', async t => {
  overlap('claim-evidence-expiry', 2);
  const f = await openEvidenceConfirmationFixture(t, 2);
  if (!f) return;

  async function openUpload(claimId: string) {
    const [row] = await f!.adminDb.execute<{ now: number }>(
      sql`select (extract(epoch from clock_timestamp()) * 1000)::float8 as now`
    );
    return { ...f!.input(claimId), uploadExpiresAt: row.now + WINDOW_MS };
  }

  await t.test('a confirmation that wins the lock is what the late retry receives', async () => {
    const input = await openUpload(await f.makeClaim());
    const [confirming, retrying] = await f.peer.transaction(async holder => {
      // The foreign key to the uploader stops the confirmation after it has locked the claim.
      await holder
        .select({ id: user.id })
        .from(user)
        .where(eq(user.id, input.userId))
        .for('update');
      const confirmation = started(f.confirm(input));
      const confirmationPid = await f.waitForWaiter(await pid(holder));
      await passExpiry();
      const retry = started(f.settle(input));
      await f.waitForWaiter(confirmationPid);
      return [() => confirmation, () => retry] as const;
    });
    assert.equal(await confirming(), true);
    assert.equal(await retrying(), 'replayed');
    assert.equal(await f.settle(input), 'replayed');
    assert.deepEqual(await f.effects(input.fileId), one);
  });

  await t.test('a confirmation that waited over the expiry stores nothing', async () => {
    const claimId = await f.makeClaim();
    const input = await openUpload(claimId);
    const [confirming, retrying] = await f.peer.transaction(async holder => {
      await holder.execute(sql`select id from claim where id = ${claimId} for update`);
      // Begun in time; from here on it waits for the claim, and the retry waits behind it.
      const confirmation = started(f.confirm(input));
      const confirmationPid = await f.waitForWaiter(await pid(holder));
      await passExpiry();
      const retry = started(f.settle(input));
      await f.waitForWaiter(confirmationPid);
      return [() => confirmation, () => retry] as const;
    });
    await assert.rejects(confirming(), closing);
    assert.equal(await retrying(), 'closing');
    assert.equal(await f.settle(atLaterClock(input, MARGIN_MS)), 'expired');
    assert.deepEqual(await f.effects(input.fileId), nothing);
  });

  await t.test('a retry that comes first closes the id for the late confirmation', async () => {
    const claimId = await f.makeClaim();
    const input = await openUpload(claimId);
    assert.equal(await f.settle(input), 'open');
    await passExpiry();
    assert.equal(await f.settle(input), 'closing');
    await assert.rejects(f.confirm(input), closing);
    const later = atLaterClock(input, MARGIN_MS);
    assert.equal(await f.settle(later), 'expired');
    await assert.rejects(f.confirm(later), expired);
    // The clock steps back by the whole margin: the end is still over.
    await assert.rejects(f.confirm(input), closing);
    assert.equal(await f.settle(input), 'closing');
    assert.deepEqual(await f.effects(input.fileId), nothing);

    const next = await openUpload(claimId);
    assert.equal(await f.confirm(next), true);
    assert.deepEqual(await f.effects(next.fileId), one);
  });

  await t.test('a clock that steps back within the margin leaves one document', async () => {
    const input = await openUpload(await f.makeClaim());
    // The retry sees the end passed by nearly the whole margin; nobody is told "expired".
    assert.equal(await f.settle(atLaterClock(input, MARGIN_MS - 1000)), 'closing');
    assert.equal(await f.confirm(input), true);
    assert.equal(await f.settle(atLaterClock(input, MARGIN_MS)), 'replayed');
    assert.deepEqual(await f.effects(input.fileId), one);
  });
});
