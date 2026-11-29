import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { withDisposableClient } from '../../src/disposable-client';
import { SEED_VERSION } from '../../src/seed-version';
import { quoteIdentifier } from '../rls-test-connection';
import { migrateJournal, type ScratchClient } from './scratch-database';
import {
  approvedBaseline,
  assertClaimOnly,
  assertOutput,
  claim,
  contentHashes,
  isClaim,
  isFixture,
  isReceipt,
  login,
  migrations,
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
  withSeedScratch,
  within,
} from './seed-golden-first-build.fixture';
import type { SeedWireObserver } from './seed-wire-observer';

async function installCanaries(client: ScratchClient, namespace: 'shadow' | 'extensions') {
  if (namespace === 'shadow') await client`create schema shadow`;
  const users = client(`${namespace}.user`);
  const accounts = client(`${namespace}.account`);
  await client`create table ${users} (id text primary key, marker text not null)`;
  await client`create table ${accounts} (id text primary key, marker text not null)`;
  await client`insert into ${users} values ('existing', 'untouched')`;
  await client`insert into ${accounts} values ('existing', 'untouched')`;
  return async () => ({
    users: [...(await client`select * from ${users} order by id`)],
    accounts: [...(await client`select * from ${accounts} order by id`)],
  });
}

async function assertStartupPath(url: URL, expected: string) {
  await withDisposableClient(
    url.toString(),
    { applicationName: 'seed_b2_path_probe' },
    async writer => {
      const [row] = await writer`select pg_catalog.current_schemas(false)::text as path`;
      assert.equal(row.path, expected);
    }
  );
}

async function assertPublicBuild(client: ScratchClient, observer: SeedWireObserver) {
  const starts = observer.statements
    .map((statement, index) => ({ statement, index }))
    .filter(({ statement }) => /^\s*set transaction isolation level\b/i.test(statement.text));
  assert.equal(starts.length, 2);
  assert.match(starts[0].statement.text, /repeatable read/i);
  assert.ok(isFixture(starts[1].statement));
  const writes = observer.statements.filter(statement => statement.write);
  const transactionWrites = starts.flatMap(({ statement, index }) => {
    const first = observer.statements[index + 1];
    assert.equal(first?.session.id, statement.session.id);
    assert.equal(first.text.trim(), 'set local search_path = public');
    const commit = observer.statements.findIndex(
      (item, position) =>
        position > index && item.session.id === statement.session.id && item.sql[0] === 'commit'
    );
    assert.ok(commit > index);
    const transaction = observer.statements.slice(index + 1, commit);
    assert.ok(transaction.every(item => item.session.id === statement.session.id));
    assert.ok(transaction.some(({ text }) => text.includes('pg_catalog.current_schemas(false)')));
    return transaction.filter(item => item.write);
  });
  assert.deepEqual(writes, transactionWrites);
  assert.ok(writes.some(isClaim));
  assert.ok(writes.some(isReceipt));
  for (const { text } of writes) {
    // Unqualified destinations resolve through the public-only path pinned in each transaction.
    assert.match(
      text,
      /^\s*(?:insert\s+into|update)\s+(?:(?:public|"public")\s*\.\s*)?(?:"[^"]+"|[a-z_][\w$]*)\s*(?:\(|set\b)/i
    );
  }
  assert.deepEqual(await readReceipt(client), { version: SEED_VERSION, mode: 'golden' });
  assert.ok((await readUsers(client)) > 0);
  const [accounts] = await client`select count(*)::int as count from public.account`;
  assert.ok(accounts.count > 0);
}

test(
  'the initial backend pins public before checking a shadow-first role default',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async (client, _admin, url) => {
      const readShadow = await installCanaries(client, 'shadow');
      const before = await readShadow();
      await setShadowPath(client, url);
      await assertStartupPath(url, '{shadow,public}');
      await withObserver(url, async observer => {
        assertOutput(await startChild(observer.url).done, 0, '✅ Seed Complete [golden]');
        await assertPublicBuild(client, observer);
      });
      assert.deepEqual(await readShadow(), before);
    });
  }
);

test(
  'PostgreSQL 17 first build matches the reviewed fingerprint with the Supabase writer default',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withSeedScratch(async (client, admin, url) => {
      const [server] = await admin`show server_version_num`;
      if (!/^17\d{4}$/u.test(server.server_version_num)) {
        t.skip('the Supabase writer default rehearsal requires PostgreSQL 17');
        return;
      }
      const [ownership] = await client`select nspowner = 'pg_database_owner'::regrole as expected
        from pg_catalog.pg_namespace where nspname = 'public'`;
      assert.equal(ownership?.expected, true);
      const assertExtensionLocation = async () => {
        const [extension] = await client`
          select n.nspname from pg_catalog.pg_extension e
          join pg_catalog.pg_namespace n on n.oid = e.extnamespace
          where e.extname = 'btree_gist'
        `;
        assert.equal(extension?.nspname, 'extensions');
      };
      await assertExtensionLocation();
      await assertStartupPath(url, '{public,extensions}');
      await migrateJournal(client, migrations);
      await assertExtensionLocation();
      const readExtensions = await installCanaries(client, 'extensions');
      const before = await readExtensions();
      await assertStartupPath(url, '{public,extensions}');
      await approvedBaseline(client);
      await withObserver(url, async observer => {
        assertOutput(await startChild(observer.url).done, 0, '✅ Seed Complete [golden]');
        await assertPublicBuild(client, observer);
      });
      assert.deepEqual(await readExtensions(), before);
    });
  }
);

