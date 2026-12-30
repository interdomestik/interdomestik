import { state } from './role-shell.mocks.setup';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { AdminRoleShell } from './admin-role-shell';

function admin(role = 'branch_manager', branchId: string | null = 'branch-a') {
  return (
    <AdminRoleShell
      user={{
        role,
        branchId,
        name: 'Person',
        email: 'p@example.com',
        capabilities: { canAccessUsers: true, canReadAnalytics: true },
      }}
      tenantSelector={null}
    >
      Page
    </AdminRoleShell>
  );
}

const hrefs = (links: HTMLElement[]) => links.map(link => link.getAttribute('href'));

beforeEach(() => {
  state.mobile = true;
  state.query = '';
  window.sessionStorage.clear();
});

describe('returns from the branch manager home', () => {
  it('names the branch frame and links its brand to the assigned branch', () => {
    render(admin());
    const banner = within(screen.getByRole('banner'));
    expect(banner.getAllByText('myBranch').length).toBeGreaterThan(0);
    expect(banner.queryByText('admin')).not.toBeInTheDocument();
    expect(banner.getByRole('link', { name: 'Interdomestik' })).toHaveAttribute(
      'href',
      '/admin/branches/branch-a'
    );
  });

  it('marks only the five trips from the assigned branch home', async () => {
    state.pathname = '/admin/branches/branch-a';
    render(admin());
    const dock = within(screen.getByTestId('role-shell-bottom-nav'));
    const main = hrefs(dock.getAllByRole('link'));
    await userEvent.click(dock.getByRole('button', { name: 'more' }));
    const dialog = within(await screen.findByRole('dialog'));
    const more = hrefs(within(dialog.getAllByRole('navigation')[0]!).getAllByRole('link'));
    expect(main).toEqual([
      '/admin/branches/branch-a',
      '/admin/claims?fromBranch=1',
      '/admin/leads?fromBranch=1',
      '/admin/sponsors?fromBranch=1',
    ]);
    expect(more).toEqual([
      '/admin/crm?fromBranch=1',
      '/admin/analytics?fromBranch=1',
      '/admin/users',
      '/admin/branches/branch-a',
    ]);
  });

  it.each(['claims', 'leads', 'crm', 'analytics', 'sponsors'])(
    'shows an explicit branch return on the %s landing page for a home trip only',
    route => {
      state.pathname = '/admin/' + route;
      state.query = 'fromBranch=1';
      const view = render(admin());
      expect(screen.getByTestId('branch-home-return')).toHaveAttribute(
        'href',
        '/admin/branches/branch-a'
      );
      state.query = '';
      view.rerender(admin());
      expect(screen.queryByTestId('branch-home-return')).not.toBeInTheDocument();
    }
  );

  it('ignores a branch origin for an admin or a manager without an assigned branch', () => {
    state.pathname = '/admin/claims';
    state.query = 'fromBranch=1';
    const view = render(admin('admin'));
    expect(screen.queryByTestId('branch-home-return')).not.toBeInTheDocument();
    expect(within(screen.getByRole('banner')).getAllByText('admin').length).toBeGreaterThan(0);
    view.rerender(admin('branch_manager', null));
    expect(screen.queryByTestId('branch-home-return')).not.toBeInTheDocument();
  });
});
