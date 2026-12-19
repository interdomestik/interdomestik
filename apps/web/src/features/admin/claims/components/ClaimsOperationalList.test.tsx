import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ClaimOperationalRow } from '../types';

const state = vi.hoisted(() => ({ push: vi.fn(), isMobile: false }));

vi.mock('next-intl', () => ({
  useTranslations: (namespace?: string) => (key: string) =>
    namespace ? `${namespace}.${key}` : key,
}));
vi.mock('@/i18n/routing', () => ({
  useRouter: () => ({ push: state.push }),
  // The locale-aware Link renders an anchor; navigation itself is not under test.
  Link: ({ onClick, ...props }: ComponentProps<'a'>) => (
    <a
      {...props}
      onClick={event => {
        event.preventDefault();
        onClick?.(event);
      }}
    />
  ),
}));
vi.mock('@interdomestik/ui/hooks/use-mobile', () => ({ useIsMobile: () => state.isMobile }));

import { ClaimsOperationalList } from './ClaimsOperationalList';

const claim = (id: string, title: string): ClaimOperationalRow => ({
  id,
  code: 'CLM-0001',
  claimNumber: null,
  title,
  lifecycleStage: 'processing',
  stageStartedAt: null,
  daysInStage: 2,
  ownerRole: 'staff',
  ownerName: null,
  assigneeId: null,
  isStuck: false,
  hasSlaBreach: false,
  isUnassigned: true,
  waitingOn: null,
  hasCashPending: false,
  memberId: 'member-synthetic',
  memberNumber: null,
  memberName: 'Synthetic Member',
  memberEmail: 'member@example.test',
  branchCode: null,
  agentName: null,
  originType: 'portal',
  originRefId: null,
  originDisplayName: null,
  category: null,
  status: 'submitted',
});

const VIEW = 'admin.claims_page.operational_card.view_claim';
const rowFor = (title: string) =>
  screen.getByRole('heading', { name: title }).closest('[data-testid="claim-operational-card"]');

beforeEach(() => {
  state.push.mockReset();
  state.isMobile = false;
});

describe('ClaimsOperationalList detail destination', () => {
  it.each([
    { id: 'claim-1', href: '/admin/claims/claim-1' },
    { id: 'a/b?c#d%e', href: '/admin/claims/a%2Fb%3Fc%23d%25e' },
    // `number` alone is a plain id: /admin/claims/number has no one-segment page.
    { id: 'number', href: '/admin/claims/number' },
  ])('row and eye link share $href on desktop', ({ id, href }) => {
    render(<ClaimsOperationalList claims={[claim(id, 'Water damage')]} />);
    const row = rowFor('Water damage') as HTMLElement;

    const link = within(row).getByRole('link', { name: VIEW });
    expect(link).toHaveAttribute('href', href);

    fireEvent.click(link);
    expect(state.push).not.toHaveBeenCalled();

    fireEvent.click(row);
    expect(state.push).toHaveBeenCalledTimes(1);
    expect(state.push).toHaveBeenLastCalledWith(href);

    fireEvent.keyDown(row, { key: 'Enter' });
    expect(state.push).toHaveBeenCalledTimes(2);
    expect(state.push).toHaveBeenLastCalledWith(href);
    expect(row).toHaveAttribute('tabindex', '0');
  });

  it.each(['', '.', '..'])('renders id %j as a non-clickable row without a link', id => {
    render(<ClaimsOperationalList claims={[claim(id, 'Unaddressable case')]} />);
    const row = rowFor('Unaddressable case') as HTMLElement;

    expect(within(row).getByText('CLM-0001')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: VIEW })).toBeNull();
    expect(screen.queryByTestId('view-claim')).toBeNull();
    expect(row).not.toHaveAttribute('tabindex');

    fireEvent.click(row);
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(state.push).not.toHaveBeenCalled();
  });

  it('uses the same destination on mobile cards and keeps the eye link outside the card button', () => {
    state.isMobile = true;
    render(
      <ClaimsOperationalList
        claims={[claim('a/b', 'Reachable case'), claim('..', 'Unreachable case')]}
      />
    );

    const card = screen.getByRole('button', { name: /Reachable case/ });
    const link = screen.getByRole('link', { name: VIEW });
    expect(link).toHaveAttribute('href', '/admin/claims/a%2Fb');
    expect(card).not.toContainElement(link);

    fireEvent.click(link);
    expect(state.push).not.toHaveBeenCalled();
    fireEvent.click(card);
    expect(state.push).toHaveBeenCalledTimes(1);
    expect(state.push).toHaveBeenCalledWith('/admin/claims/a%2Fb');

    const fallback = rowFor('Unreachable case') as HTMLElement;
    expect(fallback.tagName).toBe('DIV');
    expect(screen.queryByRole('button', { name: /Unreachable case/ })).toBeNull();
    expect(screen.getAllByRole('link', { name: VIEW })).toHaveLength(1);
  });
});
