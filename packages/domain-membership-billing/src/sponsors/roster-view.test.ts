import { describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { TenantTransaction } from '@interdomestik/database';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';

vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: vi.fn(() => {
    throw new Error('no database access expected');
  }),
}));
vi.mock('@interdomestik/database/tenant-authority', () => ({
  readTenantAuthority: () => ({ tenantId: 'tenant_ks' }),
}));
vi.mock('../sponsor-coverage/resolve', () => ({ readCoverageEntries: vi.fn() }));

import { readCoverageEntries } from '../sponsor-coverage/resolve';
import type { SponsorActor } from './access';
import { listSponsorsForActor, readSponsorRoster } from './roster-view';

const actor = (role: string, over: Partial<SponsorActor> = {}): SponsorActor => ({
  userId: 'usr_1',
  role,
  branchId: null,
  agentTier: null,
  ...over,
});

const sponsor = {
  id: 'sponsor-1',
  legalName: 'Example Sponsor',
  branchId: 'branch-1',
  ownerAgentId: 'agent-1',
};
const notFound = { ok: false, error: 'not_found' };

function rosterReads(sponsorRows: (typeof sponsor)[], rosterRows: { userId: string }[] = []) {
  const findSponsor = vi.fn().mockResolvedValue(sponsorRows);
  const findRoster = vi.fn().mockResolvedValue(rosterRows);
  const select = vi
    .fn()
    .mockReturnValueOnce({
      from: () => ({ innerJoin: () => ({ leftJoin: () => ({ where: findSponsor }) }) }),
    })
    .mockReturnValueOnce({ from: () => ({ where: findRoster }) });
  vi.mocked(withTenantAuthority).mockImplementationOnce((_authority, read) =>
    read({ select } as unknown as TenantTransaction)
  );
  return { findSponsor, findRoster, select };
}

describe('sponsor roster read model access', () => {
  it.each([
    actor('auditor'),
    actor('global_support'),
    actor('member'),
    actor('agent', { agentTier: 'field' }),
    actor('branch_manager'),
  ])('shows nothing to $role without a scope, before any read', async who => {
    const hasCredential = vi.fn();
    await expect(listSponsorsForActor({} as never, who)).resolves.toEqual([]);
    await expect(
      readSponsorRoster({} as never, who, { hasCredential }, { termId: 'spt_1', now: new Date() })
    ).resolves.toEqual({ ok: false, error: 'forbidden' });
    expect(hasCredential).not.toHaveBeenCalled();
  });

  it('binds a supplied term id to the session tenant before reading any roster', async () => {
    const { findSponsor, findRoster, select } = rosterReads([]);
    const hasCredential = vi.fn();
    await expect(
      readSponsorRoster(
        {} as never,
        actor('staff'),
        { hasCredential },
        {
          termId: 'foreign-term',
          now: new Date('2026-12-05T00:00:00Z'),
        }
      )
    ).resolves.toEqual(notFound);
    const { sql, params } = new PgDialect().sqlToQuery(findSponsor.mock.calls[0][0]);
    expect(sql).toBe('("sponsor_terms"."tenant_id" = $1 and "sponsor_terms"."id" = $2)');
    expect(params).toEqual(['tenant_ks', 'foreign-term']);
    expect(select).toHaveBeenCalledOnce();
    expect(findRoster).not.toHaveBeenCalled();
    expect(hasCredential).not.toHaveBeenCalled();
  });

  it.each([
    actor('agent', { userId: 'other-agent', agentTier: 'office' }),
    actor('branch_manager', { branchId: 'other-branch' }),
  ])('returns no roster or credential result to a $role outside the sponsor scope', async who => {
    const memberId = 'roster-member-1';
    const { findSponsor } = rosterReads([sponsor], [{ userId: memberId }]);
    vi.mocked(readCoverageEntries).mockResolvedValue(new Map([[memberId, []]]));
    const hasCredential = vi.fn();
    await expect(
      readSponsorRoster(
        {} as never,
        who,
        { hasCredential },
        {
          termId: 'term-1',
          now: new Date('2026-12-05T00:00:00Z'),
        }
      )
    ).resolves.toEqual(notFound);
    expect(findSponsor).toHaveBeenCalledOnce();
    expect(new PgDialect().sqlToQuery(findSponsor.mock.calls[0][0]).params).toEqual([
      'tenant_ks',
      'term-1',
    ]);
    expect(hasCredential).not.toHaveBeenCalled();
  });
});
