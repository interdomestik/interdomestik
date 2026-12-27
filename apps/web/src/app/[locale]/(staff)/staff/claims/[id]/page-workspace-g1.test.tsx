import './page-vehicle-mocks.setup';
import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  LOCALES,
  claimText,
  hoisted,
  mockClaimOnce,
  renderWorkspacePage,
  sectionLinks,
} from './page-workspace-test-support';

vi.unmock('next-intl');

describe('G1 staff claim basis and procedure', () => {
  it.each(LOCALES)('preserves the section order and case destinations (%s)', async locale => {
    await mockClaimOnce({ status: 'verification' });
    await renderWorkspacePage(locale);

    expect(sectionLinks()).toEqual([
      'staff-claim-handling',
      'staff-claim-requests',
      'staff-claim-documents',
      'staff-claim-messages',
      'staff-claim-case-basis',
      'staff-claim-procedure',
      'staff-claim-context',
      'staff-status-history',
    ]);
    for (const id of ['staff-claim-case-basis', 'staff-claim-procedure']) {
      document.getElementById(id)?.closest('details')?.querySelector('summary')?.click();
    }
    const basis = screen.getByRole('region', {
      name: claimText(locale, 'details.workspace.basis'),
    });
    expect(basis).toHaveAttribute('id', 'staff-claim-case-basis');
    expect(within(basis).getByRole('link')).toHaveAttribute('href', '#staff-claim-documents');
    const procedure = document.getElementById('staff-claim-procedure');
    expect(procedure).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: claimText(locale, 'details.workspace.procedure') })
    ).toBe(procedure);
    expect(
      screen
        .getByTestId('staff-claim-workspace-nav')
        .querySelector('[href="#staff-claim-procedure"]')
    ).toHaveTextContent(claimText(locale, 'details.workspace.procedure'));
    expect(
      within(procedure!).getByRole('link', {
        name: claimText(locale, 'details.workspace.handling'),
      })
    ).toHaveAttribute('href', '#staff-claim-handling');
    expect(
      within(procedure!).getByRole('link', {
        name: claimText(locale, 'details.workspace.requests'),
      })
    ).toHaveAttribute('href', '#staff-claim-requests');
  });

  it('omits basis and procedure for branch managers', async () => {
    hoisted.getSessionMock.mockResolvedValueOnce({
      user: {
        id: 'manager-1',
        tenantId: 'tenant-ks',
        role: 'branch_manager',
        branchId: 'branch-a',
      },
    });
    await mockClaimOnce({ status: 'verification' });
    await renderWorkspacePage('en');

    expect(document.getElementById('staff-claim-case-basis')).not.toBeInTheDocument();
    expect(document.getElementById('staff-claim-procedure')).not.toBeInTheDocument();
  });
});
