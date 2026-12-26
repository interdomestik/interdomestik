import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { useOfficeForm } from '@/components/admin/office-form';

import { AdminCasesForm } from './AdminCasesForm';

const state = vi.hoisted(() => ({ pathname: '', query: '' }));
vi.mock('next/navigation', () => ({
  usePathname: () => state.pathname,
  useSearchParams: () => new URLSearchParams(state.query),
}));

const Probe = () => <p>{String(useOfficeForm())}</p>;

it.each([
  ['/sq/admin/claims', '', true],
  ['/mk/admin/claims', 'view=list&page=2', true],
  ['/sq/admin/claims', 'view=ops', false],
  ['/sq/admin/claims/claim-1', '', false],
  ['/sq/admin/claims/number/CLM-1', '', false],
])('gives %s?%s the form of the standard: %s', (pathname, query, isOn) => {
  Object.assign(state, { pathname, query });
  const { container } = render(
    <AdminCasesForm>
      <Probe />
    </AdminCasesForm>
  );
  expect(screen.getByText(String(isOn))).toBeInTheDocument();
  expect(container.querySelectorAll('[data-wp18-theme="admin"]')).toHaveLength(isOn ? 1 : 0);
});
