import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  setRequestLocaleMock: vi.fn(),
  verificationOpsCenterPageMock: vi.fn(() => null),
  leadDuplicatesPageMock: vi.fn((_props: { state: string }) => null),
}));

vi.mock('next-intl/server', () => ({
  setRequestLocale: hoisted.setRequestLocaleMock,
  getTranslations: () => Promise.resolve((key: string) => key),
}));

vi.mock('@/features/admin/verification/components/v2/VerificationOpsCenterPage', () => ({
  default: hoisted.verificationOpsCenterPageMock,
}));

vi.mock('@/features/admin/lead-duplicates/components/LeadDuplicatesLink', () => ({
  LeadDuplicatesLink: () => null,
}));

vi.mock('@/features/admin/lead-duplicates/components/LeadDuplicatesPage', () => ({
  LeadDuplicatesPage: hoisted.leadDuplicatesPageMock,
}));

vi.mock('@/i18n/routing', () => ({
  Link: ({ href, children }: { href: string; children: string }) => <a href={href}>{children}</a>,
}));

import AdminLeadsPage from './page';

describe('AdminLeadsPage', () => {
  it('sets the request locale before rendering the verification surface', async () => {
    const view = await AdminLeadsPage({
      params: Promise.resolve({ locale: 'mk' }),
      searchParams: Promise.resolve({ view: 'queue' }),
    });
    renderToStaticMarkup(view);

    expect(hoisted.setRequestLocaleMock).toHaveBeenCalledWith('mk');
    expect(hoisted.verificationOpsCenterPageMock).toHaveBeenCalledTimes(1);
    expect(hoisted.setRequestLocaleMock.mock.invocationCallOrder[0]).toBeLessThan(
      hoisted.verificationOpsCenterPageMock.mock.invocationCallOrder[0]
    );
  });

  it('returns to the audit page with the original filters and cursor', async () => {
    const query = {
      action: 'cash.payment_recorded',
      from: '2026-12-01',
      to: '2026-12-31',
      beforeCreatedAt: '2026-12-08T08:00:00.000001Z',
      beforeId: 'previous-row',
    };
    const view = await AdminLeadsPage({
      params: Promise.resolve({ locale: 'mk' }),
      searchParams: Promise.resolve({ ...query, audit: '1', selected: 'attempt-7' }),
    });
    document.body.innerHTML = renderToStaticMarkup(view);
    const link = document.querySelector('a');
    expect(link?.pathname).toBe('/admin/audit-log');
    expect(Object.fromEntries(new URLSearchParams(link?.search))).toEqual(query);
  });

  it.each([
    [undefined, 'pending'],
    ['resolved', 'resolved'],
    ['anything', 'pending'],
  ])('routes view=duplicates (state %s) to the duplicate review as %s', async (state, expected) => {
    hoisted.verificationOpsCenterPageMock.mockClear();
    const view = await AdminLeadsPage({
      params: Promise.resolve({ locale: 'sq' }),
      searchParams: Promise.resolve({ view: 'duplicates', state }),
    });
    renderToStaticMarkup(view);

    expect(hoisted.leadDuplicatesPageMock).toHaveBeenLastCalledWith(
      { state: expected, locale: 'sq' },
      undefined
    );
    expect(hoisted.verificationOpsCenterPageMock).not.toHaveBeenCalled();
  });
});
