import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import './__tests__/admin-users-page-fixtures';
import AdminUsersPage from './_core.entry';

const { getUsers, getAgents } = vi.hoisted(() => ({ getUsers: vi.fn(), getAgents: vi.fn() }));
vi.mock('@/actions/admin-users', () => ({ getUsers, getAgents }));
vi.mock('@/components/admin/add-agent-dialog', () => ({ AddAgentDialog: () => null }));
vi.mock('@/components/admin/admin-users-search-provider', () => ({
  AdminUsersSearchProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/admin/admin-users-role-tabs', () => ({ AdminUsersRoleTabs: () => null }));
vi.mock('@/components/admin/users-filters', () => ({ UsersFilters: () => null }));

vi.mock('next-intl/server', () => ({
  getTranslations:
    async (namespace: string | { locale: string; namespace: string }) =>
    (key: string, values?: { count: number }) => {
      const qualified = `${typeof namespace === 'string' ? namespace : namespace.namespace}.${key}`;
      return values ? `${qualified} ${values.count}` : qualified;
    },
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('TEST_NOT_FOUND');
  },
}));

describe('AdminUsersPage read recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getUsers.mockResolvedValue({ success: true, data: [{ id: 'member-1' }] });
    getAgents.mockResolvedValue({ success: true, data: [] });
  });
  afterEach(() => vi.restoreAllMocks());

  it('shows recovery rather than false empty rows after a failed read', async () => {
    getUsers.mockResolvedValue({
      success: false,
      code: 'INTERNAL_SERVER_ERROR',
      error: 'private sql detail',
    });
    render(
      await AdminUsersPage({
        params: Promise.resolve({ locale: 'en' }),
        searchParams: Promise.resolve({ search: 'kept', assignment: 'assigned', page: '2' }),
      })
    );
    expect(screen.getByRole('alert')).toHaveTextContent('admin.users_page.load_users_error');
    expect(screen.queryByTestId('users-sections')).not.toBeInTheDocument();
    expect(screen.queryByText('private sql detail')).not.toBeInTheDocument();
    expect(screen.queryByTestId('admin-users-classification-summary')).not.toBeInTheDocument();
    expect(getUsers).toHaveBeenCalledWith({
      search: 'kept',
      role: 'user,member',
      assignment: 'assigned',
    });
    expect(screen.getByTestId('admin-users-page')).toBeInTheDocument();
  });

  it('counts pending classification in the returned filter results', async () => {
    getUsers.mockResolvedValue({
      success: true,
      data: [
        { id: 'pending', tenantClassificationPending: true },
        { id: 'classified', tenantClassificationPending: false },
      ],
    });
    render(
      await AdminUsersPage({
        params: Promise.resolve({ locale: 'en' }),
        searchParams: Promise.resolve({ search: 'lane' }),
      })
    );

    expect(screen.getByTestId('admin-users-classification-summary')).toHaveTextContent(
      /^admin\.users_page\.pending_classification_in_results 1$/
    );
    expect(getUsers).toHaveBeenCalledWith({
      search: 'lane',
      role: 'user,member',
      assignment: undefined,
    });
  });

  it('keeps successful rows and blocks assignment when only choices fail', async () => {
    getAgents.mockResolvedValue({
      success: false,
      code: 'INTERNAL_SERVER_ERROR',
      error: 'private detail',
    });
    render(
      await AdminUsersPage({
        params: Promise.resolve({ locale: 'en' }),
        searchParams: Promise.resolve({}),
      })
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'admin.users_page.load_agent_choices_error'
    );
    expect(screen.getByTestId('users-sections')).toHaveAttribute('data-users', '1');
    expect(screen.getByTestId('users-sections')).toHaveAttribute('data-choices-available', 'false');
  });

  it('renders one main recovery when both reads fail', async () => {
    getUsers.mockResolvedValue({ success: false, code: 'INTERNAL_SERVER_ERROR' });
    getAgents.mockResolvedValue({ success: false, code: 'INTERNAL_SERVER_ERROR' });
    render(
      await AdminUsersPage({
        params: Promise.resolve({ locale: 'en' }),
        searchParams: Promise.resolve({}),
      })
    );
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent('load_users_error');
    expect(screen.queryByTestId('users-sections')).not.toBeInTheDocument();
  });

  it.each(['user', 'agent', 'admin,staff'])(
    'keeps valid empty or skipped reads successful on %s',
    async role => {
      getUsers.mockResolvedValue({ success: true, data: [] });
      render(
        await AdminUsersPage({
          params: Promise.resolve({ locale: 'en' }),
          searchParams: Promise.resolve({ role }),
        })
      );
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByTestId('users-sections')).toHaveAttribute('data-users', '0');
      expect(screen.getByTestId('admin-users-classification-summary')).toHaveTextContent(
        /^admin\.users_page\.pending_classification_in_results 0$/
      );
      expect(screen.getByTestId('users-sections')).toHaveAttribute(
        'data-choices-available',
        'true'
      );
      expect(getAgents).toHaveBeenCalledTimes(role === 'user' ? 1 : 0);
    }
  );

  it('keeps a choices denial closed even when users also fail without a denial', async () => {
    getUsers.mockResolvedValue({ success: false, code: 'INTERNAL_SERVER_ERROR' });
    getAgents.mockResolvedValue({ success: false, code: 'FORBIDDEN_SCOPE' });
    await expect(
      AdminUsersPage({
        params: Promise.resolve({ locale: 'en' }),
        searchParams: Promise.resolve({}),
      })
    ).rejects.toThrow('TEST_NOT_FOUND');
  });

  it.each(['UNAUTHORIZED', 'FORBIDDEN', 'FORBIDDEN_SCOPE'])(
    'keeps either action denial %s closed before recovery',
    async code => {
      for (const denied of ['users', 'choices']) {
        getUsers.mockResolvedValue({ success: denied !== 'users', data: [], code });
        getAgents.mockResolvedValue({ success: denied !== 'choices', data: [], code });
        await expect(
          AdminUsersPage({
            params: Promise.resolve({ locale: 'en' }),
            searchParams: Promise.resolve({}),
          })
        ).rejects.toThrow('TEST_NOT_FOUND');
      }
    }
  );
});
