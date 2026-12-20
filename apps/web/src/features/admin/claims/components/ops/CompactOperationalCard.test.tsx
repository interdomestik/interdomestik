import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ClaimOperationalRow } from '../../types';

const { localeRef } = vi.hoisted(() => ({ localeRef: { current: 'sq' } }));

vi.mock('next-intl', () => ({
  useLocale: () => localeRef.current,
}));
vi.mock('../OwnerDirective', () => ({
  OwnerDirective: () => <span data-testid="owner-directive" />,
}));
vi.mock('../StateSpine', () => ({
  StateSpine: () => <span data-testid="state-spine" />,
}));
vi.mock('../shared/ClaimOriginBadges', () => ({
  ClaimOriginBadges: () => <span data-testid="origin-badges" />,
}));

import { CompactOperationalCard } from './CompactOperationalCard';

function claimWithId(id: string): ClaimOperationalRow {
  return {
    id,
    code: 'CODE-1',
    claimNumber: 'CLM-XK-KS01-2026-000123',
    title: 'Water damage',
    lifecycleStage: 'intake',
    stageStartedAt: null,
    daysInStage: 2,
    ownerRole: 'staff',
    ownerName: null,
    assigneeId: null,
    isStuck: false,
    hasSlaBreach: false,
    isUnassigned: true,
    waitingOn: 'staff',
    hasCashPending: false,
    memberId: 'member-1',
    memberNumber: null,
    memberName: 'Synthetic Member',
    memberEmail: 'synthetic@example.test',
    branchCode: null,
    agentName: null,
    originType: 'portal',
    originRefId: null,
    originDisplayName: null,
    category: 'property',
    status: 'submitted',
  };
}

function card() {
  return screen.getByTestId('claim-operational-card');
}

describe('CompactOperationalCard detail link', () => {
  beforeEach(() => {
    localeRef.current = 'sq';
  });

  it('links an ordinary id to the localized admin claim detail page', () => {
    render(<CompactOperationalCard claim={claimWithId('claim-123')} />);

    const link = screen.getByRole('link');
    expect(link).toBe(card());
    expect(link.getAttribute('href')).toBe('/sq/admin/claims/claim-123');
    expect(link.className).toContain('cursor-pointer');
  });

  it('keeps the current locale prefix', () => {
    localeRef.current = 'mk';
    render(<CompactOperationalCard claim={claimWithId('claim-123')} />);

    expect(card().getAttribute('href')).toBe('/mk/admin/claims/claim-123');
  });

  it('links the plain id "number" like any other id', () => {
    render(<CompactOperationalCard claim={claimWithId('number')} />);

    expect(card().getAttribute('href')).toBe('/sq/admin/claims/number');
  });

  it('encodes reserved characters inside one path segment', () => {
    render(<CompactOperationalCard claim={claimWithId('a/b?c#d%e')} />);

    expect(card().getAttribute('href')).toBe('/sq/admin/claims/a%2Fb%3Fc%23d%25e');
  });

  it.each(['', '.', '..'])('renders id %j as non-interactive content with the same marker', id => {
    render(<CompactOperationalCard claim={claimWithId(id)} />);

    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    const node = card();
    expect(node.tagName).toBe('DIV');
    expect(node.hasAttribute('href')).toBe(false);
    expect(node.className).not.toContain('cursor-pointer');
    expect(node.className).not.toContain('hover:');
    expect(node.textContent).not.toContain('→');

    expect(node.textContent).toContain('CLM-XK-KS01-2026-000123');
    expect(node.textContent).toContain('Water damage');
    expect(node.textContent).toContain('Synthetic Member');
    expect(screen.getByTestId('state-spine')).toBeTruthy();
    expect(screen.getByTestId('owner-directive')).toBeTruthy();
    expect(screen.getByTestId('origin-badges')).toBeTruthy();
  });
});
