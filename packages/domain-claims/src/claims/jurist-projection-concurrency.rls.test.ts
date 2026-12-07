import { expect } from 'vitest';
import { ids } from './__tests__/jurist/data.test-support';
import { withJuristFixture, juristRlsTest as test } from './__tests__/jurist/fixture';
import { forbidden, notFound, session } from './__tests__/jurist/assertions.test-support';
import {
  mutateJuristScope,
  signal,
  waitForAdvisoryWait,
} from './__tests__/jurist/concurrency.test-support';

test('D1 materializes an earlier read before the later revocation can commit', async () => {
  await withJuristFixture(async ({ admin, writer, createReader, reader }) => {
    const materialized = signal();
    const release = signal();
    const writerPid = signal<number>();
    const authority = session();
    const earlier = createReader({
      materialized: async () => {
        materialized.resolve();
        await release.promise;
      },
    }).detail(authority, { reference: ids.first });
    await materialized.promise;
    const revocation = mutateJuristScope(
      writer,
      [ids.tenant],
      async tx => {
        await tx`update d1_assignments set revoked_at=now() where claim_id='a'`;
      },
      writerPid.resolve
    );
    try {
      await waitForAdvisoryWait(admin, await writerPid.promise);
      release.resolve();
      expect((await earlier).ok).toBe(true);
      await revocation;
      expect(await reader.detail(authority, { reference: ids.first })).toEqual(notFound);
      expect((await reader.detail(authority, { reference: ids.second })).ok).toBe(true);
    } finally {
      release.resolve();
      await Promise.allSettled([earlier, revocation]);
    }
  });
});

test('D1 takes a fresh snapshot after an earlier revocation commits', async () => {
  await withJuristFixture(async ({ admin, writer, createReader }) => {
    const holding = signal();
    const release = signal();
    const readerPid = signal<number>();
    const revocation = mutateJuristScope(writer, [ids.tenant], async tx => {
      await tx`update d1_assignments set revoked_at=now() where claim_id='a'`;
      holding.resolve();
      await release.promise;
    });
    await holding.promise;
    const pending = createReader({
      beforeLock: async pid => {
        readerPid.resolve(pid);
      },
    }).detail(session(), { reference: ids.first });
    try {
      await waitForAdvisoryWait(admin, await readerPid.promise);
      release.resolve();
      await revocation;
      expect(await pending).toEqual(notFound);
    } finally {
      release.resolve();
      await Promise.allSettled([pending, revocation]);
    }
  });
});

test('D1 rechecks the same sealed authority after waiting and refuses expiry before protected reads', async () => {
  await withJuristFixture(async ({ admin, writer, createReader }) => {
    const holding = signal();
    const release = signal();
    const readerPid = signal<number>();
    let now = Date.now();
    let reads = 0;
    const authority = session();
    const lock = mutateJuristScope(writer, [ids.tenant], async () => {
      holding.resolve();
      await release.promise;
    });
    await holding.promise;
    const reader = createReader({
      now: () => now,
      protectedRead: () => {
        reads += 1;
      },
      beforeLock: async pid => {
        readerPid.resolve(pid);
      },
    });
    const pending = reader.detail(authority, { reference: ids.first });
    try {
      await waitForAdvisoryWait(admin, await readerPid.promise);
      now += 600_001;
      release.resolve();
      await lock;
      expect(await pending).toEqual(forbidden);
      expect(reads).toBe(0);
    } finally {
      release.resolve();
      await Promise.allSettled([pending, lock]);
    }
  });
});

test('D1 keeps assignments after rollback and returns unavailable for a cancelled lock wait', async () => {
  await withJuristFixture(async ({ admin, writer, reader, createReader }) => {
    const rollback = new Error('synthetic revocation rollback');
    await expect(
      mutateJuristScope(writer, [ids.tenant], async tx => {
        await tx`update d1_assignments set revoked_at=now() where claim_id='a'`;
        throw rollback;
      })
    ).rejects.toBe(rollback);
    expect((await reader.detail(session(), { reference: ids.first })).ok).toBe(true);
    const holding = signal();
    const release = signal();
    const readerPid = signal<number>();
    let reads = 0;
    const lock = mutateJuristScope(writer, [ids.tenant], async () => {
      holding.resolve();
      await release.promise;
    });
    await holding.promise;
    const pending = createReader({
      protectedRead: () => {
        reads += 1;
      },
      beforeLock: async pid => {
        readerPid.resolve(pid);
      },
    }).detail(session(), { reference: ids.first });
    try {
      const pid = await readerPid.promise;
      await waitForAdvisoryWait(admin, pid);
      const [{ cancelled }] = await admin<
        { cancelled: boolean }[]
      >`select pg_cancel_backend(${pid}) as cancelled`;
      expect(cancelled).toBe(true);
      expect(await pending).toEqual({ ok: false, code: 'unavailable' });
      expect(reads).toBe(0);
    } finally {
      release.resolve();
      await Promise.allSettled([pending, lock]);
    }
  });
});
