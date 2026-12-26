import {
  claimResponseRequests,
  supportHandoffFirstResponses,
} from '@interdomestik/database/schema';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { withTenantAuthority, resolveClaimStatusActor } = vi.hoisted(() => ({
  withTenantAuthority: vi.fn(),
  resolveClaimStatusActor: vi.fn(),
}));

vi.mock('@interdomestik/database/tenant-authority-context', () => ({ withTenantAuthority }));
vi.mock('./status-actor', () => ({ resolveClaimStatusActor }));

import { getServiceLevelReport } from './service-level-report';

const authority = {} as TenantAuthority;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe('getServiceLevelReport', () => {
  it.each([undefined, 'not a date'])('refuses to compute with reporting start %s', async value => {
    vi.stubEnv('SERVICE_LEVEL_REPORTING_START', value);

    await expect(getServiceLevelReport(authority)).resolves.toEqual({
      ok: false,
      code: 'reporting_start_unset',
    });
    expect(withTenantAuthority).not.toHaveBeenCalled();
  });

  it('refuses a staff actor before opening a tenant transaction', async () => {
    vi.stubEnv('SERVICE_LEVEL_REPORTING_START', '2026-11-20T00:00:00Z');
    resolveClaimStatusActor.mockReturnValue({
      kind: 'staff',
      id: 'staff',
      branchId: 'branch',
      tenantId: 'tenant',
    });

    await expect(getServiceLevelReport(authority)).resolves.toEqual({
      ok: false,
      code: 'forbidden_role',
    });
    expect(withTenantAuthority).not.toHaveBeenCalled();
  });

  it('counts submitted claims, member messages and Help Now handoffs separately', async () => {
    vi.stubEnv('SERVICE_LEVEL_REPORTING_START', '2026-11-20T00:00:00Z');
    resolveClaimStatusActor.mockReturnValue({ kind: 'admin', tenantId: 'tenant' });
    const where = vi
      .fn()
      .mockResolvedValueOnce([
        {
          kind: 'claim_submitted',
          requestedAt: new Date('2026-11-20T15:01:00Z'),
          answeredAt: new Date('2026-11-23T15:00:00Z'),
        },
        {
          kind: 'claim_submitted',
          requestedAt: new Date('2026-11-21T14:00:00Z'),
          answeredAt: new Date('2026-11-21T15:00:00Z'),
          pending: true,
        },
        {
          kind: 'member_message',
          requestedAt: new Date('2026-11-20T15:01:00Z'),
          answeredAt: new Date('2026-11-23T15:00:01Z'),
        },
        { kind: 'member_message', requestedAt: new Date('2026-11-19T11:00:00Z'), answeredAt: null },
      ])
      .mockResolvedValueOnce([
        { requestedAt: new Date('2026-11-19T11:00:00Z'), answeredAt: null },
        { requestedAt: new Date('2026-11-20T11:00:00Z'), answeredAt: null },
      ]);
    const leftJoin = vi.fn((_table: unknown, _on: SQL) => ({ where }));
    const select = vi.fn((_fields: Record<string, SQL>) => ({ from: () => ({ where, leftJoin }) }));
    withTenantAuthority.mockImplementation((_, run) => run({ select }));

    await expect(getServiceLevelReport(authority)).resolves.toEqual({
      ok: true,
      reportingStart: '2026-11-20T00:00:00.000Z',
      claims: { beforeReportingStart: 0, onTime: 1, late: 0, unanswered: 1 },
      memberMessages: { beforeReportingStart: 1, onTime: 0, late: 1, unanswered: 0 },
      supportHandoffs: { beforeReportingStart: 1, onTime: 0, late: 0, unanswered: 1 },
    });
    expect(select).toHaveBeenNthCalledWith(1, {
      kind: claimResponseRequests.kind,
      requestedAt: claimResponseRequests.requestedAt,
      answeredAt: claimResponseRequests.answeredAt,
      pending: expect.anything(),
    });
    expect(new PgDialect().sqlToQuery(select.mock.calls[0][0].pending).sql).toBe(
      '"claim_response_requests"."answer_message_id" is null'
    );
    // A handoff without a first-response row stays in the report, as unanswered.
    expect(leftJoin).toHaveBeenCalledOnce();
    const [joined, on] = leftJoin.mock.calls[0];
    expect(joined).toBe(supportHandoffFirstResponses);
    expect(new PgDialect().sqlToQuery(on).sql).toBe(
      '("support_handoff_first_responses"."tenant_id" = "support_handoffs"."tenant_id" and ' +
        '"support_handoff_first_responses"."handoff_id" = "support_handoffs"."id")'
    );
  });
});
