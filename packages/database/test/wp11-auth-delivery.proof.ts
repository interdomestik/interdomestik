import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import type { TenantAuthority } from '../src/tenant-authority';
import type { AuthDeliveryScope } from '../src/tenant-authority-registrar';
import { runSequentially } from './in-order';
import { foreign, home } from './wp11-delivery-outcomes-hold.proof';
import { withOutcomeRuntime } from './wp11-outcome-runtime.proof';

async function proveDeliveryExpiry(t: TestContext, scope: AuthDeliveryScope) {
  const { mintAuthDeliveryAuthority, runAuthDeliveryTransaction } =
    await import('../src/tenant-authority-registrar');
  const { readDeliveryOutcome, reserveDeliveryOutcome } =
    await import('../../domain-communications/src/notification-deliveries/outcomes');
  const binding = { ...scope, id: randomUUID() };
  const identity = { id: binding.id, kind: binding.kind, channel: 'email' } as const;
  const mintedAt = Date.now();
  let now = mintedAt;
  const clock = t.mock.method(Date, 'now', () => now);
  try {
    const authority = mintAuthDeliveryAuthority(binding);
    assert.equal(authority.expiresAtMs, mintedAt + 5 * 60_000);
    await assert.rejects(
      runAuthDeliveryTransaction(authority, binding, async tx => {
        const reserved = await reserveDeliveryOutcome(tx, identity);
        assert.equal(reserved.inserted, true);
        now = mintedAt + 5 * 60_000;
      }),
      /Expired auth delivery authority/u
    );
    await assert.rejects(
      runAuthDeliveryTransaction(authority, binding, () =>
        assert.fail('An expired delivery unexpectedly reached the database')
      ),
      /Expired auth delivery authority/u
    );
  } finally {
    clock.mock.restore();
  }
  const row = await withOutcomeRuntime(binding.tenantId, tx => readDeliveryOutcome(tx, binding.id));
  assert.equal(row, undefined, 'expiry during work must roll back the reservation');
}

export async function proveRestrictedAuthDelivery(t: TestContext) {
  const { mintAuthDeliveryAuthority, runAuthDeliveryTransaction } =
    await import('../src/tenant-authority-registrar');
  const { withTenantAuthority } = await import('../src/tenant-authority-context');
  const { reserveDeliveryOutcome } =
    await import('../../domain-communications/src/notification-deliveries/outcomes');
  const scope = {
    tenantId: home,
    subject: 'member',
    kind: 'password_reset',
    id: randomUUID(),
  } as const;
  const authority = mintAuthDeliveryAuthority(scope);
  assert.ok(Object.isFrozen(authority));
  for (const kind of ['activation', 'password_reset'] as const) {
    for (const subject of [null, '']) {
      assert.throws(
        () => Reflect.apply(mintAuthDeliveryAuthority, undefined, [{ ...scope, kind, subject }]),
        /delivery subject/u
      );
    }
  }
  const accountless = { ...scope, kind: 'sign_in_code', subject: null } as const;
  assert.ok(Object.isFrozen(mintAuthDeliveryAuthority(accountless)));
  const mustNotRun = () => assert.fail('Restricted delivery unexpectedly reached the database');
  const mismatches = [
    { ...scope, tenantId: foreign },
    { ...scope, subject: 'other-member' },
    { ...scope, kind: 'activation' } as const,
    { ...scope, id: randomUUID() },
  ];
  await runSequentially(mismatches, binding =>
    assert.rejects(runAuthDeliveryTransaction(authority, binding, mustNotRun), /binding/u)
  );
  await assert.rejects(
    runAuthDeliveryTransaction({ ...authority }, scope, mustNotRun),
    /authority/u
  );
  await assert.rejects(
    withTenantAuthority(authority as unknown as TenantAuthority, mustNotRun),
    /authority/u
  );
  await proveDeliveryExpiry(t, scope);

  const identity = { id: scope.id, kind: scope.kind, channel: 'email' } as const;
  await withOutcomeRuntime(home, tx => reserveDeliveryOutcome(tx, identity));
  const duplicate = await runAuthDeliveryTransaction(authority, scope, tx =>
    reserveDeliveryOutcome(tx, identity)
  );
  assert.equal(duplicate.inserted, false);
  assert.equal(duplicate.outcome.attempts, 0);

  const { deliverAuthMail } = await import('../../domain-communications/src/auth-delivery');
  const log = t.mock.method(console, 'error', () => {});
  try {
    const result = await deliverAuthMail({
      scope: { ...scope, kind: 'activation' },
      email: 'member@example.test',
      expiresAt: Date.now() + 60_000,
      render: () => assert.fail('A conflicting reservation must stop before rendering'),
    });
    assert.equal(result, 'failed');
    assert.deepEqual(
      log.mock.calls.map(call => call.arguments),
      [['Auth mail delivery incident', { kind: 'activation', reason: 'reservation_failed' }]]
    );
  } finally {
    log.mock.restore();
  }
}
