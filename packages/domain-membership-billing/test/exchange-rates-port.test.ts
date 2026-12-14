import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';

import {
  rateInput,
  restricted,
  scratchServerMissing,
  withExchangeRateFixture,
  type RateRow,
} from '../../database/test/exchange-rates.fixture';

import { proveExchangeRateAuthorization } from './exchange-rates-authorization.proof';
import {
  createExchangeRatePortFixture,
  type ExchangeRatePortFixture,
} from './exchange-rates-port.fixture';

test('WP-07 exchange rate port on a journal-built database under the restricted role', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withExchangeRateFixture(async fixture => {
    await provePublications(t, await createExchangeRatePortFixture(fixture));
  });
});

async function provePublications(t: TestContext, fixture: ExchangeRatePortFixture) {
  const {
    admin,
    port,
    tenantId,
    otherTenant,
    actor,
    session,
    authority,
    scheduled,
    publish,
    bookRows,
  } = fixture;
  await t.test('refuses publication until the tenant is provisioned with a book', async () => {
    const input = rateInput('2026-01-07');
    assert.deepEqual(await publish(input), { ok: false, code: 'not_found' });
    const { noEntity, withoutBook, createEntity } = fixture;
    assert.deepEqual(
      await port.recordExchangeRate(
        session('tenant_admin', noEntity, noEntity, withoutBook.id),
        input,
        withoutBook
      ),
      { ok: false, code: 'not_found' }
    );
    assert.equal((await bookRows(noEntity)).length, 0);
    await createEntity(admin, tenantId);
    await createEntity(admin, otherTenant);
  });
  const [book] = await bookRows(tenantId);
  assert.ok(book);

  await proveExchangeRateAuthorization(t, fixture);

  await t.test(
    'staff can publish and correct a rate with the migration runtime grants',
    async () => {
      const input = rateInput('2099-11-11');
      const publication = await publish(input);
      assert.ok(publication.ok);
      const correction = await publish({
        ...input,
        rate: '61.75',
        correctsRateId: publication.rate.id,
        correctionReason: 'Corrected bulletin',
      });
      assert.ok(correction.ok);
      assert.equal(correction.rate.revision, 2);
      assert.equal(correction.rate.correctsRateId, publication.rate.id);
    }
  );

  await t.test(
    'staff and scheduled publications commit with their intended actor and effective day',
    async () => {
      const staff = await publish(rateInput('2099-12-23'));
      const job = await scheduled({ data: { ...rateInput('2100-01-13'), tenantId } });
      assert.ok(staff.ok && job.ok);
      const visible = await restricted(admin, tenantId, async tx => [
        ...(await tx<RateRow[]>`
    select id, caller_kind, stored_by, effective_on::text, week_starts_on::text, revision, corrects_rate_id
    from exchange_rates where id in (${staff.rate.id}, ${job.rate.id}) order by effective_on`),
      ]);
      assert.deepEqual(
        visible.map(row => [row.caller_kind, row.stored_by, row.effective_on, row.revision]),
        [
          ['staff', actor.id, '2099-12-23', 1],
          ['inngest', null, '2100-01-13', 1],
        ]
      );
    }
  );

  await t.test(
    'successive weeks take effect on their actual Skopje dates at local midnight',
    async () => {
      const first = await publish(rateInput('2100-02-03'));
      const second = await scheduled({ data: { ...rateInput('2100-02-10'), tenantId } });
      assert.ok(first.ok && second.ok);
      const at = (instant: string) => port.getExchangeRateInForce(authority, new Date(instant));
      assert.deepEqual(await at('1900-01-01T00:00:00.000Z'), {
        ok: false,
        code: 'rate_unavailable',
      });
      assert.deepEqual(await at('2100-02-02T23:00:00.000Z'), first);
      assert.deepEqual(await at('2100-02-09T22:59:59.999Z'), first);
      assert.deepEqual(await at('2100-02-09T23:00:00.000Z'), second);
    }
  );
}
