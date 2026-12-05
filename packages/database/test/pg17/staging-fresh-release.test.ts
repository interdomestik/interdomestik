import assert from 'node:assert/strict';
import test from 'node:test';
import { drizzle } from 'drizzle-orm/postgres-js';
import {
  withPreflightedAdminConnection,
  withPreflightedPg17AdminConnection,
} from '../../src/admin-connection-preflight';
import { type DisposableClient, withDisposableClient } from '../../src/disposable-client';
import { verifiedReleaseLedger } from '../../src/release-journal-ledger';
import * as schema from '../../src/schema';
import { classifyJournalBaseline } from '../../src/seed-first-build/classify';
import { runPg17FreshReleaseOnSession } from '../../src/staging-pg17-fresh-release';
import { migrateJournalThrough } from '../journal-prefix.support';
import { scratchServerMissing } from '../pg16/scratch-database';
import {
  authority,
  environment,
  expectedFingerprint,
  folder,
  journal,
  lock,
  protectedRun,
  refusal,
  run,
  runtime,
  secret,
  state,
  withFreshPg17,
} from './staging-fresh-release.fixture';

async function readVerifiedLedger(
  client: DisposableClient,
  migrations: ReturnType<typeof journal>['migrations']
) {
  const connection = await client.reserve();
  try {
    return await verifiedReleaseLedger(connection, migrations);
  } finally {
    connection.release();
  }
}

