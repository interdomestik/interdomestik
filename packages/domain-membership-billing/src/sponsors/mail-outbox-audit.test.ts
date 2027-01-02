import { readFileSync } from 'node:fs';
import { sponsorMailOutbox } from '@interdomestik/database';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { describe, expect, it, vi } from 'vitest';

import { SPONSOR_SYSTEM_ACTOR } from './audit';
import { auditTransaction, expectAudits } from './audit-test-support';
import {
  claimDueMail,
  deferMail,
  finishMail,
  markDispatching,
  type MailFinish,
} from './mail-outbox';

vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: vi.fn(),
}));
vi.mock('@interdomestik/database/tenant-authority', async importOriginal => {
  const actual = await importOriginal<typeof import('@interdomestik/database/tenant-authority')>();
  return {
    ...actual,
    readTenantAuthority: (value: Parameters<typeof actual.readTenantAuthority>[0]) => ({
      ...actual.readTenantAuthority(value),
      purpose: 'scheduled-work',
    }),
  };
});
const authority = mintTestTenantAuthority('tenant');
const now = new Date('2027-01-01');
const lease = { id: 'mail', leaseUntil: now.toISOString() };
function use(db: ReturnType<typeof auditTransaction>): void {
  vi.mocked(withTenantAuthority).mockImplementation(async (_authority, fn) => fn(db.tx));
}
const mail = {
  id: 'mail',
  attempts: 8,
  kind: 'activation',
  name: 'Private Name',
  email: 'private@example.com',
  content: 'Private Content',
};

it('writes only states allowed by the two 0135 sponsor mail CHECKs', async () => {
  const migration = readFileSync(
    new URL('../../../database/drizzle/0135_wp11_sponsor_mail_outcomes.sql', import.meta.url),
    'utf8'
  );
  const legacy = migration.match(/WHERE state NOT IN \(([^)]+)\)/u)?.[1];
  const terminal = migration.match(
    /ADD CONSTRAINT sponsor_mail_outbox_terminal_check\s+CHECK \(\(state IN \(([^)]+)\)\) = \(terminal_at IS NOT NULL\)\)/u
  )?.[1];
  const dispatching = migration.match(
    /ADD CONSTRAINT sponsor_mail_outbox_dispatching_check\s+CHECK \(state <> '([^']+)' OR \(lease_until IS NOT NULL AND last_error_code IS NULL\)\)/u
  )?.[1];
  if (!legacy || !terminal || !dispatching) throw new Error('Expected both 0135 outbox CHECKs');
  const stateList = (list: string) => [...list.matchAll(/'([^']+)'/gu)].map(([, state]) => state);

  const claim = auditTransaction({
    selects: [[{ id: 'exhausted' }, { id: lease.id }]],
    updated: [[{ id: 'exhausted', kind: 'activation' }], [lease]],
  });
  use(claim);
  await claimDueMail(authority, 2);
  const transition = auditTransaction({ updated: [[lease], [lease]] });
  await markDispatching(transition.tx, 'tenant', lease);
  await deferMail(transition.tx, 'tenant', lease);

  const outcomes = [
    { state: 'sent' },
    { state: 'skipped', reason: 'entry_revoked' },
    { state: 'unconfirmed' },
    { state: 'error', code: 'smtp_pre_acceptance', retryable: true },
    { state: 'error', code: 'resend_rejected', retryable: false },
  ] satisfies MailFinish[];
  const finish = auditTransaction({
    selects: outcomes.map(() => [{ ...mail, attempts: 7 }]),
    updated: outcomes.map(() => [{ id: lease.id, kind: 'activation' }]),
  });
  use(finish);
  for (const outcome of outcomes) await finishMail(authority, lease, 'dispatching', outcome);

  const writes = [...claim.writes, ...transition.writes, ...finish.writes]
    .filter(write => write.table === sponsorMailOutbox)
    .flatMap<Record<string, unknown>>(({ values }) => (Array.isArray(values) ? values : [values]));
  const terminalStates = stateList(terminal);
  expect(new Set(writes.map(write => write.state))).toEqual(
    new Set([...stateList(legacy), ...terminalStates, dispatching])
  );
  for (const write of writes) {
    expect(write.terminalAt != null).toBe(terminalStates.includes(String(write.state)));
  }
  const marker = writes.find(write => write.state === dispatching);
  expect(marker).toBeDefined();
  expect({ ...lease, ...marker }).toMatchObject({
    leaseUntil: lease.leaseUntil,
    lastErrorCode: null,
  });
});

describe('mail failure audit', () => {
  it.each(['smtp_pre_acceptance', 'resend_rejected', 'facts_unavailable'] as const)(
    'records terminal %s with only kind and code',
    async code => {
      const db = auditTransaction({
        selects: [[mail]],
        updated: [[{ id: 'mail', kind: 'activation' }]],
      });
      use(db);
      expect(
        await finishMail(authority, lease, 'dispatching', { state: 'error', code, retryable: true })
      ).toBe('failed');
      expect(db.writes[0]?.table).toBe(sponsorMailOutbox);
      expect(db.writes[0]?.values).toMatchObject({ lastErrorCode: code });
      expectAudits(
        db,
        [
          {
            action: 'sponsor_mail.failed',
            entityType: 'sponsor_mail',
            entityId: 'mail',
            ...SPONSOR_SYSTEM_ACTOR,
            metadata: { kind: 'activation', code },
          },
        ],
        ['Private Name', 'Private Content']
      );
    }
  );
  it.each([
    { state: 'sent' },
    { state: 'skipped', reason: 'entry_revoked' },
    { state: 'error', code: 'smtp_pre_acceptance', retryable: true },
  ] satisfies MailFinish[])('does not audit non-failed finish %j', async result => {
    const db = auditTransaction({
      selects: [[{ ...mail, attempts: 7 }]],
      updated: [[{ id: 'mail', kind: 'activation' }]],
    });
    use(db);
    expect(await finishMail(authority, lease, 'dispatching', result)).not.toBe('failed');
    expectAudits(db, []);
  });
  it.each([true, false])('omits failure when the lease is lost (row present=%s)', async present => {
    const db = auditTransaction({ selects: [present ? [mail] : []], updated: [[]] });
    use(db);
    expect(
      await finishMail(authority, lease, 'dispatching', {
        state: 'error',
        code: 'smtp_pre_acceptance',
        retryable: true,
      })
    ).toBe('lease_lost');
    expectAudits(db, []);
  });
});
