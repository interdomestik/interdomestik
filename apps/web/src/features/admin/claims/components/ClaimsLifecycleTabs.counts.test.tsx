import { ClaimsAddressProvider } from '@/components/admin/claims/claims-address';
import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { STATS } from './__tests__/admin-claims-page-fixtures';
import { ClaimsLifecycleTabs } from './ClaimsLifecycleTabs';

const state = vi.hoisted(() => ({ query: '' }));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(state.query),
  usePathname: () => '/sq/admin/claims',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

it('shows no digits beside any stage with or without filters', () => {
  const page = () => (
    <ClaimsAddressProvider>
      <ClaimsLifecycleTabs stats={STATS} />
    </ClaimsAddressProvider>
  );
  state.query = 'view=list';
  const view = render(page());
  const expectNoDigits = () => {
    const options = within(screen.getByLabelText('case_list.columns.stage')).getAllByRole('option');
    for (const option of options) expect(option).not.toHaveTextContent(/\d/);
  };

  expectNoDigits();

  state.query = 'view=list&lifecycle=intake&status=closed&search=ana';
  view.rerender(page());
  expect(screen.getByLabelText('case_list.columns.stage')).toHaveValue('intake');
  expectNoDigits();
});
