import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClaimMatterAllowanceDto } from '@/features/claims/tracking/types';
vi.mock('@interdomestik/domain-claims', () => ({ getInformationRequests: vi.fn(async () => []) }));

const hoisted = vi.hoisted(() => ({
  session: vi.fn(() =>
    Promise.resolve({
      user: {
        id: 'member-1',
        name: 'Member One',
        image: null,
        role: 'member',
        tenantId: 'tenant-ks',
      },
    })
  ),
  getMemberClaimDetailMock: vi.fn(async (..._args: unknown[]) => ({
    id: 'claim-1',
    title: 'Member Claim',
    status: 'evaluation',
    slaPhase: 'running',
    statusLabelKey: 'claims-tracking.status.evaluation',
    createdAt: new Date('2026-03-14T10:00:00.000Z'),
    updatedAt: new Date('2026-03-14T11:00:00.000Z'),
    description: 'Claim description',
    amount: '120',
    currency: 'EUR',
    canShare: false,
    memberTrustSummary: {
      state: 'active_handling',
      titleKey: 'claims-tracking.tracking.assurance.title',
      bodyKey: 'claims-tracking.tracking.assurance.body.active_handling',
      stateLabelKey: 'claims-tracking.tracking.assurance.state.active_handling',
      supportHref: '/member/help',
    },
    documents: [],
    timeline: [],
    progressSummary: {
      currentStatusLabelKey: 'claims-tracking.status.evaluation',
      latestUpdateAt: new Date('2026-03-14T11:00:00.000Z'),
      latestUpdateLabelKey: 'claims-tracking.status.evaluation',
      latestUpdateNote: null,
      nextStepKey: 'claims-tracking.status.next_step.evaluation',
    },
    matterAllowance: null as ClaimMatterAllowanceDto | null,
    vaultConsentDisplay: {
      kind: 'ready',
      items: [
        {
          category: 'evidence',
          updatedAt: new Date('2026-03-14T12:00:00.000Z'),
          consentStatus: 'accepted',
          consentRecordedAt: new Date('2026-03-14T11:30:00.000Z'),
          consentVersion: 'privacy-2026-03',
        },
      ],
    },
  })),
  memberClaimDetailOpsPageMock: vi.fn((props: unknown) => (
    <div data-testid="member-claim-detail-ops-page">{JSON.stringify(props)}</div>
  )),
  admit: vi.fn(),
  redirectMock: vi.fn(),
  notFoundMock: vi.fn(() => {
    throw new Error('notFound');
  }),
}));

vi.mock('next-intl/server', () => ({
  setRequestLocale: vi.fn(),
}));

