import assert from 'node:assert/strict';
import test from 'node:test';
import { requireFreshCapabilityRole } from '../../src/staging-pg17-reset/authority';
import { seal } from '../../src/staging-pg17-reset/contract';
import {
  runProtectedReset,
  type Registration,
  type ResetOutcome,
} from '../../src/staging-pg17-reset/protected';
import { readProtectedReset } from '../../src/staging-pg17-reset/readback';
import {
  assertIndependentLedgerOwners,
  assertPinnedArrayDecoding,
  loseCommitResponse,
  withProtectedFixture,
} from './a1-reset-protected.fixture';

test('protected A1 writer and independent reader on the disposable TLS primary', async t => {
  await withProtectedFixture(async ({ tls, input, maintenance, reader, connect }) => {
    const events: string[] = [];
    let backend: Registration | undefined;
    let postStateSha256: string | null = null;
    let outcome: ResetOutcome | undefined;
    const control = {
      register(value: Registration) {
        backend = value;
        events.push('registered');
        return Promise.resolve();
      },
      preState(digest: string) {
        assert.equal(digest, seal(input().evidence));
        events.push('pre-state');
        return Promise.resolve();
      },
      committing(digest: string) {
        postStateSha256 = digest;
        events.push('committing');
        return Promise.resolve();
      },
      outcome(value: ResetOutcome) {
        outcome = value;
        events.push(value);
        return Promise.resolve();
      },
    };
    function basis(durableOutcome: 'aborted' | 'committed' | null = null) {
      return { xid8: backend?.xid8 ?? null, postStateSha256, durableOutcome };
    }

    await t.test(
      'early advisory refusal still registers backend and XID, then verifies rollback',
      async () => {
        const result = await connect(async holder => {
          await holder`SELECT pg_catalog.pg_advisory_lock(673167055,-773281837)`;
          return await tls('executor', sql => runProtectedReset(sql, input(), control));
        });
        assert.equal(result.code, 'A1_RESET_LOCK_REFUSED');
        assert.deepEqual(events.splice(0), ['registered', 'ROLLED_BACK_UNVERIFIED_HOLD']);
        assert.ok(backend?.pid && backend.backendStart && backend.xid8);
        const verified = await tls('reader', sql =>
          readProtectedReset(sql, input(), basis('aborted'))
        );
        assert.equal(verified.state, 'ROLLED_BACK_VERIFIED_HOLD');
        assert.equal(verified.resolution, 'registered-xid');
        await assertPinnedArrayDecoding(tls);
      }
    );

    await t.test(
      'wrong schema owner fails rollback closure with the real independent reader',
      async () => {
        await tls('admin', sql => sql`ALTER SCHEMA drizzle OWNER TO a1_wrong_owner`);
        try {
          await assert.rejects(
            tls('reader', sql => readProtectedReset(sql, input(), basis('aborted'))),
            /MIGRATION_LEDGER_OWNER_REJECTED/u
          );
        } finally {
          await tls('admin', sql => sql`ALTER SCHEMA drizzle OWNER TO postgres`);
        }
      }
    );

    await t.test(
      'backend exits before registration and the reader can verify the sealed pre-state',
      async () => {
        const killed = await tls('executor', sql =>
          runProtectedReset(sql, input(), {
            ...control,
            async register(connection) {
              const [locks] = await maintenance<{ acquired: boolean }[]>`
            SELECT EXISTS (SELECT FROM pg_catalog.pg_locks WHERE pid=${connection.pid}
              AND (locktype='advisory' OR mode='AccessExclusiveLock')) AS acquired`;
              assert.equal(locks?.acquired, false);
              const [exit] = await maintenance<{ exited: boolean }[]>`
            SELECT pg_catalog.pg_terminate_backend(${connection.pid}, 5000) AS exited`;
              assert.equal(exit?.exited, true);
              throw new Error('backend exited before durable registration');
            },
          })
        );
        assert.equal(killed.state, 'OUTCOME_UNKNOWN');
        assert.deepEqual(events.splice(0), ['OUTCOME_UNKNOWN']);
        const verified = await tls('reader', sql =>
          readProtectedReset(sql, input(), {
            xid8: null,
            postStateSha256: null,
            durableOutcome: null,
          })
        );
        assert.equal(verified.resolution, 'pre-registration');
        assert.equal(verified.state, 'ROLLED_BACK_VERIFIED_HOLD');
      }
    );

    await t.test(
      'registration refusal bars both locks, even with a contended advisory lock',
      async () => {
        const result = await connect(async holder => {
          await holder`SELECT pg_catalog.pg_advisory_lock(673167055,-773281837)`;
          return await tls('executor', sql =>
            runProtectedReset(sql, input(), {
              ...control,
              async register(value) {
                await control.register(value);
                throw new Error('registration acknowledgment lost');
              },
            })
          );
        });
        assert.equal(result.code, 'A1_RESET_EXECUTION_FAILED');
        assert.deepEqual(events.splice(0), ['registered', 'ROLLED_BACK_UNVERIFIED_HOLD']);
        const verified = await tls('reader', sql => readProtectedReset(sql, input(), basis()));
        assert.equal(verified.state, 'ROLLED_BACK_VERIFIED_HOLD');
      }
    );

    await t.test(
      'relation lock refusal occurs after registration and leaves the pre-state intact',
      async () => {
        const result = await tls('executor', async holder => {
          await holder`BEGIN`;
          try {
            await holder`LOCK TABLE public.claim_counters IN ACCESS SHARE MODE`;
            return await tls('executor', sql => runProtectedReset(sql, input(), control));
          } finally {
            await holder`ROLLBACK`;
          }
        });
        assert.equal(result.code, 'A1_RESET_LOCK_REFUSED');
        assert.deepEqual(events.splice(0), ['registered', 'ROLLED_BACK_UNVERIFIED_HOLD']);
        assert.equal(
          (await tls('reader', sql => readProtectedReset(sql, input(), basis()))).state,
          'ROLLED_BACK_VERIFIED_HOLD'
        );
      }
    );

    await t.test('reader sees FORCE RLS rows but cannot write or assume the executor', async () => {
      await tls('reader', async sql => {
        const [row] = await sql<{ last_number: number }[]>`
          SELECT last_number FROM public.claim_counters WHERE year=2099`;
        assert.equal(row?.last_number, 177);
        await assert.rejects(
          sql`UPDATE public.claim_counters SET last_number=178 WHERE year=2099`,
          { code: '42501' }
        );
        await assert.rejects(sql`SET ROLE postgres`, { code: '42501' });
      });
    });

    await t.test(
      'late peer, seal drift and backend death cannot be accepted as commit',
      async () => {
        const clean = input();
        const drift = { ...clean, evidence: { ...clean.evidence, data: '0'.repeat(64) } };
        const refused = await tls('executor', sql => runProtectedReset(sql, drift, control));
        assert.equal(refused.code, 'A1_RESET_DATA_DRIFT');
        let ready!: () => void;
        let release!: () => void;
        const peerReady = new Promise<void>(resolve => {
          ready = resolve;
        });
        const releasePeer = new Promise<void>(resolve => {
          release = resolve;
        });
        let peer: Promise<void> | undefined;
        try {
          const result = await tls('executor', sql =>
            runProtectedReset(sql, clean, {
              ...control,
              async committing(digest) {
                peer = tls('executor', async other => {
                  await other`SELECT 1`;
                  ready();
                  await releasePeer;
                });
                await Promise.race([peerReady, peer]);
                await control.committing(digest);
              },
            })
          );
          assert.equal(result.code, 'A1_RESET_SESSION_REFUSED');
          assert.equal(result.state, 'ROLLED_BACK_UNVERIFIED_HOLD');
        } finally {
          release();
          await peer;
        }
        const killed = await tls('executor', sql =>
          runProtectedReset(sql, clean, {
            ...control,
            async committing(digest) {
              await control.committing(digest);
              assert.ok(backend);
              await maintenance`SELECT pg_catalog.pg_terminate_backend(${backend.pid}, 5000)`;
            },
          })
        );
        assert.equal(killed.state, 'OUTCOME_UNKNOWN');
        assert.equal(outcome, 'OUTCOME_UNKNOWN');
        const verified = await tls('reader', sql => readProtectedReset(sql, input(), basis()));
        assert.equal(verified.state, 'ROLLED_BACK_VERIFIED_HOLD');
        assert.equal(verified.resolution, 'registered-xid');
      }
    );

    await t.test(
      'pre-commit refusal rolls back real replay; ambiguous commit is sent once and read back independently',
      async () => {
        const refusal = await tls('executor', sql =>
          runProtectedReset(sql, input(), {
            ...control,
            async committing(digest) {
              await control.committing(digest);
              throw new Error('commit authorization acknowledgment lost');
            },
          })
        );
        assert.equal(refusal.state, 'ROLLED_BACK_UNVERIFIED_HOLD');
        assert.equal(
          (await tls('reader', sql => readProtectedReset(sql, input(), basis('aborted')))).state,
          'ROLLED_BACK_VERIFIED_HOLD'
        );

        let sent = 0;
        await tls('executor', sql =>
          runProtectedReset(
            loseCommitResponse(sql, () => {
              sent++;
            }),
            input(),
            control
          )
        );
        assert.equal(sent, 1);
        assert.equal(outcome, 'OUTCOME_UNKNOWN');
        const verified = await tls('reader', sql => readProtectedReset(sql, input(), basis()));
        assert.equal(verified.state, 'COMMITTED_VERIFIED_HOLD');
        await assert.rejects(
          tls('reader', sql => readProtectedReset(sql, input(), basis('aborted'))),
          /A1_RESET_COMMIT_UNCERTAIN/u
        );
        await tls('admin', sql => sql`REVOKE interdomestik_wp08_cash_close FROM postgres`);
        try {
          await assert.rejects(
            tls('reader', sql => readProtectedReset(sql, input(), basis())),
            { code: 'AUTHORITY_REFUSED' }
          );
        } finally {
          await tls('admin', sql => sql`GRANT interdomestik_wp08_cash_close TO postgres
            WITH ADMIN TRUE, SET FALSE, INHERIT FALSE`);
        }
      }
    );

    await t.test(
      'both full-ledger paths accept the pinned executor and refuse catalog owners independently',
      async () => {
        await assertIndependentLedgerOwners(tls, input(), reader);
      }
    );

    await t.test(
      'WP08 binds its ADMIN edge to the executor rather than the connected reader',
      async () => {
        const { target } = input();
        await tls('reader', sql => requireFreshCapabilityRole(sql, true, target.executor));
        await tls('admin', async sql => {
          const role = sql('interdomestik_wp08_cash_close');
          await sql`REVOKE ${role} FROM postgres`;
          await sql`GRANT ${role} TO a1_wrong_owner WITH ADMIN TRUE, SET FALSE, INHERIT FALSE`;
        });
        await assert.rejects(
          tls('reader', sql => requireFreshCapabilityRole(sql, true, target.executor)),
          /A1_RESET_AUTHORITY_REFUSED/u
        );
      }
    );
  });
});
