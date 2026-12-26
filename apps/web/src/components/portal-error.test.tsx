import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AgentError from '@/app/[locale]/(agent)/agent/error';
import MemberError from '@/app/[locale]/(app)/member/error';
import StaffError from '@/app/[locale]/(staff)/staff/error';
import AdminError from '@/app/[locale]/admin/error';
import DashboardError from '@/app/[locale]/dashboard/error';
import LocaleError from '@/app/[locale]/error';

const routing = vi.hoisted(() => ({ pathname: '/member/claims/claim-1' }));

vi.mock('next-intl', () => ({
  useLocale: () => 'sq',
  useTranslations: () => (key: string) => key,
}));
vi.mock('@/i18n/routing', () => ({ usePathname: () => routing.pathname }));

describe('portal error recovery', () => {
  it.each([MemberError, AgentError, StaffError, AdminError, DashboardError, LocaleError])(
    'uses localized safe copy and re-fetches server data',
    Component => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const retry = vi.fn();
      const reset = vi.fn();
      render(
        <Component error={new Error('private provider details')} reset={reset} retry={retry} />
      );
      expect(screen.getByRole('alert')).toHaveTextContent('Faqja nuk mund të ngarkohej');
      expect(screen.queryByText(/private provider details/)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Provo përsëri' }));
      expect(retry).toHaveBeenCalledOnce();
      expect(reset).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    }
  );

  it('sends members back to their portal home and keeps the other portals on the locale home', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('private provider details');
    const view = render(<MemberError error={error} reset={vi.fn()} />);
    expect(screen.getByRole('link', { name: 'Kthehuni në kryefaqe' })).toHaveAttribute(
      'href',
      '/sq/member'
    );
    view.unmount();
    for (const Component of [AgentError, StaffError, AdminError]) {
      const other = render(<Component error={error} reset={vi.fn()} />);
      expect(screen.getByRole('link', { name: 'Kthehuni në kryefaqe' })).toHaveAttribute(
        'href',
        '/sq'
      );
      other.unmount();
    }
    vi.restoreAllMocks();
  });

  it.each(['/member', '/member/'])(
    'does not send a failing member home (%s) back to itself',
    pathname => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      routing.pathname = pathname;
      render(<MemberError error={new Error('home read failed')} reset={vi.fn()} />);
      expect(screen.getByRole('link', { name: 'Kthehuni në kryefaqe' })).toHaveAttribute(
        'href',
        '/sq'
      );
      routing.pathname = '/member/claims/claim-1';
      vi.restoreAllMocks();
    }
  );

  it('uses the office failed state on the staff list and preserves both recovery actions', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const priorPath = routing.pathname;
    routing.pathname = '/staff/claims';
    try {
      const reset = vi.fn();
      render(<StaffError error={new Error('private provider details')} reset={reset} />);
      expect(screen.getByRole('alert').closest('[data-state]')).toHaveAttribute(
        'data-state',
        'failed'
      );
      expect(screen.getByRole('alert')).toHaveTextContent('Faqja nuk mund të ngarkohej');
      expect(screen.getByRole('link', { name: 'Kthehuni në kryefaqe' })).toHaveAttribute(
        'href',
        '/sq'
      );
      fireEvent.click(screen.getByRole('button', { name: 'Provo përsëri' }));
      expect(reset).toHaveBeenCalledOnce();
    } finally {
      routing.pathname = priorPath;
      vi.restoreAllMocks();
    }
  });

  it('brings its own bar only where the frame of the page is gone', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('private provider details');
    const inShell = render(<StaffError error={error} reset={vi.fn()} />);
    expect(screen.queryByRole('main')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Interdomestik' })).toBeNull();
    inShell.unmount();
    render(<LocaleError error={error} reset={vi.fn()} />);
    expect(screen.getByTestId('not-found-page')).toBe(screen.getByRole('main'));
    expect(screen.getByRole('link', { name: 'Interdomestik' })).toHaveAttribute('href', '/sq');
    vi.restoreAllMocks();
  });
});
