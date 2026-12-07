import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import postgres from 'postgres';

import { insert, rejected, row, START, uid } from './sponsor-test-fixture';
import { insertCompleteList } from './wp09-import-actions.fixture';
import {
  adminOf,
  asPrincipal,
  insertRecord,
  staffOf,
  wp09FileFixture,
} from './wp09-import.fixture';

const withWp09Fixture = wp09FileFixture(after);

test('WP-09 years for the same signed agreement exclude overlap and allow adjacent windows', async t => {
  await withWp09Fixture(t, async ({ db, a, home }) => {
    const term = row(a, 'sponsor_terms', true);
    await insert(db, 'sponsor_terms', term);
    const year = {
      ...home.sponsor_contract_years,
      id: uid(),
      term_id: term.id,
      starts_on: '2041-01-01',
      ends_before: '2042-01-01',
      verified_at: START,
    };
    await asPrincipal(db, adminOf(a), async tx => {
      await rejected(
        tx,
        sp =>
          insertRecord(sp, 'sponsor_contract_years', {
            ...year,
            starts_on: '2040-12-31',
          }),
        '23P01',
        'sponsor_contract_years_agreement_window_excl'
      );
      await insertRecord(tx, 'sponsor_contract_years', year);
    });
  });
});

test('WP-09 concurrent list commits contend for the same annual slot', async t => {
  await withWp09Fixture(t, async ({ db, a, home }) => {
    let ready = 0;
    let release = () => {};
    const bothStarted = new Promise<void>(resolve => {
      release = resolve;
    });
    // Two submissions each reserve slot 1 for their only row; one commit wins.
    const results = await Promise.allSettled(
      [0, 1].map(() =>
        asPrincipal(db, staffOf(a), async tx => {
          ready += 1;
          if (ready === 2) release();
          await bothStarted;
          await insertCompleteList(tx, home, [1]);
        }).catch((error: unknown) => {
          release();
          throw error;
        })
      )
    );
    const refused = results.filter(result => result.status === 'rejected');
    assert.equal(refused.length, 1);
    const error: unknown = refused[0].reason;
    assert.ok(error instanceof postgres.PostgresError);
    assert.equal(error.code, '23505');
    assert.equal(error.constraint_name, 'sponsor_contract_year_seats_slot_uq');
    await asPrincipal(db, staffOf(a), async tx => {
      const occupied = await tx`select slot from sponsor_contract_year_seats order by slot`;
      assert.deepEqual([...occupied], [{ slot: 1 }, { slot: 2 }]);
    });
  });
});

test('WP-09 fills a signed 500-seat year and rolls back the entire crossing list', async t => {
  await withWp09Fixture(t, async ({ db, a, home }) => {
    const yearId = home.sponsor_contract_years.id;
    const fullYear = {
      ...home,
      sponsor_contract_year_seats: { ...home.sponsor_contract_year_seats, year_current_limit: 500 },
    };
    await asPrincipal(db, adminOf(a), async tx => {
      await tx`update sponsor_contract_years set current_limit = 500 where id = ${yearId}`;
      await rejected(
        tx,
        sp => sp`update sponsor_contract_years set current_limit = 501 where id = ${yearId}`,
        '23514',
        'sponsor_contract_years_limit_ck'
      );
    });
    await asPrincipal(db, staffOf(a), async tx => {
      // The fixture already occupies slot 2. These 499 unique synthetic identities fill the year.
      const remaining = Array.from({ length: 500 }, (_, index) => index + 1).filter(
        slot => slot !== 2
      );
      await insertCompleteList(tx, fullYear, remaining);
    });
    const census = () =>
      asPrincipal(db, staffOf(a), async tx => {
        const [counts] = await tx`
        select
          (select count(*)::int from sponsor_contract_year_seats where contract_year_id = ${yearId}) as seats,
          (select count(*)::int from membership_import_rows where contract_year_id = ${yearId}) as rows,
          (select count(*)::int from membership_import_lists where contract_year_id = ${yearId}) as lists
      `;
        return counts;
      });
    assert.deepEqual(await census(), { seats: 500, rows: 500, lists: 2 });
    await asPrincipal(db, staffOf(a), async tx => {
      await rejected(
        tx,
        sp => insertCompleteList(sp, fullYear, [501]),
        '23514',
        'sponsor_contract_year_seats_slot_ck'
      );
    });
    // The list and row were inserted before the failing seat. Neither survived the savepoint.
    assert.deepEqual(await census(), { seats: 500, rows: 500, lists: 2 });
  });
});
