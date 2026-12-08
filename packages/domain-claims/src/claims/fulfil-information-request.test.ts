import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  expectScopedClaimLockDenial,
  mockInformationRequestQuery,
} from './information-request.test-support';

const h = vi.hoisted(() => ({
  rows: [] as unknown[][],
  audit: vi.fn(),
  update: vi.fn(),
  transaction: vi.fn(),
  where: vi.fn(),
}));
vi.mock('@interdomestik/database', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database')>()),
  withTenantContext: h.transaction,
}));

import { fulfilInformationRequest } from './fulfil-information-request';

const requestId = '12345678-1234-4234-8234-123456789012';
const input = { claimId: 'claim-1', requestId, documentId: 'document-1', reviewed: true };
const session = { user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-1' } };
const authority = mintTestTenantAuthority('tenant-1');
const fulfilledAt = new Date('2026-09-29T10:00:00.000Z');

const query = (rows: unknown[]) =>
  mockInformationRequestQuery(rows, ['from', 'for', 'returning'], h.where);

beforeEach(() => {
  vi.clearAllMocks();
  h.rows = [
    [{ staffId: 'staff-1' }],
    [{ status: 'open', fulfilledAt: null, fulfilledDocumentId: null }],
    [{ acknowledgedAt: fulfilledAt }],
  ];
  h.update.mockImplementation(() => ({
    set: () => ({ where: () => ({ returning: () => query([{ fulfilledAt }]) }) }),
  }));
  h.audit.mockResolvedValue(undefined);
  h.transaction.mockImplementation((_context, run) =>
    run({
      select: () => query(h.rows.shift() ?? []),
      update: h.update,
      insert: () => ({ values: h.audit }),
    })
  );
});

it.each([
  null,
  { user: { ...session.user, role: 'member' } },
  { user: { ...session.user, role: 'branch_manager' } },
])('denies non-staff before database access', async actor => {
  await expect(fulfilInformationRequest(actor, authority, input)).resolves.toEqual({
    success: false,
    error: 'access_denied',
  });
  expect(h.transaction).not.toHaveBeenCalled();
});

it.each([
  { reviewed: false },
  { requestId: 'invalid' },
  { documentId: '' },
  { responsibleStaffId: 'someone-else' },
])('rejects invalid or injected input %j', async change => {
  await expect(
    fulfilInformationRequest(session, authority, { ...input, ...change })
  ).resolves.toEqual({
    success: false,
    error: 'invalid_input',
  });
  expect(h.transaction).not.toHaveBeenCalled();
});

it('requires the current assigned staff owner', async () => {
  h.rows = [[{ staffId: 'staff-2' }]];
  await expect(fulfilInformationRequest(session, authority, input)).resolves.toEqual({
    success: false,
    error: 'access_denied',
  });
  expect(h.update).not.toHaveBeenCalled();
});

it('scopes the claim lock to the active authority and denies a missing row', async () => {
  h.rows = [[]];
  await expectScopedClaimLockDenial({
    claimId: input.claimId,
    run: accessAuthority => fulfilInformationRequest(session, accessAuthority, input),
    where: h.where,
    writeEffects: [h.update, h.audit],
  });
});

it('rejects a request without acknowledged exact linked evidence', async () => {
  h.rows[2] = [{ acknowledgedAt: null }];
  await expect(fulfilInformationRequest(session, authority, input)).resolves.toEqual({
    success: false,
    error: 'conflict',
  });
  expect(h.update).not.toHaveBeenCalled();
});

it('writes one fulfilment event and replays the same document without writing again', async () => {
  await expect(fulfilInformationRequest(session, authority, input)).resolves.toEqual({
    success: true,
    fulfilledAt: fulfilledAt.toISOString(),
  });
  expect(h.audit).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'claim_information_request.fulfilled',
      actorId: 'staff-1',
      tenantId: 'tenant-1',
      metadata: { documentId: 'document-1' },
    })
  );

  h.rows = [
    [{ staffId: 'staff-1' }],
    [{ status: 'fulfilled', fulfilledAt, fulfilledDocumentId: 'document-1' }],
  ];
  h.audit.mockClear();
  h.update.mockClear();
  await expect(fulfilInformationRequest(session, authority, input)).resolves.toEqual({
    success: true,
    fulfilledAt: fulfilledAt.toISOString(),
  });
  expect(h.update).not.toHaveBeenCalled();
  expect(h.audit).not.toHaveBeenCalled();
});

it('rejects a retry targeting a different document', async () => {
  h.rows = [
    [{ staffId: 'staff-1' }],
    [{ status: 'fulfilled', fulfilledAt, fulfilledDocumentId: 'document-2' }],
  ];
  await expect(fulfilInformationRequest(session, authority, input)).resolves.toEqual({
    success: false,
    error: 'conflict',
  });
  expect(h.update).not.toHaveBeenCalled();
});

it('denies a missing authority before any transaction', async () => {
  await expect(fulfilInformationRequest(session, null, input)).resolves.toEqual({
    success: false,
    error: 'access_denied',
  });
  expect(h.transaction).not.toHaveBeenCalled();
});

it('runs and stamps the audit row under the session authority', async () => {
  const other = mintTestTenantAuthority('tenant-access');
  const result = await fulfilInformationRequest(session, other, input);
  expect(result.success).toBe(true);
  expect(h.transaction.mock.calls[0][0]).toBe(other);
  expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'tenant-access' }));
});
