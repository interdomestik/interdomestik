import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  admit: vi.fn(),
  capture: vi.fn(),
  detail: vi.fn(),
  requests: vi.fn(),
  steps: vi.fn((_props: unknown) => <div data-testid="steps" />),
  redirect: vi.fn(() => {
    throw new Error('redirect');
  }),
  notFound: vi.fn(() => {
    throw new Error('notFound');
  }),
}));
vi.mock('@/lib/privacy/require-member-acceptance', () => ({
  requireMemberAcceptancePage: mocks.admit,
}));
vi.mock('@/components/privacy/member-acceptance-step', () => ({
  MemberAcceptanceStep: () => <div data-testid="acceptance-step-ready" />,
}));
vi.mock('@/features/claims/tracking/server/getMemberClaimDetail', () => ({
  getMemberClaimDetail: mocks.detail,
}));
vi.mock('@/features/member/claims/upload/member-upload-steps', () => ({
  MemberUploadSteps: (props: unknown) => mocks.steps(props),
}));
vi.mock('@interdomestik/domain-claims', () => ({ getInformationRequests: mocks.requests }));
vi.mock('@sentry/nextjs', () => ({ captureException: mocks.capture }));
vi.mock('next-intl/server', () => ({ setRequestLocale: vi.fn() }));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('@/i18n/routing', () => ({ redirect: mocks.redirect }));

import MemberUploadPage from './page';

const authority = mintTestTenantAuthority('tenant-ks');
const request = {
  requestId: 'request-1',
  requestedInformation: 'Repair estimate',
  explanationForMember: 'For the comparison',
  dueAt: '2026-12-29T11:00:00.000Z',
  status: 'open',
};
async function page(id = 'claim-1', requestId?: string, step?: string, locale = 'sq') {
  render(
    await MemberUploadPage({
      params: Promise.resolve({ locale, id }),
      searchParams: Promise.resolve({ request: requestId, step }),
    })
  );
}
const shownRequest = () => (mocks.steps.mock.calls.at(-1)![0] as { request: unknown }).request;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.admit.mockResolvedValue({
    ok: true,
    authorized: { authority, session: { user: { id: 'member-1', role: 'member' } } },
  });
  mocks.detail.mockResolvedValue({ id: 'claim-1', title: 'Parking damage' });
  mocks.requests.mockResolvedValue([request]);
});

