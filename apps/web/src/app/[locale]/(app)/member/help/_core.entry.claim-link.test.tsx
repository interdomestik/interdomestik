import { installCoreHooks } from './_core.entry.hooks.test-support';
import { mocks, renderPage } from './_core.entry.test-support';
import { screen } from '@testing-library/react';

import { describe, expect, it } from 'vitest';

describe('member help return link to the selected case', () => {
  installCoreHooks();

  it('links the displayed case reference back to the exact resolved claim', async () => {
    await renderPage({ claimId: 'claim-1', source: 'member_claim_detail' });

    const link = screen.getByTestId('member-support-handoff-claim-link');
    expect(link.tagName).toBe('A');
    expect(link).toHaveAttribute('href', '/member/claims/claim-1');
    expect(link).toHaveAccessibleName('CLM-1');
    expect(screen.getByTestId('member-support-handoff-claim-title')).toContainElement(link);
    expect(screen.getAllByRole('link', { name: 'CLM-1' })).toHaveLength(1);
    // A short reference still gets a 44px touch target and keeps the focus ring.
    expect(link).toHaveClass('inline-flex', 'min-h-11', 'items-center', 'focus-visible:ring-2');
  });

  it('encodes the resolved claim id instead of the raw search param', async () => {
    mocks.selectChain.limit.mockResolvedValueOnce([]).mockResolvedValueOnce([
      {
        claimNumber: null,
        createdAt: new Date('2026-04-01T00:00:00.000Z'),
        id: 'claim 9/x',
        status: 'submitted',
        title: 'Older claim',
      },
    ]);

    await renderPage({ claimId: 'claim 9/x' });

    expect(screen.getByTestId('member-support-handoff-claim-link')).toHaveAttribute(
      'href',
      '/member/claims/claim%209%2Fx'
    );
    expect(screen.getByTestId('member-support-handoff-claim-link')).toHaveAccessibleName(
      'Older claim'
    );
  });

  it('renders no case link for an unknown or inaccessible claimId', async () => {
    await renderPage({ claimId: 'claim-other-member', source: 'member_claim_detail' });

    expect(screen.queryByTestId('member-support-handoff-claim-link')).not.toBeInTheDocument();
    expect(document.querySelector('a[href^="/member/claims/"]')).toBeNull();
  });

  it('renders no case link without a claimId, even with handoff or source hints', async () => {
    await renderPage({ handoffId: 'handoff-1', source: 'member_claim_detail' });

    expect(screen.queryByTestId('member-support-handoff-claim-context')).not.toBeInTheDocument();
    expect(screen.queryByTestId('member-support-handoff-claim-link')).not.toBeInTheDocument();
    expect(document.querySelector('a[href^="/member/claims/"]')).toBeNull();
    expect(screen.getByRole('link', { name: /legal\.consumerRights/ })).toHaveAttribute(
      'href',
      '/member/rights'
    );
  });
});
