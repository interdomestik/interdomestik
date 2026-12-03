import assert from 'node:assert/strict';
import test from 'node:test';
import { withDisposableClient } from '../../src/disposable-client';
import { SEED_VERSION } from '../../src/seed-version';
import { quoteIdentifier } from '../rls-test-connection';
import { withScratchDatabase, type ScratchClient } from './scratch-database';
import {
  approvedBaseline,
  assertClaimOnly,
  assertNoWrites,
  assertOutput,
  contentHashes,
  isClaim,
  isFixture,
  isReceipt,
  login,
  observedBlock,
  readReceipt,
  readUsers,
  realCli,
  realCliCall,
  seedScratchSkipReason,
  setShadowPath,
  startChild,
  testTimeout,
  withFullJournal,
  withObserver,
} from './seed-golden-first-build.fixture';

test(
  'a direct first-build call ignores an alternate Drizzle writer and refuses a replayed claim',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async (aClient, _admin, aUrl) => {
      await approvedBaseline(aClient);
      await withFullJournal(async (bClient, _otherAdmin, bUrl) => {
        await approvedBaseline(bClient);
        const before = await contentHashes(bClient);
        await withObserver(aUrl, a =>
          withObserver(bUrl, async b => {
            const source = `
          import assert from 'node:assert/strict';
          import { sql } from 'drizzle-orm';
          import { drizzle } from 'drizzle-orm/postgres-js';
          const { withDisposableClient } = ((m) => m.default ?? m)(await import('./src/disposable-client.ts'));
          const { createSeedConfig } = ((m) => m.default ?? m)(await import('./src/seed-types.ts'));
          const { runGoldenFirstBuild } = ((m) => m.default ?? m)(await import('./src/seed-golden/index.ts'));
          const { runSeedGoldenSteps, seedGoldenModules } = ((m) => m.default ?? m)(await import('./src/seed-golden/index.ts'));
          await withDisposableClient(process.env.SEED_B2_OTHER_URL, { applicationName: 'seed_b2_other' }, async other => {
            const alternateWriter = drizzle(other);
            await alternateWriter.execute(sql\`select 1 as alternate_writer_control\`);
            const tenants = seedGoldenModules.tenants;
            seedGoldenModules.tenants = async (context, claim) => {
              assert.ok(claim && Object.isFrozen(claim));
              const forbidden = new Proxy({}, { get() { assert.fail('replayed claim reached a fixture'); } });
              await assert.rejects(runSeedGoldenSteps(context, forbidden, { claim }), /Seed failed at seed/);
              await tenants(context, claim);
              console.log('CLAIM_REPLAY_REFUSED');
            };
            const result = await Reflect.apply(runGoldenFirstBuild, undefined, [
              createSeedConfig('golden', new Date()), alternateWriter,
            ]);
            assert.equal(result.action, 'first-build');
            console.log('GUARDED_FIRST_BUILD_DONE');
          });
          process.exit(0);
        `;
            const result = await startChild(a.url, {
              source,
              env: { SEED_B2_OTHER_URL: b.url.toString() },
            }).done;
            assertOutput(result, 0, 'GUARDED_FIRST_BUILD_DONE');
            assertOutput(result, 0, 'CLAIM_REPLAY_REFUSED');
            const control = b.statements.findIndex(statement =>
              statement.text.includes('alternate_writer_control')
            );
            assert.ok(control >= 0, 'the alternate writer had an established, observed connection');
            assert.equal(
              b.statements.length,
              control + 1,
              'after the control, no first-build statement reached the alternate writer'
            );
            assert.ok(a.statements.some(isClaim));
            assert.ok(a.statements.some(isReceipt));
            const legalAcceptance = /^\s*insert into public\.legal_acceptances\b/i;
            assert.ok(a.statements.some(({ text }) => legalAcceptance.test(text)));
            assert.equal(a.statements.filter(statement => statement.destructive).length, 0);
            assert.deepEqual(await readReceipt(aClient), { version: SEED_VERSION, mode: 'golden' });
            assert.equal(await readReceipt(bClient), undefined);
            assert.deepEqual(await contentHashes(bClient), before);
          })
        );
      });
    });
  }
);

test(
  'the initial backend refuses a replica role default without writing a claim or fixtures',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async (client, _admin, url) => {
      await client.unsafe(`alter role ${login(url)} in database ${quoteIdentifier(url.pathname.slice(1))}
        set session_replication_role = replica`);
      const before = await contentHashes(client);
      await withObserver(url, observer => observedBlock(observer, 'replication-role-differs'));
      assert.equal(await readReceipt(client), undefined);
      assert.deepEqual(await contentHashes(client), before);
    });
  }
);

test(
  'both first-build transactions override synchronous_commit=off and completion awaits the fixture commit',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async (client, _admin, url) => {
      await approvedBaseline(client);
      await client.unsafe(`alter role ${login(url)} in database ${quoteIdentifier(url.pathname.slice(1))}
        set synchronous_commit = off`);
      await withObserver(url, async observer => {
        const source = `
          import assert from 'node:assert/strict';
          import { sql } from 'drizzle-orm';
          ${realCli}
          const { db } = await importSeedDatabase();
          const original = db.transaction.bind(db);
          const committed = [];
          db.transaction = async (work, config) => {
            const result = await original(async tx => {
              const read = async () => (await tx.execute(sql\`select pg_catalog.current_setting('synchronous_commit') as setting\`))[0].setting;
              assert.equal(await read(), 'off');
              const result = await work(tx);
              assert.equal(await read(), 'on');
              return result;
            }, config);
            committed.push(config.isolationLevel);
            return result;
          };
          const log = console.log;
          console.log = (...args) => {
            if (args[0] === '✅ Seed Complete [golden]') {
              assert.deepEqual(committed, ['repeatable read', 'read committed']);
            }
            log(...args);
          };
          ${realCliCall}
        `;
        const result = await startChild(observer.url, { source }).done;
        assertOutput(result, 0, '✅ Seed Complete [golden]');
      });
      assert.deepEqual(await readReceipt(client), { version: SEED_VERSION, mode: 'golden' });
      assert.ok((await readUsers(client)) > 0);
    });
  }
);

