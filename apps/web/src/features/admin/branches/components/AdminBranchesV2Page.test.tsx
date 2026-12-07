import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AdminBranchesV2Page } from './AdminBranchesV2Page';

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  readBranches: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
  redirect: vi.fn((destination: string) => {
    throw new Error(`NEXT_REDIRECT:${destination}`);
  }),
}));

vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('@/features/admin/branches/server/getBranchesWithKpis', () => ({
  getBranchesWithKpis: mocks.readBranches,
}));
vi.mock('@/features/admin/branches/components/branch-health-view', () => ({
  BranchHealthView: ({ initialBranches }: { initialBranches: { name: string }[] }) => (
    <div data-testid="branch-health-view">
      {initialBranches.map(branch => branch.name).join(', ') || 'empty branches'}
    </div>
  ),
}));
vi.mock('@/app/[locale]/admin/branches/components/create-branch-dialog', () => ({
  CreateBranchDialog: () => <button type="button">Create branch</button>,
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound, redirect: mocks.redirect }));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => key,
  setRequestLocale: vi.fn(),
}));

describe('AdminBranchesV2Page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { role: 'tenant_admin' } });
  });

  it('keeps the directory and create action available when branches are returned', async () => {
    mocks.readBranches.mockResolvedValue({ success: true, data: [{ name: 'Office branch' }] });

    render(await AdminBranchesV2Page({ locale: 'sq' }));

    expect(screen.getByRole('heading', { level: 1, name: 'title' })).toBeVisible();
    expect(screen.getByTestId('branch-health-view')).toHaveTextContent('Office branch');
    expect(screen.getByRole('button', { name: 'Create branch' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(mocks.readBranches).toHaveBeenCalledOnce();
  });

  it('leaves a successful empty result with the directory empty state', async () => {
    mocks.readBranches.mockResolvedValue({ success: true, data: [] });

    render(await AdminBranchesV2Page({ locale: 'sq' }));

    expect(screen.getByTestId('branch-health-view')).toHaveTextContent('empty branches');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows a localized alert without rendering a false empty directory on read failure', async () => {
    mocks.readBranches.mockResolvedValue({ success: false, error: 'internal query details' });

    render(await AdminBranchesV2Page({ locale: 'mk' }));

    expect(screen.getByRole('alert')).toHaveTextContent('loadError');
    expect(screen.queryByTestId('branch-health-view')).not.toBeInTheDocument();
    expect(screen.queryByText('internal query details')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create branch' })).toBeVisible();
  });

  it('keeps assigned branch managers on their own dashboard before reading the directory', async () => {
    mocks.getSession.mockResolvedValue({ user: { role: 'branch_manager', branchId: 'branch-a' } });

    await expect(AdminBranchesV2Page({ locale: 'sq' })).rejects.toThrow(
      'NEXT_REDIRECT:/sq/admin/branches/branch-a'
    );
    expect(mocks.readBranches).not.toHaveBeenCalled();
  });

  it('refuses the member role before reading the branch directory', async () => {
    mocks.getSession.mockResolvedValue({ user: { role: 'member' } });

    await expect(AdminBranchesV2Page({ locale: 'sq' })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mocks.readBranches).not.toHaveBeenCalled();
  });
});
