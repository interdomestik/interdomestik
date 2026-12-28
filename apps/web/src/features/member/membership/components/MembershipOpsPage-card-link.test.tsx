import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MembershipOpsPage,
  selectionMocks,
  setupMembershipOpsPageHarness,
  openMembershipDetails,
} from './__tests__/membership-ops-page-harness';

const subscription = [
  { id: 'sub-1', status: 'active', planId: 'plan-family', createdAt: '2026-03-01T00:00:00.000Z' },
] as never;

describe('MembershipOpsPage card link', () => {
  setupMembershipOpsPageHarness();

  it('links to the card page when the page says the card renders', () => {
    selectionMocks.selectedId = 'sub-1';
    render(<MembershipOpsPage subscriptions={subscription} documents={[]} showCardLink />);

    openMembershipDetails();
    const link = screen.getByRole('link', { name: 'ops.open_card' });
    expect(link).toHaveAttribute('href', '/member/membership/card');
    expect(link.className).toContain('min-h-11');
    expect(link.className).toContain('focus-visible:ring-2');
  });

  it('shows no card link by default or for a stale selection', () => {
    selectionMocks.selectedId = 'sub-1';
    const view = render(<MembershipOpsPage subscriptions={subscription} documents={[]} />);
    openMembershipDetails();
    expect(screen.queryByRole('link', { name: 'ops.open_card' })).not.toBeInTheDocument();

    selectionMocks.selectedId = 'old-link';
    view.rerender(<MembershipOpsPage subscriptions={subscription} documents={[]} showCardLink />);
    expect(screen.queryByRole('link', { name: 'ops.open_card' })).not.toBeInTheDocument();
  });

  it('has the link copy in all five locales', () => {
    for (const locale of ['sq', 'en', 'mk', 'sr', 'de']) {
      const messages = JSON.parse(
        readFileSync(`${process.cwd()}/src/messages/${locale}/membership.json`, 'utf8')
      );
      expect(messages.membership.ops.open_card.length).toBeGreaterThan(3);
    }
  });
});