async function setUpShadowAccount(client: ScratchClient) {
  await client`create schema shadow`;
  await client`create table shadow.account (id text primary key, marker text not null)`;
  await client`insert into shadow.account values ('existing', 'untouched')`;
}

test(
  'dropping the checked fixture connection is stage=seed with the shadow row and claim intact',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async (client, _admin, url) => {
      await approvedBaseline(client);
      await setUpShadowAccount(client);
      const shadow = [...(await client`select * from shadow.account`)];
      const initial = await contentHashes(client);
      let droppedFixture = false;
      await withObserver(
        url,
        async observer => {
          const result = await startChild(observer.url).done;
          assertOutput(result, 1, 'SEED_FAILED stage=seed');
          assert.ok(droppedFixture);
          assert.ok(!result.stderr.includes('search-path-differs'));
          assert.deepEqual([...(await client`select * from shadow.account`)], shadow);
          await assertClaimOnly(client, initial);
          assert.equal(observer.statements.filter(statement => statement.write).length, 1);
          await observedBlock(observer, 'first-build-incomplete');
        },
        async statement => {
          if (isFixture(statement)) {
            await setShadowPath(client, url);
            await client.unsafe(
              `alter role ${login(url)} in database ${quoteIdentifier(url.pathname.slice(1))} reset search_path`
            );
            droppedFixture = true;
            return 'drop';
          }
        }
      );
    });
  }
);

const legacyResetAlternateWriter = `
    import assert from 'node:assert/strict';
    import { sql } from 'drizzle-orm';
    import { drizzle } from 'drizzle-orm/postgres-js';
    ${realCli}
    const { withDisposableClient } = ((m) => m.default ?? m)(await import('./src/disposable-client.ts'));
    let status;
    await withDisposableClient(process.env.SEED_B2_OTHER_URL, { applicationName: 'seed_b2_alternate_receipt' }, async other => {
      const db = drizzle(other);
      await db.execute(sql\`select 1 as alternate_writer_control\`);
      await runSeedCli(['golden', '--reset'], process.env, {
        assertSeedTargetAllowed, runGoldenFirstBuild, console,
        importSeedDatabase: async () => ({ db }),
        exitSeed: async code => { status = code; },
      });
    });
    assert.ok(status !== undefined);
    await exitSeed(status);
  `;

test(
  'legacy golden --reset writes its receipt only to the guarded database when given a second writer',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async (client, _admin, url) => {
      await withFullJournal(async (other, _otherAdmin, otherUrl) => {
        await other`insert into public.seed_meta (id, version, mode, seed_base_time, run_by)
            values (1, 'alternate-receipt', 'golden', now(), 'probe')`;
        const readAlternateReceipt = () =>
          other`select to_jsonb(r)::text as row from public.seed_meta r`;
        const before = [...(await readAlternateReceipt())];
        await withObserver(url, guarded =>
          withObserver(otherUrl, async alternate => {
            const result = await startChild(guarded.url, {
              source: legacyResetAlternateWriter,
              env: { SEED_B2_OTHER_URL: alternate.url.toString() },
            }).done;
            assertOutput(result, 0, '✅ Seed Complete [golden]');
            assert.deepEqual(await readReceipt(client), { version: SEED_VERSION, mode: 'golden' });
            assert.ok((await readUsers(client)) > 0);
            assert.ok(
              guarded.statements.some(({ text }) => /^\s*insert into "seed_meta"\s*\(/i.test(text))
            );
            assert.equal(alternate.statements.at(-1)?.text, 'select 1 as alternate_writer_control');
            assertNoWrites(alternate.statements);
          })
        );
        assert.deepEqual([...(await readAlternateReceipt())], before);
      });
    });
  }
);

test(
  'wire observer positive controls record zero-row DELETE, TRUNCATE, CTE and multi-statement writes',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withScratchDatabase(
      'seed_b2_wire',
      async (client, _admin, url) => {
        await client`create table public.seed_wire_probe (id integer)`;
        await withObserver(url, observer =>
          withDisposableClient(
            observer.url.toString(),
            { applicationName: 'b2_wire_controls' },
            async throughRelay => {
              await throughRelay`delete from public.seed_wire_probe where false`;
              await throughRelay`truncate table public.seed_wire_probe`;
              await throughRelay`with d as (delete from public.seed_wire_probe where false returning id) select 1`;
              await throughRelay
                .unsafe('select 1; delete from public.seed_wire_probe where false')
                .simple();
              const controls = observer.statements.filter(statement => statement.write);
              assert.deepEqual(
                controls.map(statement => statement.sql[0]),
                ['delete', 'truncate', 'with', 'delete']
              );
              assert.ok(controls.every(statement => statement.destructive));
            }
          )
        );
      },
      { loopbackOnly: true }
    );
  }
);
