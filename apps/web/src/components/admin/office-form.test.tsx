import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { AdminPageHeader } from './admin-page-header';
import { AdminUsersReadRecovery } from './admin-users-read-recovery';

const state = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('@/i18n/routing', () => ({ useRouter: () => ({ refresh: state.refresh }) }));
vi.mock('next-intl', () => ({
  useLocale: () => 'sq',
  useTranslations: () => (key: string) => key,
}));

const CASES = 'admin-claims-heading';

it('gives the page head of the standard only to a page that is named', () => {
  const { container, rerender } = render(<AdminPageHeader title="Rastet" headingId="other" />);
  expect(container.querySelector('[data-wp18-theme], [data-slot="page-head"]')).toBeNull();

  rerender(<AdminPageHeader title="Rastet" subtitle="Të gjitha" headingId={CASES} />);
  const head = container.querySelector('[data-wp18-theme="admin"] > [data-slot="page-head"]');
  expect(head).toHaveTextContent(/^RastetTë gjitha$/);
  expect(screen.getByRole('heading', { level: 1, name: 'Rastet' })).toHaveAttribute('id', CASES);
});

it.each([
  [CASES, true],
  [undefined, false],
])('shows a failed read under %s as the error block: %s', (headingId, themed) => {
  state.refresh.mockReset();
  render(
    <AdminUsersReadRecovery message="Nuk u ngarkuan." headingId={headingId}>
      <p>filters</p>
    </AdminUsersReadRecovery>
  );

  const region = screen.getByTestId('admin-users-read-region');
  expect(region.matches('[data-wp18-theme="admin"][data-density="work"]')).toBe(themed);
  expect(region.querySelectorAll('[data-slot="state-block"][data-kind="error"]')).toHaveLength(
    themed ? 1 : 0
  );
  expect(screen.getByRole('alert')).toHaveTextContent('Nuk u ngarkuan.');
  fireEvent.click(screen.getByRole('button', { name: 'tryAgain' }));
  expect(state.refresh).toHaveBeenCalledOnce();
});