describe('member upload page', () => {
  it('is closed until the member has accepted', async () => {
    mocks.admit.mockResolvedValue({ ok: false });
    await page();
    expect(screen.getByTestId('acceptance-step-ready')).toBeInTheDocument();
    expect(mocks.detail).not.toHaveBeenCalled();
  });

  it('does not exist for a case that this member cannot read', async () => {
    mocks.detail.mockResolvedValue(null);
    await expect(page('claim-of-another-tenant')).rejects.toThrow('notFound');
    expect(mocks.requests).not.toHaveBeenCalled();
    expect(mocks.steps).not.toHaveBeenCalled();
  });

  it('has no page for a case id without an address of its own', async () => {
    await expect(page('new')).rejects.toThrow('notFound');
  });

  it('passes the open request with its stored date and nothing of the staff', async () => {
    await page('claim-1', 'request-1');
    const { requestId, requestedInformation, explanationForMember, dueAt } = request;
    expect(shownRequest()).toEqual({
      kind: 'open',
      request: { requestId, requestedInformation, explanationForMember, dueAt },
    });
    expect(mocks.requests).toHaveBeenCalledWith(expect.anything(), authority, 'claim-1');
  });

  it.each([
    ['another request', [{ ...request, requestId: 'request-2' }]],
    ['a finished request', [{ ...request, status: 'fulfilled' }]],
  ])('calls the request of the link closed for %s', async (_name, rows) => {
    mocks.requests.mockResolvedValue(rows);
    await page('claim-1', 'request-1');
    expect(shownRequest()).toEqual({ kind: 'closed' });
  });

  it('tells a failed read from a closed request and records it', async () => {
    const failure = new Error('database unavailable');
    mocks.requests.mockRejectedValue(failure);
    await page('claim-1', 'request-1');
    expect(shownRequest()).toEqual({ kind: 'unread', requestId: 'request-1' });
    expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(failure);
  });

  it('never calls a failed read "no request", also without one in the link', async () => {
    mocks.requests.mockRejectedValue(new Error('database unavailable'));
    await page();
    expect(shownRequest()).toEqual({ kind: 'unread', requestId: undefined });
  });

  it('keeps the date the office waits for when the link does not name the request', async () => {
    const waiting = { ...request, requestId: 'request-2', progress: 'awaiting_evidence' };
    mocks.requests.mockResolvedValue([waiting]);
    await page();
    expect(shownRequest()).toEqual({ kind: 'none', dueAt: request.dueAt });
    await page('claim-1', 'request-1');
    expect(shownRequest()).toEqual({ kind: 'closed', dueAt: request.dueAt });
  });

  it.each(['sq', 'mk'])(
    'returns a stale %s next step to the case and allows another file from its card',
    async locale => {
      mocks.requests.mockResolvedValue([
        { ...request, progress: 'submitted' },
        { ...request, requestId: 'request-2', progress: 'awaiting_evidence' },
      ]);
      await expect(page('claim-1', 'request-1', 'next', locale)).rejects.toThrow('redirect');
      expect(mocks.redirect).toHaveBeenCalledWith({ href: '/member/claims/claim-1', locale });
      expect(mocks.steps).not.toHaveBeenCalled();
      await page('claim-1', 'request-1', undefined, locale);
      expect(shownRequest()).toMatchObject({ kind: 'open', request: { requestId: 'request-1' } });
      await page('claim-1', 'request-1', 'unknown', locale);
      expect(shownRequest()).toMatchObject({ kind: 'open' });
    }
  );

  describe.each(['sq', 'mk'])('marked next steps in %s', locale => {
    it('opens the named request while it is waiting for evidence', async () => {
      mocks.requests.mockResolvedValue([{ ...request, progress: 'awaiting_evidence' }]);
      await page('claim-1', request.requestId, 'next', locale);
      expect(shownRequest()).toMatchObject({ kind: 'open', request: { requestId: 'request-1' } });
      expect(mocks.redirect).not.toHaveBeenCalled();
    });

    it.each([
      ['fulfilled', [{ ...request, status: 'fulfilled' }]],
      ['missing', []],
    ])('returns a %s request link to the case', async (_state, rows) => {
      mocks.requests.mockResolvedValue(rows);
      await expect(page('claim-1', request.requestId, 'next', locale)).rejects.toThrow('redirect');
      expect(mocks.redirect).toHaveBeenCalledExactlyOnceWith({
        href: '/member/claims/claim-1',
        locale,
      });
      expect(mocks.steps).not.toHaveBeenCalled();
    });
  });

  it('returns another case’s request link to the current case without substituting its open request', async () => {
    const waiting = { ...request, progress: 'awaiting_evidence' };
    const foreign = { ...waiting, requestId: 'foreign-request' };
    mocks.requests.mockImplementation((_session, _authority, claimId) =>
      Promise.resolve(claimId === 'claim-2' ? [foreign] : [waiting])
    );
    await expect(page('claim-1', foreign.requestId, 'next')).rejects.toThrow('redirect');
    expect(mocks.requests).toHaveBeenCalledExactlyOnceWith(expect.anything(), authority, 'claim-1');
    expect(mocks.redirect).toHaveBeenCalledExactlyOnceWith({
      href: '/member/claims/claim-1',
      locale: 'sq',
    });
    expect(mocks.steps).not.toHaveBeenCalled();
  });

  it('keeps a failed read distinct for a marked link', async () => {
    mocks.requests.mockRejectedValueOnce(new Error('unavailable'));
    await page('claim-1', 'request-1', 'next');
    expect(shownRequest()).toEqual({ kind: 'unread', requestId: 'request-1' });
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it('needs no request', async () => {
    await page();
    expect(shownRequest()).toEqual({ kind: 'none' });
  });
});
