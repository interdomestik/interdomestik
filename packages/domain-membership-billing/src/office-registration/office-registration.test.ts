import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  closed: Symbol('closed'),
  execute: vi.fn(),
  receipt: vi.fn(),
  binding: vi.fn(),
  preview: vi.fn(),
}));
vi.mock('@interdomestik/database', () => ({
  officeRegistrationClosed: db.closed,
  executeOfficeRegistration: db.execute,
  readOfficeRegistrationReceipt: db.receipt,
  readOfficeRegistrationBindingRow: db.binding,
  previewOfficeRegistrationRow: db.preview,
  officeRegistrationSqlState: (error: unknown) =>
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : undefined,
}));

import {
  officeBindingFromRow,
  previewOfficeRegistration,
  readOfficeRegistrationEligibility,
  writeOfficeRegistration,
} from '.';

const actor = { id: 'office-recorder', sessionId: 'office-session', homeTenantId: 'tenant-mk' };
const authority = () =>
  mintTestTenantAuthority('tenant-mk', { userId: actor.id, role: 'staff', purpose: 'session' });
const registrationId = '00000000-0000-4000-8000-000000000128';
const request = { registrationId, expectedRevision: 0 };
const row = {
  periodId: '00000000-0000-4000-8000-000000000001',
  tenantId: 'tenant-mk',
  legalEntityId: 'entity-mk',
  memberUserId: 'member-1',
  startsOn: '2026-12-16',
  endsBefore: '2027-02-01',
  importRowId: 'row-1',
  listId: 'list-1',
  origin: 'prior_paid_individual',
  listDigest: 'c'.repeat(64),
  evidenceRef: `receipt:${'d'.repeat(64)}`,
  sourcePaidThrough: '2027-01-31',
  listApproved: true,
  latestJournalEvent: 'approved',
  memberVerified: true,
  evidenceVerified: true,
  sourceAvailable: true,
};

