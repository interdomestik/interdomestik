import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  auditValues: vi.fn(),
  selectRows: [] as unknown[][],
  transaction: vi.fn(),
  where: vi.fn(),
  update: vi.fn(),
  updateRows: [] as unknown[][],
}));

vi.mock('@interdomestik/database', async importOriginal => {
  const actual = await importOriginal<typeof import('@interdomestik/database')>();
  return { ...actual, withTenantContext: h.transaction };
});

import { acknowledgeInformationRequestEvidence } from './information-request-evidence';

const input = {
  claimId: 'claim-1',
  requestId: '12345678-1234-4234-8234-123456789012',
  documentId: 'document-1',
};
const staffSession = { user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-1' } };
const authority = mintTestTenantAuthority('tenant-1');
const acknowledgedAt = new Date('2026-09-17T10:00:00.000Z');

function query(rows: unknown[]) {
  const chain: Record<string, unknown> = {
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(rows).then(resolve),
  };
  for (const name of ['from', 'for', 'limit']) chain[name] = () => chain;
  chain.where = (predicate: unknown) => {
    h.where(predicate);
    return chain;
  };
  return chain;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.selectRows = [[{ staffId: 'staff-1' }], [{ status: 'open' }]];
  h.updateRows = [[{ acknowledgedAt }]];
  h.transaction.mockImplementation((_context, run) =>
    run({
      select: () => query(h.selectRows.shift() ?? []),
      update: h.update,
      insert: () => ({ values: h.auditValues }),
    })
  );
  h.update.mockImplementation(() => ({
    set: () => ({
      where: () => ({ returning: () => query(h.updateRows.shift() ?? []) }),
    }),
  }));
  h.auditValues.mockResolvedValue(undefined);
});

describe('information request evidence acknowledgement', () => {
  it.each([
    null,
    { user: { ...staffSession.user, role: 'member' } },
    { user: { ...staffSession.user, role: 'branch_manager' } },
  ])('denies unauthorized actors before database access', async session => {
    await expect(acknowledgeInformationRequestEvidence(session, authority, input)).resolves.toEqual(
      {
        success: false,
        error: 'access_denied',
      }
    );
    expect(h.transaction).not.toHaveBeenCalled();
  });

  it('records acknowledgement and a durable audit row for the assigned staff member', async () => {
    await expect(
      acknowledgeInformationRequestEvidence(staffSession, authority, input)
    ).resolves.toEqual({
      success: true,
      acknowledgedAt: acknowledgedAt.toISOString(),
    });
    expect(h.auditValues).toHaveBeenCalledOnce();
    expect(h.auditValues).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'claim_information_request.evidence_acknowledged',
        actorId: 'staff-1',
        actorRole: 'staff',
        entityId: input.requestId,
        metadata: { documentId: input.documentId },
        tenantId: 'tenant-1',
      })
    );
  });

  it('returns the original timestamp on retry without adding another audit row', async () => {
    h.updateRows = [[]];
    h.selectRows = [[{ staffId: 'staff-1' }], [{ status: 'open' }], [{ acknowledgedAt }]];

    await expect(
      acknowledgeInformationRequestEvidence(staffSession, authority, input)
    ).resolves.toEqual({
      success: true,
      acknowledgedAt: acknowledgedAt.toISOString(),
    });
    expect(h.auditValues).not.toHaveBeenCalled();
  });

  it('denies a staff member who is not the current assignee', async () => {
    h.selectRows = [[{ staffId: 'staff-2' }]];

    await expect(
      acknowledgeInformationRequestEvidence(staffSession, authority, input)
    ).resolves.toEqual({
      success: false,
      error: 'access_denied',
    });
    expect(h.update).not.toHaveBeenCalled();
    expect(h.auditValues).not.toHaveBeenCalled();
  });

  it('scopes the claim lock to the active authority and denies a missing row', async () => {
    const accessAuthority = mintTestTenantAuthority('active-tenant');
    h.selectRows = [[]];

    await expect(
      acknowledgeInformationRequestEvidence(staffSession, accessAuthority, input)
    ).resolves.toEqual({
      success: false,
      error: 'access_denied',
    });
    expect(h.where).toHaveBeenCalledOnce();
    expect(new PgDialect().sqlToQuery(h.where.mock.calls[0][0])).toMatchObject({
      sql: '("claim"."tenant_id" = $1 and "claim"."id" = $2)',
      params: ['active-tenant', input.claimId],
    });
    expect(h.update).not.toHaveBeenCalled();
    expect(h.auditValues).not.toHaveBeenCalled();
  });

  it('refuses caller-provided staff identity before checking the claim', async () => {
    await expect(
      acknowledgeInformationRequestEvidence(staffSession, authority, {
        ...input,
        staffId: 'staff-2',
      })
    ).resolves.toEqual({ success: false, error: 'invalid_input' });
    expect(h.transaction).not.toHaveBeenCalled();
    expect(h.update).not.toHaveBeenCalled();
    expect(h.auditValues).not.toHaveBeenCalled();
  });

  it('reports a conflict when the evidence association no longer exists', async () => {
    h.updateRows = [[]];
    h.selectRows = [[{ staffId: 'staff-1' }], [{ status: 'open' }], []];

    await expect(
      acknowledgeInformationRequestEvidence(staffSession, authority, input)
    ).resolves.toEqual({
      success: false,
      error: 'conflict',
    });
    expect(h.auditValues).not.toHaveBeenCalled();
  });

  it('does not acknowledge new evidence after the request was fulfilled', async () => {
    h.selectRows = [[{ staffId: 'staff-1' }], [{ status: 'fulfilled' }]];
    await expect(
      acknowledgeInformationRequestEvidence(staffSession, authority, input)
    ).resolves.toEqual({
      success: false,
      error: 'conflict',
    });
    expect(h.auditValues).not.toHaveBeenCalled();
  });
});

it('denies a missing authority before any transaction', async () => {
  await expect(acknowledgeInformationRequestEvidence(staffSession, null, input)).resolves.toEqual({
    success: false,
    error: 'access_denied',
  });
  expect(h.transaction).not.toHaveBeenCalled();
});

it('runs and stamps the audit row under the session authority', async () => {
  const other = mintTestTenantAuthority('tenant-access');
  const result = await acknowledgeInformationRequestEvidence(staffSession, other, input);
  expect(result.success).toBe(true);
  expect(h.transaction.mock.calls[0][0]).toBe(other);
  expect(h.auditValues).toHaveBeenCalledWith(
    expect.objectContaining({ tenantId: 'tenant-access' })
  );
});
