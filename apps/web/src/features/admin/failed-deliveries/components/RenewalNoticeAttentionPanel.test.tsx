import mkDeliveries from '@/messages/mk/admin-failed-deliveries.json';
import mkUsers from '@/messages/mk/admin-users.json';
import mkCommon from '@/messages/mk/common.json';
import mkDashboard from '@/messages/mk/dashboard.json';
import sqDeliveries from '@/messages/sq/admin-failed-deliveries.json';
import sqUsers from '@/messages/sq/admin-users.json';
import sqCommon from '@/messages/sq/common.json';
import sqDashboard from '@/messages/sq/dashboard.json';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps, PropsWithChildren } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { RenewalNoticeAttentionPanel } from './RenewalNoticeAttentionPanel';

vi.unmock('next-intl');
vi.mock('@/i18n/routing', () => ({
  Link: ({ href, children }: PropsWithChildren<{ href: string }>) => <a href={href}>{children}</a>,
}));

type Props = ComponentProps<typeof RenewalNoticeAttentionPanel>;
type Result = Props['initial']['result'];

const held = {
  kind: 'held',
  name: 'Ermira Valbona Dritëmalaj-Breglumi',
  company: null,
  periodEnd: '2027-01-29',
  attempts: 2,
  profileHref: '/admin/users/demo-ermira',
} as const;
const failed = {
  kind: 'failed',
  name: 'Vesa Leka',
  company: 'Filizi i Argjendtë',
  periodEnd: '2027-02-12',
  attempts: 3,
  profileHref: null,
} as const;
const empty = { rows: [], hasMore: false };
const named = { rows: [held], hasMore: false };
const companyOnly = { rows: [{ ...failed, name: null }], hasMore: false };

const catalogues = {
  sq: { ...sqCommon, ...sqDashboard, admin: { ...sqUsers.admin, ...sqDeliveries.admin } },
  mk: { ...mkCommon, ...mkDashboard, admin: { ...mkUsers.admin, ...mkDeliveries.admin } },
};

const examples = [
  {
    locale: 'sq',
    title: 'Njoftimet e rinovimit',
    held: 'Pezull',
    failed: 'Dështuar',
    heldMeaning: 'Nuk dihet nëse emaili i ka mbërritur anëtarit.',
    failedMeaning: 'Emaili nuk iu dërgua anëtarit.',
    noAccount: 'Pa llogari ende',
    unavailable: 'Marrësi nuk është i disponueshëm',
    attempts: 'Përpjekje',
    profile: 'Shiko profilin',
    empty: 'Nuk ka njoftime të hapura.',
    error: 'Mesazhet nuk u ngarkuan.',
    retry: 'Provo përsëri',
    loading: 'Duke u ngarkuar...',
    overflow: 'Ka edhe njoftime të tjera.',
  },
  {
    locale: 'mk',
    title: 'Известувања за обнова',
    held: 'Задржано',
    failed: 'Неуспешно',
    heldMeaning: 'Не се знае дали е-поштата стигнала до членот.',
    failedMeaning: 'Е-поштата не е испратена до членот.',
    noAccount: 'Сè уште без сметка',
    unavailable: 'Примачот е недостапен',
    attempts: 'Обиди',
    profile: 'Преглед на профил',
    empty: 'Нема отворени известувања.',
    error: 'Пораките не можеа да се вчитаат.',
    retry: 'Обидете се повторно',
    loading: 'Вчитување...',
    overflow: 'Има уште известувања.',
  },
] as const;

it.each(examples)('identifies an unavailable recipient ($locale)', copy => {
  mount(copy.locale, {
    rows: [{ ...failed, name: null, company: null }],
    hasMore: false,
  });
  const row = within(screen.getByTestId('renewal-notice-row'));
  expect(row.getByText(copy.unavailable)).toBeVisible();
  expect(row.queryByText(copy.noAccount)).toBeNull();
  expect(row.queryByRole('link')).toBeNull();
});

