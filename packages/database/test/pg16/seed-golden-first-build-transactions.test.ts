import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { withDisposableClient } from '../../src/disposable-client';
import { SEED_VERSION } from '../../src/seed-version';
import { quoteIdentifier } from '../rls-test-connection';
import {
  approvedBaseline,
  assertClaimOnly,
  assertNoWrites,
  assertOutput,
  claim,
  contentHashes,
  deferred,
  isClaim,
  isFixture,
  isReceipt,
  observedBlock,
  readReceipt,
  readUsers,
  seedScratchSkipReason,
  startChild,
  testTimeout,
  withFullJournal,
  withObserver,
  within,
} from './seed-golden-first-build.fixture';

for (const [relation, create, reason] of [
  [
    'view',
    'create view public.tenants as select * from public.tenants_original where false',
    'schema-differs',
  ],
  ['table', 'create table public.tenants (like public.tenants_original)', 'not-journal-baseline'],
] as const) {
  const name = relation === 'view' ? 'tenants view' : 'ordinary tenants table';
  test(
    `an empty ${name} cannot authorize disposable cleanup of populated claim counters`,
    { timeout: testTimeout },
    async t => {
      const scratchSkip = seedScratchSkipReason();
      if (scratchSkip) return t.skip(scratchSkip);
      await withFullJournal(async (client, _admin, url) => {
        await client`insert into public.claim_counters (tenant_id, year, last_number)
          values ('tenant_ks', 2026, 42)`;
        const counters = [...(await client`select * from public.claim_counters`)];
        assert.equal(counters.length, 1);
        await client`alter table public.tenants rename to tenants_original`;
        await client.unsafe(create);
        assert.equal((await client`select * from public.tenants`).length, 0);
        assert.ok((await client`select id from public.tenants_original`).length > 0);
        assert.equal(await readUsers(client), 0);
        assert.equal(await readReceipt(client), undefined);
        await withObserver(url, async observer => {
          await observedBlock(observer, reason);
          if (relation === 'view') {
            assert.ok(observer.statements.every(({ text }) => !/\bfrom public\./i.test(text)));
          }
        });
        assert.deepEqual([...(await client`select * from public.claim_counters`)], counters);
        assert.equal(await readReceipt(client), undefined);
      });
    }
  );
}

test(
  'golden CLI commits with no DELETE or TRUNCATE, preserves both journal tenants and skips an unchanged rerun',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async (client, _admin, url) => {
      await approvedBaseline(client);
      const tenants = () => client`
      select to_jsonb(t)::text as row from public.tenants t
      where t.id in ('tenant_mk', 'tenant_ks') order by t.id
    `;
      const journalTenants = [...(await tenants())];
      await withObserver(url, async observer => {
        assertOutput(await startChild(observer.url).done, 0, '✅ Seed Complete [golden]');
        assert.equal(observer.statements.filter(statement => statement.destructive).length, 0);
        const claimed = observer.statements.findIndex(isClaim);
        const received = observer.statements.findIndex(isReceipt);
        assert.ok(claimed >= 0 && received > claimed);
        assert.ok(
          observer.statements.slice(received + 1).some(statement => statement.sql[0] === 'commit')
        );
        assert.deepEqual(await readReceipt(client), { version: SEED_VERSION, mode: 'golden' });
        assert.ok((await readUsers(client)) > 0);
        assert.deepEqual([...(await tenants())], journalTenants);
        const before = await contentHashes(client);
        const mark = observer.statements.length;
        assertOutput(await startChild(observer.url).done, 0, 'SEED_SKIPPED reason=receipt-present');
        assertNoWrites(observer.statements.slice(mark));
        assert.deepEqual(await contentHashes(client), before);
      });
    });
  }
);

test(
  'two admitted snapshots contend on the claim and a later child sees first-build-incomplete',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async (client, _admin, url) => {
      await approvedBaseline(client);
      const both = deferred();
      const fixtureHeld = deferred();
      const releaseFixture = deferred();
      let claimStatements = 0;
      let fixtureTransactions = 0;
      await withObserver(
        url,
        async observer => {
          const first = startChild(observer.url);
          const second = startChild(observer.url);
          try {
            await within(
              fixtureHeld.promise,
              'neither candidate reached the fixture transaction',
              first.done,
              second.done
            );
            assert.equal(claimStatements, 2);
            await observedBlock(observer, 'first-build-incomplete');
          } finally {
            both.resolve();
            releaseFixture.resolve();
          }
          const results = await Promise.all([first.done, second.done]);
          const won = results.filter(result => result.code === 0);
          const lost = results.filter(result => result.code === 1);
          assert.equal(won.length, 1);
          assert.equal(lost.length, 1);
          assert.equal(fixtureTransactions, 1);
          assertOutput(won[0], 0, '✅ Seed Complete [golden]');
          assertOutput(lost[0], 1, 'SEED_BLOCKED reason=first-build-contended');
          assert.ok(
            /Seed diagnostic: (40001|23505)/.test(lost[0].stderr),
            'loser exposes the real driver SQLSTATE'
          );
          assert.deepEqual(await readReceipt(client), { version: SEED_VERSION, mode: 'golden' });
        },
        async statement => {
          if (isClaim(statement)) {
            if (++claimStatements === 2) both.resolve();
            await both.promise;
          }
          if (isFixture(statement)) {
            fixtureTransactions++;
            fixtureHeld.resolve();
            await releaseFixture.promise;
          }
          return undefined;
        }
      );
    });
  }
);

