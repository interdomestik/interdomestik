import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { AdminPageHeader } from './admin-page-header';
import { AdminUsersReadRecovery } from './admin-users-read-recovery';
import { OfficeForm } from './office-form';

const state = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('@/i18n/routing', () => ({ useRouter: () => ({ refresh: state.refresh }) }));
vi.mock('next-intl', () => ({
  useLocale: () => 'sq',
  useTranslations: () => (key: string) => key,
}));

const header = <AdminPageHeader title="Rastet" subtitle="Të gjitha" headingId="cases" />;

it('gives the page head of the standard only inside the form', () => {
  const { container, rerender } = render(header);
  expect(container.querySelector('[data-slot="page-head"]')).toBeNull();

  rerender(<OfficeForm>{header}</OfficeForm>);
  expect(container.querySelector('[data-slot="page-head"]')).toHaveTextContent(/^RastetTë gjitha$/);
  expect(screen.getByRole('heading', { level: 1, name: 'Rastet' })).toHaveAttribute('id', 'cases');
});

it('leaves everything as it was while the form is off', () => {
  const { container } = render(<OfficeForm isOn={false}>{header}</OfficeForm>);
  expect(container.querySelector('[data-slot="page-head"], [data-wp18-theme]')).toBeNull();
});

it('shows a failed read as the error block, with the same alert and retry', () => {
  render(
    <OfficeForm>
      <AdminUsersReadRecovery message="Nuk u ngarkuan." headingId="cases">
        <p>filters</p>
      </AdminUsersReadRecovery>
    </OfficeForm>
  );

  const block = screen.getByTestId('admin-users-read-recovery');
  expect(block).toHaveAttribute('data-slot', 'state-block');
  expect(block).toHaveAttribute('data-kind', 'error');
  expect(screen.getByRole('alert')).toHaveTextContent('Nuk u ngarkuan.');
  fireEvent.click(screen.getByRole('button', { name: 'tryAgain' }));
  expect(state.refresh).toHaveBeenCalledOnce();
});