vi.mock('@/i18n/routing', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

vi.mock('next/navigation', () => ({
  redirect: hoisted.redirectMock,
  notFound: hoisted.notFoundMock,
}));

vi.mock('@/lib/privacy/require-member-acceptance', () => ({
  requireMemberAcceptancePage: hoisted.admit,
}));

vi.mock('@/components/privacy/member-acceptance-step', () => ({
  MemberAcceptanceStep: () => <div data-testid="acceptance-step-ready" />,
}));

vi.mock('@/features/claims/tracking/server/getMemberClaimDetail', () => ({
  getMemberClaimDetail: hoisted.getMemberClaimDetailMock,
}));

vi.mock('@/features/member/claims/components/MemberClaimDetailOpsPage', () => ({
  MemberClaimDetailOpsPage: (props: unknown) => hoisted.memberClaimDetailOpsPageMock(props),
}));

const recordCaseOpenRefused = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('@/lib/case-open-record', () => ({ recordCaseOpenRefused }));

import ClaimDetailsPage from './page';
import { getInformationRequests } from '@interdomestik/domain-claims';

describe('ClaimDetailsPage', () => {
  const authority = mintTestTenantAuthority('tenant-ks');
  beforeEach(async () => {
    vi.clearAllMocks();
    hoisted.admit.mockResolvedValue({
      ok: true,
      authorized: { session: await hoisted.session(), authority },
    });
  });

  it('loads the claim detail under the request session tenant authority', async () => {
    render(await ClaimDetailsPage({ params: Promise.resolve({ locale: 'en', id: 'claim-1' }) }));
    expect(hoisted.admit).toHaveBeenCalledOnce();
    expect(hoisted.getMemberClaimDetailMock).toHaveBeenCalledExactlyOnceWith('claim-1');
  });

  it('records a refused opening of a case the member may not see, and only that', async () => {
    const open = (id: string) =>
      ClaimDetailsPage({ params: Promise.resolve({ locale: 'en', id }) });
    await open('claim-1');
    expect(recordCaseOpenRefused).not.toHaveBeenCalled();
    hoisted.getMemberClaimDetailMock.mockResolvedValueOnce(null as never);
    await expect(open('claim-foreign')).rejects.toThrow();
    expect(recordCaseOpenRefused).toHaveBeenCalledExactlyOnceWith(authority, 'claim-foreign');
  });

  it('reads information requests under the same session authority', async () => {
    vi.mocked(getInformationRequests).mockClear();
    render(await ClaimDetailsPage({ params: Promise.resolve({ locale: 'en', id: 'claim-1' }) }));
    const call = vi.mocked(getInformationRequests).mock.calls.at(-1)!;
    expect(call[1]).toBe(authority);
    expect(call[2]).toBe('claim-1');
  });

  it('renders the acceptance step and never reads claim data for a refused request', async () => {
    hoisted.admit.mockResolvedValue({ ok: false, failure: { code: 'acceptance_required' } });
    render(await ClaimDetailsPage({ params: Promise.resolve({ locale: 'en', id: 'claim-1' }) }));
    expect(screen.getByTestId('acceptance-step-ready')).toBeInTheDocument();
    expect(screen.queryByTestId('member-claim-detail-ops-page')).not.toBeInTheDocument();
    expect(hoisted.getMemberClaimDetailMock).not.toHaveBeenCalled();
    expect(getInformationRequests).not.toHaveBeenCalled();
  });

  it('passes the typed allowance boundaries to the canonical UI unchanged', async () => {
    const original = await hoisted.getMemberClaimDetailMock.getMockImplementation()!();
    const allowance = {
      allowanceTotal: 2,
      consumedCount: 1,
      remainingCount: 1,
      windowStart: new Date('2026-01-01T00:00:00.000Z'),
      windowEnd: new Date('2026-12-31T23:59:59.000Z'),
    };
    hoisted.getMemberClaimDetailMock.mockResolvedValueOnce({
      ...original,
      matterAllowance: allowance,
    });
    render(await ClaimDetailsPage({ params: Promise.resolve({ locale: 'en', id: 'claim-1' }) }));
    const props = hoisted.memberClaimDetailOpsPageMock.mock.calls.at(-1)![0] as {
      claim: { matterAllowance: ClaimMatterAllowanceDto };
    };
    expect(props.claim.matterAllowance).toEqual(allowance);
  });

  it('keeps the existing claim detail when its request projection fails', async () => {
    vi.mocked(getInformationRequests).mockRejectedValueOnce(new Error('private DB detail'));
    render(await ClaimDetailsPage({ params: Promise.resolve({ locale: 'en', id: 'claim-1' }) }));
    const props = hoisted.memberClaimDetailOpsPageMock.mock.calls.at(-1)![0] as {
      claim: { id: string };
      informationRequests: { props: { requests: unknown } };
    };
    expect(props.claim.id).toBe('claim-1');
    expect(props.informationRequests.props.requests).toBeNull();
    expect(screen.queryByText('private DB detail')).not.toBeInTheDocument();
  });
  it('passes the authenticated member identity to the canonical member detail UI', async () => {
    const tree = await ClaimDetailsPage({
      params: Promise.resolve({
        locale: 'en',
        id: 'claim-1',
      }),
    });

    render(tree);

    expect(screen.getByTestId('member-claim-detail-ops-page')).toBeInTheDocument();
    expect(hoisted.admit).toHaveBeenCalledOnce();
    expect(hoisted.memberClaimDetailOpsPageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        currentUser: {
          id: 'member-1',
          name: 'Member One',
          image: null,
          role: 'member',
        },
      })
    );
    expect(hoisted.memberClaimDetailOpsPageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        claim: expect.objectContaining({
          vaultConsentDisplay: {
            kind: 'ready',
            items: [
              expect.objectContaining({
                updatedAt: '2026-03-14T12:00:00.000Z',
                consentRecordedAt: '2026-03-14T11:30:00.000Z',
              }),
            ],
          },
        }),
      })
    );
  });
});
