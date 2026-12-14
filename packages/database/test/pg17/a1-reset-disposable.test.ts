import assert from 'node:assert/strict';
import test from 'node:test';
import { withDisposableClient } from '../../src/disposable-client';
import { readRoutineAuthority } from '../../src/staging-pg17-reset/authority';
import { runDisposablePg17Reset } from '../../src/staging-pg17-reset';
import {
  compareResetProvenance,
  readResetProvenance,
} from '../../src/staging-pg17-reset/provenance';
import {
  assertExtraLedgerSequenceRefused,
  assertJournalDependencyPlan,
  assertProtectedStatisticsRefused,
  assertUnexpectedReplayRoleRefused,
  inReadTransaction,
  withA1Fixture,
} from './a1-reset-disposable.fixture';
import {
  expectedFingerprint,
  readVerifiedLedger,
  refusal,
  runtime,
} from './staging-fresh-release.fixture';

test('A1 disposable transaction on PG17.12', async t => {
  await withA1Fixture(async fixture => {
    const { approval, connect, maintenance, request, snapshot } = fixture;
    const run = () => runDisposablePg17Reset(request(), approval);

    await t.test('refuses wrong ref and SHA at the reset entry point', async () => {
      for (const binding of [
        { ...approval.binding, ref: 'refs/heads/other' },
        { ...approval.binding, sha: '0'.repeat(40) },
        { ...approval.binding, sha: approval.binding.sha.slice(1) },
      ]) {
        await refusal(
          () => runDisposablePg17Reset({ ...request(), binding }, approval),
          'A1_RESET_BINDING_REFUSED'
        );
      }
      await refusal(
        () =>
          runDisposablePg17Reset(
            {
              ...request(),
              url: 'postgresql://postgres@db.example.invalid/postgres',
            },
            approval
          ),
        'A1_RESET_DISPOSABLE_REFUSED'
      );
      await refusal(
        () =>
          runDisposablePg17Reset(request(), {
            ...approval,
            marker: 'f'.repeat(48),
          }),
        'A1_RESET_DISPOSABLE_REFUSED'
      );
      assert.deepEqual(await snapshot(), approval.evidence);
    });

    await t.test('refuses changed catalog definitions with the same relation OIDs', async () => {
      await connect(
        client => client`ALTER TABLE public.claim_counters
        ADD CONSTRAINT a1_drift CHECK (last_number >= 0)`
      );
      try {
        await refusal(run, 'A1_RESET_CATALOG_DRIFT');
      } finally {
        await connect(client => client`ALTER TABLE public.claim_counters DROP CONSTRAINT a1_drift`);
      }
    });

    await t.test(
      'refuses a protected dependency even with the same application inventory',
      async () => {
        await connect(
          client => client`CREATE VIEW storage.a1_protected AS SELECT id FROM public.tenants`
        );
        try {
          await refusal(run, 'A1_RESET_DEPENDENCY_REFUSED');
        } finally {
          await connect(client => client`DROP VIEW storage.a1_protected`);
        }
      }
    );

    await t.test('refuses an extra Drizzle resident, including an attempt ledger', async () => {
      await connect(
        client => client`CREATE TABLE drizzle.__release_contract_attempts (id integer)`
      );
      try {
        await refusal(run, 'A1_RESET_DEPENDENCY_REFUSED');
      } finally {
        await connect(client => client`DROP TABLE drizzle.__release_contract_attempts`);
      }
    });

    await t.test('refuses protected statistics before mutation', () =>
      assertProtectedStatisticsRefused(fixture, run)
    );
    await t.test('refuses an extra ledger-owned sequence before mutation', () =>
      assertExtraLedgerSequenceRefused(fixture, run)
    );

    const provenance = () =>
      connect(client =>
        inReadTransaction(
          client,
          async sql =>
            (
              await readResetProvenance(
                sql,
                [{ schema: 'public', name: 'claim_counters' }],
                request().provenanceKey
              )
            ).tables[0]
        )
      );

    await t.test(
      'compares both directions after same-count composite-key substitution',
      async () => {
        const reference = await provenance();
        await connect(client => client`UPDATE public.claim_counters SET year=2098 WHERE year=2099`);
        try {
          const observed = await provenance();
          assert.equal(observed.count, reference.count);
          assert.deepEqual(compareResetProvenance(reference, observed), {
            status: 'DIFFERENT',
            missing: 1,
            extra: 1,
            changed: 0,
            matchingRows: 0,
          });
          await refusal(run, 'A1_RESET_DATA_DRIFT');
        } finally {
          await connect(
            client => client`UPDATE public.claim_counters SET year=2099 WHERE year=2098`
          );
        }
      }
    );

    await t.test('detects changed content under the original key', async () => {
      const reference = await provenance();
      await connect(
        client => client`UPDATE public.claim_counters SET last_number=178 WHERE year=2099`
      );
      try {
        const observed = await provenance();
        assert.equal(observed.keySeal, reference.keySeal);
        assert.deepEqual(compareResetProvenance(reference, observed), {
          status: 'DIFFERENT',
          missing: 0,
          extra: 0,
          changed: 1,
          matchingRows: 0,
        });
        await refusal(run, 'A1_RESET_DATA_DRIFT');
      } finally {
        await connect(
          client => client`UPDATE public.claim_counters SET last_number=177 WHERE year=2099`
        );
      }
    });

    await t.test(
      'keyless fingerprints distinguish NULL, empty text and duplicate rows',
      async () => {
        const sample = () =>
          connect(client =>
            inReadTransaction(
              client,
              async sql =>
                (
                  await readResetProvenance(
                    sql,
                    [{ schema: 'storage', name: 'a1_provenance' }],
                    request().provenanceKey
                  )
                ).tables[0]
            )
          );
        await connect(async client => {
          await client`CREATE TABLE storage.a1_provenance (value text)`;
          await client`INSERT INTO storage.a1_provenance VALUES (NULL),(NULL),('')`;
        });
        try {
          const reference = await sample();
          await connect(
            client => client`DELETE FROM storage.a1_provenance WHERE ctid IN
          (SELECT ctid FROM storage.a1_provenance WHERE value IS NULL LIMIT 1)`
          );
          assert.equal(reference.keyed, false);
          assert.deepEqual(compareResetProvenance(reference, await sample()), {
            status: 'DIFFERENT',
            missing: 1,
            extra: 0,
            changed: 0,
            matchingRows: 2,
          });
        } finally {
          await connect(client => client`DROP TABLE storage.a1_provenance`);
        }
      }
    );

    await t.test(
      'refuses missing authority to grant routine-owner SET and to drop runtime',
      async () => {
        for (const role of ['interdomestik_wp12_guard', runtime]) {
          await maintenance`REVOKE ADMIN OPTION FOR ${maintenance(role)} FROM postgres
          GRANTED BY CURRENT_USER RESTRICT`;
          try {
            await refusal(run, 'A1_RESET_AUTHORITY_REFUSED');
          } finally {
            await maintenance`GRANT ${maintenance(role)} TO postgres
            WITH ADMIN TRUE, SET FALSE, INHERIT FALSE GRANTED BY CURRENT_USER`;
          }
        }
      }
    );

    await t.test(
      'refuses RLS-masked data under the otherwise identical non-superuser',
      async () => {
        await maintenance`ALTER ROLE postgres NOBYPASSRLS`;
        try {
          await refusal(run, 'A1_RESET_VISIBILITY_REFUSED');
        } finally {
          await maintenance`ALTER ROLE postgres BYPASSRLS`;
        }
      }
    );

    await t.test('refuses an extra idle peer and rechecks for peers before COMMIT', async () => {
      const before = await snapshot();
      const peerOptions = { applicationName: 'a1_pg17_extra_peer' };
      await withDisposableClient(request().url, peerOptions, async peer => {
        await peer`SELECT 1`;
        await refusal(run, 'A1_RESET_SESSION_REFUSED');
      });
      await withDisposableClient(request().url, peerOptions, async peer => {
        await refusal(
          () =>
            runDisposablePg17Reset(request(), approval, async phase => {
              if (phase === 'verified') await peer`SELECT 1`;
            }),
          'A1_RESET_SESSION_REFUSED'
        );
      });
      assert.deepEqual(await snapshot(), before);
    });

    for (const cut of ['dropped', 'replaying'] as const) {
      await t.test(`restores the sealed pre-state after failure at ${cut}`, async () => {
        const before = await snapshot();
        let reached = false;
        await refusal(
          () =>
            runDisposablePg17Reset(request(), approval, phase => {
              if (phase !== cut) return;
              reached = true;
              throw new Error('synthetic-private-canary-never-returned');
            }),
          'A1_RESET_EXECUTION_FAILED'
        );
        assert.equal(reached, true);
        assert.deepEqual(await snapshot(), before);
      });
    }

    await t.test('refuses an unexpected K1-prefixed role introduced during replay', () =>
      assertUnexpectedReplayRoleRefused(fixture)
    );

    await t.test(
      'rebuilds the ordered journal through 0126 and restores owner posture',
      async () => {
        const originalAuthority = await connect(client =>
          inReadTransaction(client, readRoutineAuthority)
        );
        const result = await run();
        assert.equal(result.status, 'RESET_COMMITTED');
        assert.equal(result.journalCount, 127);
        assert.equal(result.schemaFingerprint, expectedFingerprint);
        assert.equal(result.forceFacts, 65);
        await connect(async client => {
          await assertJournalDependencyPlan(client);
          assert.equal(
            (await readVerifiedLedger(client, request().journal.migrations)).length,
            127
          );
          assert.equal(await inReadTransaction(client, readRoutineAuthority), originalAuthority);
          const [state] = await client<{ runtime: boolean; fixture_rows: number }[]>`
          SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=${runtime}) AS runtime,
            (SELECT count(*)::int FROM public.claim_counters WHERE year=2099) AS fixture_rows`;
          assert.deepEqual({ ...state }, { runtime: false, fixture_rows: 0 });
        });
      }
    );
  });
});