test(
  'PG17 protected fresh migration keeps pinned-session and no-write refusal boundaries',
  { timeout: 120_000 },
  async t => {
    const missing = scratchServerMissing('REQUIRE_STAGING_PG17_FRESH_RELEASE');
    if (missing) return t.skip(missing);

    await t.test(
      'the existing protected PG15/16 wrapper still refuses PG17 before callback',
      async () => {
        await withFreshPg17(async (client, url) => {
          let calls = 0;
          const before = await state(client);
          const result = await withPreflightedAdminConnection(
            environment(url),
            Date.now(),
            new AbortController().signal,
            authority(url),
            async () => {
              calls += 1;
            }
          );
          assert.deepEqual(result, {
            ok: false,
            error: { code: 'ADMIN_DB_PREFLIGHT_VERSION_REJECTED' },
          });
          assert.equal(calls, 0);
          assert.deepEqual(await state(client), before);
        });
      }
    );

    await t.test('full 0 to 121 postflight and second call are stable', async () => {
      await withFreshPg17(async (client, url) => {
        const before = await state(client);
        assert.deepEqual(before.relations, []);
        await client.end();
        const applied = await protectedRun(url);
        assert.equal(applied.status, 'migrated');
        assert.equal(applied.journalCount, 121);
        assert.equal(
          applied.journalSha256,
          '0cba8d8df6ad71e7eccbb0424dede3acdcca304172380855630295eb7765e39a'
        );
        assert.equal(applied.schemaFingerprint, expectedFingerprint);
        await withDisposableClient(
          url.toString(),
          { applicationName: 'staging_pg17_postflight' },
          async client => {
            const declared = journal();
            const ledger = await readVerifiedLedger(client, declared.migrations);
            assert.equal(ledger.length, 121);
            const baseline = await drizzle(client, { schema }).transaction(tx =>
              classifyJournalBaseline(tx)
            );
            assert.deepEqual(baseline, { baseline: true });
            const first = await state(client);
            assert.equal(first.rows.find(row => row.table === 'user')?.count, 0);
            assert.equal(first.rows.find(row => row.table === 'seed_meta')?.count, 0);
            assert.deepEqual(
              first.roles,
              [],
              'migration-only runner does not provision runtime access'
            );
            assert.equal(applied.forceFacts, 46);
            await client.end();
            const again = await protectedRun(url);
            await withDisposableClient(
              url.toString(),
              { applicationName: 'staging_pg17_reentry' },
              async client => {
                assert.equal(again.status, 'already-verified');
                assert.deepEqual({ ...again, status: applied.status }, applied);
                assert.deepEqual(await state(client), first);
                assert.deepEqual(await readVerifiedLedger(client, declared.migrations), ledger);
                await withDisposableClient(
                  url.toString(),
                  { applicationName: 'staging_pg17_lock_probe' },
                  async probe => {
                    const [available] =
                      await probe`select pg_try_advisory_lock(${lock[0]},${lock[1]}) as acquired`;
                    assert.equal(
                      available.acquired,
                      true,
                      'success and re-entry release the session lock'
                    );
                    await probe`select pg_advisory_unlock(${lock[0]},${lock[1]})`;
                  }
                );
              }
            );
          }
        );
      });
    });

    await t.test('nonempty candidate refuses without DDL, role or data changes', async () => {
      await withFreshPg17(async client => {
        await client`create table public.private_candidate (id text primary key, secret text)`;
        await client`insert into public.private_candidate values ('synthetic',${secret})`;
        const before = await state(client);
        await refusal(() => run(client), 'STAGING_PG17_STATE_REFUSED');
        assert.deepEqual(await state(client), before);
        const [row] =
          await client`select secret from public.private_candidate where id='synthetic'`;
        assert.equal(row.secret, secret);
      });
    });

    await t.test(
      'a complete journal with an ungranted stale runtime login still refuses',
      async () => {
        await withFreshPg17(async client => {
          assert.equal((await run(client)).status, 'migrated');
          await client`create role ${client(runtime)} login bypassrls`;
          const before = await state(client);
          const ledger = await readVerifiedLedger(client, journal().migrations);
          await refusal(() => run(client), 'STAGING_PG17_STATE_REFUSED');
          assert.deepEqual(await state(client), before);
          assert.deepEqual(await readVerifiedLedger(client, journal().migrations), ledger);
        });
      }
    );

    await t.test(
      'hosted checks refuse missing storage and a view masquerading as an empty table',
      async () => {
        await withFreshPg17(async client => {
          const before = await state(client);
          const attempt = () => run(client, journal(), undefined, true);
          await refusal(attempt, 'STAGING_PG17_STATE_REFUSED');
          await client`create schema storage`;
          await client`create view storage.objects as select null::uuid as id where false`;
          await refusal(attempt, 'STAGING_PG17_STATE_REFUSED');
          assert.deepEqual(await state(client), before);
          const [storage] =
            await client`select relkind from pg_class where oid='storage.objects'::regclass`;
          assert.equal(storage.relkind, 'v');
        });
      }
    );

    await t.test('an unrelated idle client blocks a fresh migration', async () => {
      await withFreshPg17(async (client, url) => {
        await withDisposableClient(
          url.toString(),
          { applicationName: 'staging_pg17_busy' },
          async other => {
            await other`select 1`;
            const before = await state(client);
            await refusal(() => run(client), 'STAGING_PG17_STATE_REFUSED');
            assert.deepEqual(await state(client), before);
            assert.equal((await other`select 1 as alive`)[0].alive, 1);
          }
        );
      });
    });

    for (const platform of ['auth', 'storage'] as const) {
      await t.test(`existing ${platform} data refuses before public migration`, async () => {
        await withFreshPg17(async client => {
          if (platform === 'storage') {
            await client`create schema storage`;
            await client`create table storage.objects (id uuid primary key)`;
          }
          const table = platform === 'auth' ? 'users' : 'objects';
          await client`insert into ${client(platform)}.${client(table)} values ('00000000-0000-4000-8000-000000000001')`;
          const before = await state(client);
          await refusal(() => run(client), 'STAGING_PG17_STATE_REFUSED');
          assert.deepEqual(await state(client), before);
          assert.equal(
            (await client`select count(*)::int as n from ${client(platform)}.${client(table)}`)[0]
              .n,
            1
          );
        });
      });
    }

    await t.test('an existing empty ledger is not a fresh database', async () => {
      await withFreshPg17(async client => {
        await client`create schema drizzle`;
        await client`create table drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint)`;
        const before = await state(client);
        await refusal(() => run(client), 'STAGING_PG17_BASELINE_REFUSED');
        assert.deepEqual(await state(client), before);
      });
    });

    await t.test('a genuine partial journal refuses instead of being resumed', async () => {
      await withFreshPg17(async client => {
        await migrateJournalThrough(client, folder, '0000_watery_rawhide_kid');
        const before = await state(client);
        const ledger =
          await client`select id,hash,created_at from drizzle.__drizzle_migrations order by id`;
        assert.equal(ledger.length, 1);
        await refusal(() => run(client), 'STAGING_PG17_BASELINE_REFUSED');
        assert.deepEqual(await state(client), before);
        assert.deepEqual(
          await client`select id,hash,created_at from drizzle.__drizzle_migrations order by id`,
          ledger
        );
      });
    });

    await t.test(
      'a lock held by another session refuses without touching either session',
      async () => {
        await withFreshPg17(async (client, url) => {
          await withDisposableClient(
            url.toString(),
            { applicationName: 'staging_pg17_held_lock' },
            async locker => {
              const holding = await locker.reserve();
              try {
                await holding`select pg_advisory_lock(${lock[0]},${lock[1]})`;
                const before = await state(client);
                await refusal(() => run(client), 'STAGING_PG17_LOCK_CONTENDED');
                let calls = 0;
                const protectedAttempt = await withPreflightedPg17AdminConnection(
                  environment(url),
                  Date.now(),
                  new AbortController().signal,
                  authority(url),
                  async (session, signal) => {
                    calls += 1;
                    await refusal(
                      () => runPg17FreshReleaseOnSession(session, journal(), signal),
                      'STAGING_PG17_LOCK_CONTENDED'
                    );
                  }
                );
                assert.equal(protectedAttempt.ok, true, JSON.stringify(protectedAttempt));
                assert.equal(calls, 1);
                assert.deepEqual(await state(client), before);
                const [stillHeld] =
                  await holding`select count(*)::int as count from pg_locks where locktype='advisory' and pid=pg_backend_pid()`;
                assert.equal(
                  stillHeld.count,
                  1,
                  'the rejected run must not release another session lock'
                );
              } finally {
                await holding`select pg_advisory_unlock(${lock[0]},${lock[1]})`;
                holding.release();
              }
            }
          );
        });
      }
    );

    await t.test('pre-aborted signal is fixed and redacted before any mutation', async () => {
      await withFreshPg17(async client => {
        const controller = new AbortController();
        controller.abort(new Error(secret));
        const before = await state(client);
        await refusal(() => run(client, journal(), controller.signal), 'STAGING_PG17_ABORTED');
        assert.deepEqual(await state(client), before);
      });
    });

    await t.test('changed journal SQL is refused without executing or disclosing it', async () => {
      await withFreshPg17(async client => {
        const selected = structuredClone(journal());
        selected.migrations[0].sql = [`select '${secret}'`];
        const before = await state(client);
        await refusal(() => run(client, selected), 'STAGING_PG17_JOURNAL_REFUSED');
        assert.deepEqual(await state(client), before);
      });
    });
  }
);