it.each(examples)('shows only the company when a roster name was removed ($locale)', copy => {
  mount(copy.locale, companyOnly);
  const row = within(screen.getByTestId('renewal-notice-row'));
  expect(row.getByText(failed.company)).toBeVisible();
  expect(row.queryByText(copy.noAccount)).toBeNull();
  expect(row.queryByRole('link')).toBeNull();
});

function mount(
  locale: keyof typeof catalogues,
  initial: Result,
  readAction = vi.fn<Props['readAction']>()
) {
  const messages = catalogues[locale];
  const onError = vi.fn();
  const panel = (result: Result) => (
    <NextIntlClientProvider
      locale={locale}
      messages={messages}
      timeZone="Europe/Skopje"
      onError={onError}
    >
      <RenewalNoticeAttentionPanel initial={{ result }} readAction={readAction} />
    </NextIntlClientProvider>
  );
  const { rerender } = render(panel(initial));
  expect(onError).not.toHaveBeenCalled();
  return { rerenderPanel: (result: Result) => rerender(panel(result)), readAction };
}

describe.each(examples)('renewal notice panel in $locale', copy => {
  it('sorts held first and dates ascending and opens only the selected row', () => {
    const lir = { ...held, name: 'Lir Uka', periodEnd: '2027-01-31' };
    const nora = { ...failed, name: 'Nora Bleta', periodEnd: '2027-01-25' };
    const { readAction } = mount(copy.locale, {
      rows: [failed, lir, nora, held],
      hasMore: false,
    });
    expect(screen.getByRole('heading', { name: copy.title })).toBeVisible();
    const [first, second, third, fourth] = screen.getAllByTestId('renewal-notice-row');
    expect(first).toHaveTextContent(held.name);
    expect(second).toHaveTextContent(lir.name);
    expect(third).toHaveTextContent(nora.name);
    expect(fourth).toHaveTextContent(failed.name);
    expect(within(first).getByText(copy.held)).toBeVisible();
    expect(within(first).getByText('29.01.2027')).toHaveAttribute('datetime', held.periodEnd);
    expect(within(fourth).getByText(copy.failed)).toBeVisible();
    expect(within(fourth).getByText(failed.company)).toBeVisible();
    expect(within(fourth).getByText(copy.noAccount)).toBeVisible();
    expect(within(fourth).queryByRole('link')).toBeNull();
    expect(within(first).getByRole('link', { name: new RegExp(copy.profile) })).toHaveAttribute(
      'href',
      held.profileHref
    );
    const disclosure = first.querySelector('details')!;
    expect(disclosure).not.toHaveAttribute('open');
    fireEvent.click(disclosure.querySelector('summary')!);
    expect(disclosure).toHaveAttribute('open');
    expect(within(first).getByText(copy.heldMeaning)).toBeVisible();
    expect(within(first).getByText(copy.attempts)).toBeVisible();
    expect(within(first).getByText('2')).toBeVisible();
    expect(fourth.querySelector('details')).not.toHaveAttribute('open');
    fireEvent.click(fourth.querySelector('summary')!);
    expect(within(fourth).getByText(copy.failedMeaning)).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
    expect(readAction).not.toHaveBeenCalled();
  });

  it('keeps an opened row with its person when a refresh puts another one before it', () => {
    const earlier = { ...held, name: 'Lir Uka', periodEnd: '2027-01-20' };
    const { rerenderPanel } = mount(copy.locale, { rows: [held, held], hasMore: false });
    fireEvent.click(screen.getAllByTestId('renewal-notice-row')[0].querySelector('summary')!);
    rerenderPanel({ rows: [held, earlier, held], hasMore: false });
    const rows = screen.getAllByTestId('renewal-notice-row');
    expect(rows[0]).toHaveTextContent(earlier.name);
    expect(rows.map(row => row.querySelector('details')!.open)).toEqual([false, true, false]);
  });

  it('renders empty and no row actions', () => {
    mount(copy.locale, empty);
    expect(screen.getByText(copy.empty)).toBeVisible();
    expect(screen.queryByTestId('renewal-notice-row')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says when more results exist and shows all supplied rows', () => {
    const rows = Array.from({ length: 50 }, (_, index) => ({
      ...failed,
      name: `Vesa Leka ${index + 1}`,
    }));
    mount(copy.locale, { rows, hasMore: true });
    expect(screen.getByText(copy.overflow)).toBeVisible();
    expect(screen.getAllByTestId('renewal-notice-row')).toHaveLength(50);
  });

  it.each([
    { state: 'company only', next: companyOnly, text: failed.company },
    { state: 'empty', next: empty, text: copy.empty },
    { state: 'error', next: 'error', text: copy.error },
    { state: 'denied', next: 'denied', text: null },
  ] as const)('replaces a visible person on refresh to $state', ({ next, text }) => {
    const { rerenderPanel } = mount(copy.locale, named);
    expect(screen.getByText(held.name)).toBeVisible();
    expect(screen.getByRole('link')).toHaveAttribute('href', held.profileHref);

    rerenderPanel(next);

    expect(screen.queryByText(held.name)).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    if (text === null) expect(screen.queryByTestId('renewal-notice-panel')).toBeNull();
    else expect(screen.getByText(text)).toBeVisible();
  });

  it('ignores a retry answer that arrives after a server refresh', async () => {
    type Answer = Awaited<ReturnType<Props['readAction']>>;
    let resolve: (answer: Answer) => void = () => {};
    const response = new Promise<Answer>(done => {
      resolve = done;
    });
    const read = vi.fn<Props['readAction']>().mockReturnValue(response);
    const { rerenderPanel } = mount(copy.locale, 'error', read);
    fireEvent.click(screen.getByRole('button', { name: copy.retry }));
    expect(read).toHaveBeenCalledExactlyOnceWith({});

    rerenderPanel(companyOnly);
    await act(() => {
      resolve({ success: true, data: named });
      return response;
    });

    expect(screen.queryByText(held.name)).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText(failed.company)).toBeVisible();
  });

  it('retries the read, waits for the answer, and returns focus to the heading', async () => {
    type Answer = Awaited<ReturnType<Props['readAction']>>;
    let resolve: (answer: Answer) => void = () => {};
    const response = new Promise<Answer>(done => {
      resolve = done;
    });
    const read = vi.fn<Props['readAction']>().mockReturnValue(response);
    const { rerenderPanel } = mount(copy.locale, 'error', read);
    expect(screen.getByText(copy.error)).toBeVisible();
    const retry = screen.getByRole('button', { name: copy.retry });
    retry.focus();
    fireEvent.click(retry);
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('status')).toHaveTextContent(copy.loading);
    fireEvent.click(retry);
    expect(read).toHaveBeenCalledExactlyOnceWith({});
    await act(() => {
      resolve({ success: true, data: { rows: [held], hasMore: false } });
      return response;
    });
    expect(screen.queryByText(copy.error)).toBeNull();
    expect(screen.getByText(held.name)).toBeVisible();
    expect(screen.getByRole('heading', { name: copy.title })).toHaveFocus();

    rerenderPanel('error');
    expect(screen.getByText(copy.error)).toBeVisible();
    expect(screen.queryByText(held.name)).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('keeps an error retryable and hides the panel when the next read is denied', async () => {
    const read = vi
      .fn<Props['readAction']>()
      .mockRejectedValueOnce(new Error('internal'))
      .mockResolvedValueOnce({ success: false, code: 'FORBIDDEN', error: 'Forbidden' });
    mount(copy.locale, 'error', read);
    const retry = screen.getByRole('button', { name: copy.retry });
    fireEvent.click(retry);
    await waitFor(() => expect(retry).toHaveAttribute('aria-disabled', 'false'));
    expect(screen.getByText(copy.error)).toBeVisible();
    expect(screen.queryByText('internal')).toBeNull();
    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByTestId('renewal-notice-panel')).toBeNull());
  });
});