test(
  'a final receipt write failure rolls back fixtures, preserves the original claim and stays incomplete',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async (client, _admin, url) => {
      await approvedBaseline(client);
      const initial = await contentHashes(client);
      let originalClaimHash: string | undefined;
      await withObserver(
        url,
        async observer => {
          assertOutput(await startChild(observer.url).done, 1, 'SEED_FAILED stage=receipt');
          assert.ok(originalClaimHash);
          await assertClaimOnly(client, initial);
          assert.equal((await contentHashes(client)).seed_meta, originalClaimHash);
          await observedBlock(observer, 'first-build-incomplete');
        },
        async statement => {
          if (isReceipt(statement)) {
            originalClaimHash = (await contentHashes(client)).seed_meta;
            return 'drop';
          }
        }
      );
    });
  }
);

test(
  'a restricted disposable login cannot enter cleanup after an interrupted first build commits its claim',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async (client, _admin, url) => {
      await approvedBaseline(client);
      const initial = await contentHashes(client);
      await withObserver(
        url,
        async observer => {
          assertOutput(await startChild(observer.url).done, 1, 'SEED_FAILED stage=seed');
          assert.deepEqual(observer.statements.filter(statement => statement.write).map(isClaim), [
            true,
          ]);
        },
        statement => (isFixture(statement) ? 'drop' : undefined)
      );
      await assertClaimOnly(client, initial);

      const role = 'seed_b2_restricted_' + randomBytes(6).toString('hex');
      const identifier = quoteIdentifier(role);
      const fixturePassword = 'test-only-seed-b2-reader';
      await client.unsafe(
        `create role ${identifier} login nosuperuser nobypassrls password '${fixturePassword}'`
      );
      try {
        await client.unsafe(`grant usage on schema public to ${identifier}`);
        await client.unsafe(
          `grant select on public.seed_meta, public.tenants, public."user" to ${identifier}`
        );
        const restricted = new URL(url);
        restricted.username = role;
        restricted.password = fixturePassword;
        await withDisposableClient(
          restricted.toString(),
          { applicationName: 'b2_hidden_claim' },
          async reader => {
            const [visible] = await reader`
            select exists (select from public.seed_meta) as receipt,
              exists (select from public.tenants) as tenants,
              exists (select from public."user") as users
          `;
            assert.deepEqual(visible, { receipt: false, tenants: false, users: false });
          }
        );
        const before = await contentHashes(client);
        await withObserver(restricted, observer =>
          observedBlock(observer, 'role-cannot-see-all-rows')
        );
        assert.deepEqual(await contentHashes(client), before);
        await assertClaimOnly(client, initial);
      } finally {
        await client.unsafe(`drop owned by ${identifier}`);
        await client.unsafe(`drop role ${identifier}`);
      }
    });
  }
);

test(
  'losing the acknowledged final COMMIT fails without a completion line',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async (client, _admin, url) => {
      await approvedBaseline(client);
      let updateSent = false;
      let commitReplyDropRequested = false;
      await withObserver(
        url,
        async observer => {
          assertOutput(await startChild(observer.url).done, 1, 'SEED_FAILED stage=receipt');
          assert.ok(updateSent);
          assert.equal(
            observer.commitsDropped,
            1,
            'the server acknowledged the fixture COMMIT before the relay dropped its reply'
          );
          const receipt = await readReceipt(client);
          if (receipt?.version === claim) {
            assert.equal(await readUsers(client), 0);
            await observedBlock(observer, 'first-build-incomplete');
          } else {
            assert.deepEqual(receipt, { version: SEED_VERSION, mode: 'golden' });
            assert.ok((await readUsers(client)) > 0);
            const mark = observer.statements.length;
            const retry = await startChild(observer.url).done;
            assertOutput(retry, 0, 'SEED_SKIPPED reason=receipt-present');
            assertNoWrites(observer.statements.slice(mark));
          }
          assert.equal(observer.commitsDropped, 1, 'only the fixture COMMIT reply is dropped');
        },
        statement => {
          if (isReceipt(statement)) updateSent = true;
          if (updateSent && !commitReplyDropRequested && statement.sql[0] === 'commit') {
            commitReplyDropRequested = true;
            return 'drop-commit-reply';
          }
        }
      );
    });
  }
);
