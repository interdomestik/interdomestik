import { act, render, screen } from '@testing-library/react';
import { Activity } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { StaffClaimWorkspaceHeader } from './StaffClaimWorkspaceHeader';

vi.mock('@interdomestik/domain-claims', () => ({
  ACTIONABLE_CLAIM_STATUSES: ['submitted', 'verification', 'evaluation', 'negotiation', 'court'],
}));

const dossier = { label: 'Case', reference: 'CL-1', statusTerm: 'Status', facts: [] };

/** A fake window.navigation over a list of same-origin paths. */
function fakeNavigation(paths: string[]) {
  const listeners = new Set<() => void>();
  const state = { paths, index: paths.length - 1 };
  const entries = () => state.paths.map(path => ({ url: `${window.location.origin}${path}` }));
  const navigation = {
    get currentEntry() {
      return { index: state.index, url: entries()[state.index]?.url ?? null };
    },
    entries,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    go(paths: string[], index = paths.length - 1) {
      state.paths = paths;
      state.index = index;
      act(() => listeners.forEach(listener => listener()));
    },
    listeners,
  };
  vi.stubGlobal('navigation', navigation);
  return navigation;
}

function header(role = 'staff', claimId = 'claim-1') {
  return (
    <StaffClaimWorkspaceHeader
      back={{ locale: 'mk', claimId, role }}
      backLabel="Back to case list"
      dossier={dossier}
      navLabel="Sections"
      referenceLabel="Reference"
      sections={[]}
      statusLabel="Court"
    />
  );
}
const backHref = () => screen.getByTestId('staff-claim-workspace-back').getAttribute('href');

afterEach(() => vi.unstubAllGlobals());

describe('staff claim back-link to the queue view, from tab history (1a n33)', () => {
  it('returns to the queue filters and page this tab opened the claim from', () => {
    fakeNavigation([
      '/mk/staff/claims?assigned=mine&status=court&page=3',
      '/mk/staff/claims/claim-1',
    ]);
    render(header());
    expect(backHref()).toBe('/mk/staff/claims?assigned=mine&status=court&page=3');
  });

  it('links to the plain queue for a deep link or new tab', () => {
    fakeNavigation(['/mk/staff/claims/claim-1']);
    render(header());
    expect(backHref()).toBe('/mk/staff/claims');
  });

  it('links to the plain queue without the Navigation API', () => {
    vi.stubGlobal('navigation', undefined);
    render(header());
    expect(backHref()).toBe('/mk/staff/claims');
  });

  it('never carries the search text or hostile params, and drops mine for a branch manager', () => {
    fakeNavigation([
      '/mk/staff/claims?assigned=mine&status=court&search=Ana&next=%2F%2Fevil.com',
      '/mk/staff/claims/claim-1',
    ]);
    render(header('branch_manager'));
    expect(backHref()).toBe('/mk/staff/claims?status=court');
  });

  it('re-reads on every history change and stops listening on unmount', () => {
    const navigation = fakeNavigation([
      '/mk/staff/claims?status=court',
      '/mk/staff/claims/claim-1',
    ]);
    const view = render(header());
    navigation.go(['/mk/staff/claims/claim-1']);
    expect(backHref()).toBe('/mk/staff/claims');
    view.unmount();
    expect(navigation.listeners.size).toBe(0);
  });

  it('reads the current history again when an Activity boundary shows it again', () => {
    const navigation = fakeNavigation([
      '/mk/staff/claims?status=court',
      '/mk/staff/claims/claim-1',
    ]);
    const view = render(<Activity mode="visible">{header()}</Activity>);
    view.rerender(<Activity mode="hidden">{header()}</Activity>);
    expect(navigation.listeners.size).toBe(0);
    navigation.go(['/mk/staff/claims?status=verification', '/mk/staff/claims/claim-1']);
    view.rerender(<Activity mode="visible">{header()}</Activity>);
    expect(backHref()).toBe('/mk/staff/claims?status=verification');
  });

  it('matches the encoded case URL the queue row opens, across its own section entries', () => {
    fakeNavigation([
      '/mk/staff/claims?assigned=mine&status=court',
      '/mk/staff/claims/ref%20%232%3F',
      '/mk/staff/claims/ref%20%232%3F#register',
    ]);
    render(header('staff', 'ref #2?'));
    expect(backHref()).toBe('/mk/staff/claims?assigned=mine&status=court');
  });

  it('links to the plain queue when the previous entry is another case', () => {
    fakeNavigation([
      '/mk/staff/claims?status=court',
      '/mk/staff/claims/claim-2',
      '/mk/staff/claims/claim-1',
    ]);
    render(header());
    expect(backHref()).toBe('/mk/staff/claims');
  });

  it.each(['.', '..', ''])('links to the plain queue for the unaddressable id %j', claimId => {
    fakeNavigation(['/mk/staff/claims?status=court', '/mk/staff/claims/claim-1']);
    render(header('staff', claimId));
    expect(backHref()).toBe('/mk/staff/claims');
  });
});