for (const [setting, value, name] of [
  [
    'search_path',
    'shadow, public',
    'a new fixture backend acquires the shadow-first default and writes only in public',
  ],
  [
    'session_replication_role',
    'replica',
    'a new fixture backend refuses a replica role default and preserves the committed claim',
  ],
] as const) {
  test(name, { timeout: testTimeout }, async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async (client, _admin, url) => {
      await approvedBaseline(client);
      const readShadow = await installCanaries(client, 'shadow');
      const shadow = await readShadow();
      const initial = await contentHashes(client);
      const shadowDefault = setting === 'search_path';
      let claimPid: number | undefined;
      let fixturePid: number | undefined;
      let changedAt: string | undefined;
      let checkedNewBackend = false;
      await withObserver(
        url,
        async observer => {
          const source = `
        import assert from 'node:assert/strict';
        import { sql } from 'drizzle-orm';
        ${realCli}
        const { db } = await importSeedDatabase();
        const original = db.transaction.bind(db);
        db.transaction = async (work, config) => {
          const result = await original(work, config);
          if (config?.isolationLevel === 'repeatable read' && result.action === 'first-build') {
            const resume = new Promise(resolve => process.once('message', resolve));
            process.send('claim-committed');
            await resume;
            await globalThis.queryClientRls.close();
            if (${shadowDefault}) {
              const [row] = await db.execute(sql\`select pg_catalog.current_schemas(false)::text as seed_b2_startup_path\`);
              assert.equal(row.seed_b2_startup_path, '{shadow,public}');
            }
          }
          return result;
        };
        ${realCliCall}
      `;
          const execution = startChild(observer.url, { source, ipc: true });
          const [event] = await within(
            once(execution.child, 'message'),
            'claim commit had no IPC acknowledgement',
            execution.done
          );
          assert.equal(event, 'claim-committed');
          assert.deepEqual(await readReceipt(client), { version: claim, mode: 'golden' });
          const alterRole = `alter role ${login(url)} in database ${quoteIdentifier(url.pathname.slice(1))}`;
          await client.unsafe(`${alterRole} set ${setting} = ${value}`);
          const [time] = await client`select clock_timestamp()::text as changed_at`;
          changedAt = time.changed_at;
          execution.child.send('resume');
          const result = await execution.done;
          assert.ok(checkedNewBackend);
          assert.ok(!result.stderr.includes('SEED_FAILED stage=seed'));
          assert.deepEqual(await readShadow(), shadow);
          if (shadowDefault) {
            assertOutput(result, 0, '✅ Seed Complete [golden]');
            const startup = observer.statements.find(({ text }) =>
              text.includes('as seed_b2_startup_path')
            );
            assert.equal(startup?.session.backendPid, fixturePid);
            await assertPublicBuild(client, observer);
          } else {
            assertOutput(result, 1, 'SEED_BLOCKED reason=replication-role-differs');
            assert.equal(observer.statements.filter(statement => statement.write).length, 1);
            await assertClaimOnly(client, initial);
            await client.unsafe(`${alterRole} reset ${setting}`);
            await observedBlock(observer, 'first-build-incomplete');
          }
        },
        async statement => {
          if (isClaim(statement)) claimPid = statement.session.backendPid;
          if (isFixture(statement) && changedAt) {
            fixturePid = statement.session.backendPid;
            assert.ok(claimPid && fixturePid && claimPid !== fixturePid);
            const [backend] = await client`
              select backend_start > ${changedAt}::timestamptz as started_later
              from pg_catalog.pg_stat_activity where pid = ${fixturePid}
            `;
            checkedNewBackend = backend?.started_later === true;
          }
          return undefined;
        }
      );
    });
  });
}

test(
  'a temporary schema on the writer still refuses before any row probe or write',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async (client, _admin, url) => {
      const before = await contentHashes(client);
      await withObserver(url, async observer => {
        const source = `
          import { sql } from 'drizzle-orm';
          ${realCli}
          const { db } = await importSeedDatabase();
          await db.execute(sql\`create temporary table seed_b2_temp (id int)\`);
          ${realCliCall}
        `;
        assertOutput(
          await startChild(observer.url, { source }).done,
          1,
          'SEED_BLOCKED reason=search-path-differs'
        );
        assert.equal(
          observer.connectionCount,
          1,
          'the claim used the session with the temporary schema'
        );
        assert.ok(
          observer.statements.some(({ text }) => text.includes('pg_catalog.pg_my_temp_schema()'))
        );
        assert.ok(
          observer.statements.every(({ text, write }) => !write && !/\bfrom public\./i.test(text))
        );
      });
      assert.equal(await readReceipt(client), undefined);
      assert.deepEqual(await contentHashes(client), before);
    });
  }
);