describe('office registration commands', () => {
  beforeEach(() => vi.resetAllMocks());

  it('refuses a non-session or foreign-principal authority before the database', async () => {
    const delegated = mintTestTenantAuthority('tenant-mk', { userId: actor.id, purpose: 'test' });
    const other = mintTestTenantAuthority('tenant-mk', { userId: 'someone', purpose: 'session' });
    for (const candidate of [delegated, other]) {
      await expect(
        writeOfficeRegistration(candidate, actor, crypto.randomUUID(), 'submit', request)
      ).resolves.toEqual({ outcome: 'denied' });
    }
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('refuses an operator whose home tenant is not the access tenant, and sends that tenant', async () => {
    await expect(
      writeOfficeRegistration(
        authority(),
        { ...actor, homeTenantId: 'tenant-ks' },
        crypto.randomUUID(),
        'submit',
        request
      )
    ).resolves.toEqual({ outcome: 'denied' });
    expect(db.execute).not.toHaveBeenCalled();
    db.execute.mockResolvedValue({ outcome: 'replayed', registrationId });
    await writeOfficeRegistration(authority(), actor, crypto.randomUUID(), 'submit', request);
    expect(db.execute.mock.calls[0]?.[0]).toEqual({
      id: actor.id,
      sessionId: actor.sessionId,
      tenantId: 'tenant-mk',
    });
  });

  it.each([
    ['PO101', 'closed'],
    ['PO103', 'denied'],
    ['PO105', 'conflict'],
    ['PO106', 'identity_review'],
    ['PK103', 'denied'],
  ])('maps %s to %s without reconciliation', async (code, outcome) => {
    db.execute.mockRejectedValue({ code });
    await expect(
      writeOfficeRegistration(authority(), actor, crypto.randomUUID(), 'submit', request)
    ).resolves.toEqual({ outcome });
    expect(db.receipt).not.toHaveBeenCalled();
  });

  it('rethrows an unclassified unique violation unchanged, without a receipt lookup', async () => {
    const unrelated = Object.assign(new Error('unrelated'), { code: '23505' });
    db.execute.mockRejectedValue(unrelated);
    await expect(
      writeOfficeRegistration(authority(), actor, crypto.randomUUID(), 'submit', request)
    ).rejects.toBe(unrelated);
    expect(db.execute).toHaveBeenCalledTimes(1);
    expect(db.receipt).not.toHaveBeenCalled();
  });

  it('normalizes the mailbox and name in the command, not the caller', async () => {
    db.execute.mockResolvedValue({ outcome: 'replayed', registrationId });
    await writeOfficeRegistration(authority(), actor, crypto.randomUUID(), 'submit', {
      ...request,
      memberName: ' Synthetic Member ',
      memberEmail: ' Synthetic.Member@Example.INVALID ',
    });
    expect(db.execute.mock.calls[0]?.[3]).toMatchObject({
      memberName: 'Synthetic Member',
      memberEmail: 'synthetic.member@example.invalid',
    });
  });

  it('retries one serialization rollback with the same key', async () => {
    const key = crypto.randomUUID();
    db.execute.mockRejectedValueOnce({ code: '40001' }).mockResolvedValueOnce({
      outcome: 'applied',
      registrationId,
      state: 'pending',
      revision: 1,
    });
    await expect(
      writeOfficeRegistration(authority(), actor, key, 'submit', request)
    ).resolves.toEqual({ outcome: 'applied', registrationId, state: 'pending', revision: 1 });
    expect(db.execute.mock.calls.map(call => call[1])).toEqual([key, key]);
  });

  it('settles an unknown commit only from the matching receipt', async () => {
    db.execute.mockRejectedValue({ code: '08006' });
    db.receipt.mockResolvedValueOnce(true).mockResolvedValueOnce(null);
    await expect(
      writeOfficeRegistration(authority(), actor, crypto.randomUUID(), 'submit', request)
    ).resolves.toEqual({ outcome: 'replayed', registrationId });
    await expect(
      writeOfficeRegistration(authority(), actor, crypto.randomUUID(), 'submit', request)
    ).resolves.toEqual({ outcome: 'inconclusive' });
    expect(db.execute).toHaveBeenCalledTimes(2);
  });

  it('rejects an unrecognized database result', async () => {
    db.execute.mockResolvedValue({ outcome: 'applied', registrationId, state: 'restored' });
    await expect(
      writeOfficeRegistration(authority(), actor, crypto.randomUUID(), 'submit', request)
    ).rejects.toThrow(/unrecognized/u);
  });
});

describe('office registration eligibility binding', () => {
  beforeEach(() => vi.resetAllMocks());

  it('feeds committed facts to the existing predicate', async () => {
    db.binding.mockResolvedValue(row);
    await expect(
      readOfficeRegistrationEligibility(authority(), actor, registrationId, '2027-01-31')
    ).resolves.toMatchObject({ ok: true, eligible: { kind: 'imported', memberId: 'member-1' } });
    await expect(
      readOfficeRegistrationEligibility(authority(), actor, registrationId, '2027-02-01')
    ).resolves.toMatchObject({ ok: true, eligible: null });
  });

  it.each([
    ['a revoked journal', { latestJournalEvent: 'revoked' }],
    ['an unverified proof', { evidenceVerified: false }],
    ['an unfulfilled row', { sourceAvailable: false }],
    ['a period that does not end after the source date', { endsBefore: '2027-01-31' }],
  ])('denies %s', async (_label, change) => {
    db.binding.mockResolvedValue({ ...row, ...change });
    await expect(
      readOfficeRegistrationEligibility(authority(), actor, registrationId, '2026-12-20')
    ).resolves.toMatchObject({ ok: true, eligible: null });
  });

  it.each([
    ['PO101', 'closed'],
    ['PO103', 'denied'],
  ])('maps %s to %s in the binding and the preview', async (code, outcome) => {
    db.binding.mockRejectedValue({ code });
    db.preview.mockRejectedValue({ code });
    await expect(
      readOfficeRegistrationEligibility(authority(), actor, registrationId, '2026-12-20')
    ).resolves.toEqual({ ok: false, code: outcome });
    await expect(previewOfficeRegistration(authority(), actor, request)).resolves.toEqual({
      outcome,
    });
  });

  it('refuses an unknown field and maps an unregistered registration to no binding', () => {
    expect(() => officeBindingFromRow({ ...row, extra: true })).toThrow(/unrecognized/u);
    expect(officeBindingFromRow(null)).toBeNull();
  });
});
