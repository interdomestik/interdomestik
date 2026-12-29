import AgentClientProfilePage from '@/app/[locale]/(agent)/agent/clients/[id]/page';
import AgentMemberDetailPage from '@/app/[locale]/(agent)/agent/members/[memberId]/page';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('@/features/agent/clients/components/AgentClientDetailV2Page', () => ({
  AgentClientDetailV2Page: ({ backHref }: { backHref: string }) => <a href={backHref}>Back</a>,
}));

it('returns the MK member profile to Members with the original search', async () => {
  render(
    await AgentMemberDetailPage({
      params: Promise.resolve({ locale: 'mk', memberId: 'member' }),
      searchParams: Promise.resolve({ q: 'Ана & Бојан' }),
    })
  );
  const href = screen.getByRole('link', { name: 'Back' }).getAttribute('href') ?? '';
  const url = new URL(href, 'https://example.test');
  expect(url.pathname).toBe('/agent/members');
  expect(url.searchParams.get('q')).toBe('Ана & Бојан');
});

it.each([
  [{ search: 'name', filter: 'renewals' }, '/agent/clients?search=name&filter=renewals'],
  [{ from: 'home' }, '/agent#agent-preview-list'],
  [{ from: '//elsewhere.test', filter: ['renewals', 'other'] }, '/agent/clients'],
])('returns a client profile to the fixed admitted source for %j', async (query, href) => {
  render(
    await AgentClientProfilePage({
      params: Promise.resolve({ locale: 'sq', id: 'client' }),
      searchParams: Promise.resolve(query),
    })
  );
  expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', href);
});
