import { render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { hoisted } from './failed-deliveries-page.test-mocks';
import { FailedDeliveriesPage } from './FailedDeliveriesPage';

vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ href, children }: React.PropsWithChildren<{ href: string }>) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('./RedriveResults', () => ({
  RedriveResults: ({ children }: React.PropsWithChildren) => <>{children}</>,
}));

const notice = {
  kind: 'held',
  name: 'Synthetic member',
  company: null,
  periodEnd: '2027-01-29',
  attempts: 2,
  profileHref: '/admin/users/member-a',
} as const;

beforeEach(() => {
  vi.clearAllMocks();
  hoisted.getSession.mockResolvedValue({ user: { role: 'tenant_admin' } });
  hoisted.list.mockResolvedValue({ success: true, data: { items: [], cursor: null } });
});

it('mounts the real panel immediately after the heading with no caller input', async () => {
  hoisted.renewals.mockResolvedValue({ success: true, data: { rows: [notice], hasMore: false } });
  render(await FailedDeliveriesPage({ locale: 'sq', cursorInput: { status: 'unconfirmed' } }));
  const panel = screen.getByTestId('renewal-notice-panel');
  expect(panel.previousElementSibling).toContainElement(screen.getByRole('heading', { level: 1 }));
  expect(within(panel).getByText(notice.name)).toBeInTheDocument();
  expect(hoisted.renewals).toHaveBeenCalledExactlyOnceWith({});
  expect(hoisted.list).toHaveBeenCalledWith({ limit: 25, status: 'unconfirmed' });
});

it.each(['failed', 'unconfirmed'])(
  'keeps the %s view available after a panel error',
  async status => {
    hoisted.renewals.mockResolvedValue({
      success: false,
      code: 'INTERNAL_SERVER_ERROR',
      error: 'private read details',
    });
    render(await FailedDeliveriesPage({ locale: 'mk', cursorInput: { status } }));
    const panel = screen.getByTestId('renewal-notice-panel');
    expect(within(panel).getByRole('button')).toBeVisible();
    expect(within(panel).queryByText('private read details')).toBeNull();
    expect(screen.getByText(status === 'failed' ? 'empty' : 'empty_unconfirmed')).toBeVisible();
    expect(hoisted.list).toHaveBeenCalledWith({ limit: 25, status });
  }
);

it('keeps the delivery view available after the panel action rejects', async () => {
  hoisted.renewals.mockRejectedValue(new Error('private read details'));
  render(await FailedDeliveriesPage({ locale: 'sq' }));
  const panel = screen.getByTestId('renewal-notice-panel');
  expect(within(panel).getByRole('button')).toBeVisible();
  expect(within(panel).queryByText('private read details')).toBeNull();
  expect(screen.getByText('empty')).toBeVisible();
});

it.each(['FORBIDDEN', 'UNAUTHORIZED'])('hides the panel after a %s response', async code => {
  hoisted.renewals.mockResolvedValue({ success: false, code, error: 'private denial details' });
  render(await FailedDeliveriesPage({ locale: 'sq' }));
  expect(screen.queryByTestId('renewal-notice-panel')).toBeNull();
  expect(screen.queryByText('private denial details')).toBeNull();
  expect(screen.getByText('empty')).toBeVisible();
});

it('keeps the delivery views for an administrator with no panel admission', async () => {
  hoisted.getSession.mockResolvedValue({ user: { role: 'admin' } });
  render(await FailedDeliveriesPage({ locale: 'sq' }));
  expect(screen.queryByTestId('renewal-notice-panel')).toBeNull();
  expect(hoisted.renewals).not.toHaveBeenCalled();
  expect(screen.getByText('empty')).toBeVisible();
});
