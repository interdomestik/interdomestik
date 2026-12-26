import { CasePhase } from '@/components/case-phase/CasePhase';
import { render, screen } from '@testing-library/react';
import { Table, TableBody } from '@interdomestik/ui';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import en from '@/messages/en/claims.json';
import sq from '@/messages/sq/claims.json';
import mk from '@/messages/mk/claims.json';
import sr from '@/messages/sr/claims.json';
import de from '@/messages/de/claims.json';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { MEMBER_CLAIMS_STATIC_ROUTES, MemberClaimRow } from './member-claim-row';

vi.unmock('next-intl');
vi.mock('@/i18n/routing', () => ({ Link: (props: ComponentProps<'a'>) => <a {...props} /> }));

describe('member claim cards', () => {
  it.each([
    { locale: 'en', messages: en },
    { locale: 'sq', messages: sq },
    { locale: 'mk', messages: mk },
    { locale: 'sr', messages: sr },
    { locale: 'de', messages: de },
  ])('preserves all fields and one detail link in $locale', ({ locale, messages }) => {
    render(
      <NextIntlClientProvider locale={locale} messages={messages}>
        <Table>
          <TableBody>
            <MemberClaimRow
              phase={<CasePhase phase="sent" turn="office" size="small" />}
              locale={locale}
              formatCategory={() => 'Vehicle'}
              claim={{
                id: 'claim-1',
                title: 'Kërkesë për dëmshpërblim pas aksidentit në rrugën kryesore',
                companyName: 'Company with a long name',
                category: 'auto',
                status: 'submitted',
                claimAmount: null,
                currency: 'EUR',
                createdAt: null,
                updatedAt: null,
              }}
            />
          </TableBody>
        </Table>
      </NextIntlClientProvider>
    );
    const link = screen.getByRole('link');
    expect(link).toHaveAccessibleName('Kërkesë për dëmshpërblim pas aksidentit në rrugën kryesore');
    expect(screen.getByText('Kërkesë për dëmshpërblim pas aksidentit në rrugën…')).toHaveClass(
      'min-[900px]:hidden'
    );
    expect(link).toHaveClass('min-h-14', 'w-full', 'dark:text-foreground');
    expect(link).toHaveAttribute('href', '/member/claims/claim-1');
    expect(link).toHaveClass('font-semibold', 'min-[900px]:min-h-11', '[overflow-wrap:anywhere]');
    expect(link).not.toHaveClass('truncate');
    expect(link).not.toHaveClass('min-[900px]:truncate');
    expect(link).not.toHaveClass('bg-[hsl(var(--primary))]');
    const cells = screen.getAllByRole('cell');
    expect(cells).toHaveLength(6);
    for (const [i, label] of (
      ['status', 'company', 'category', 'amount', 'created'] as const
    ).entries()) {
      const phoneLabel = cells[i + 1]?.querySelector('[aria-hidden="true"]');
      expect(phoneLabel).toHaveTextContent(messages.claims.table[label]);
      expect(phoneLabel).toHaveClass('min-[900px]:hidden');
      expect(cells[i + 1]).toHaveClass(
        label === 'status' ? 'flex' : 'hidden',
        'min-[900px]:table-cell'
      );
      expect(cells[i + 1]).not.toHaveClass('justify-between');
    }
    // On a phone the phase follows the title and stands without a visible status label.
    expect(cells[0]).toContainElement(link);
    expect(cells[1]?.querySelector('[aria-hidden="true"]')).toHaveClass('sr-only');
    expect(screen.getByText('Company with a long name')).toBeInTheDocument();
    expect(screen.getByText(messages.claims.memberCase.phase.sent)).toBeVisible();
    const phase = screen.getByTestId('case-phase-small');
    expect(phase).toHaveAttribute('data-tone', 'office');
    expect(phase.querySelectorAll('[data-mark]')).toHaveLength(5);
    expect(cells[4]).toHaveTextContent('-');
    expect(cells[5]).toHaveTextContent('-');
    for (const cell of [cells[4], cells[5]]) {
      expect(cell).toHaveAccessibleName(messages.claims.table.unavailable);
    }
  });

  it.each([
    { id: 'claim-1', href: '/member/claims/claim-1' },
    {
      id: 'synthetic/a?b#c%d e&f=ë',
      href: '/member/claims/synthetic%2Fa%3Fb%23c%25d%20e%26f%3D%C3%AB',
    },
  ])('links $id to the member case as one encoded segment', ({ id, href }) => {
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <Table>
          <TableBody>
            <MemberClaimRow
              phase={<CasePhase phase="sent" turn="office" size="small" />}
              locale="en"
              formatCategory={() => 'Vehicle'}
              claim={{
                id,
                title: 'Synthetic case',
                companyName: null,
                category: null,
                status: 'submitted',
                claimAmount: null,
                currency: 'EUR',
                createdAt: null,
                updatedAt: null,
              }}
            />
          </TableBody>
        </Table>
      </NextIntlClientProvider>
    );
    const link = screen.getByRole('link', { name: 'Synthetic case' });
    expect(link).toHaveAttribute('href', href);
    const segment = link.getAttribute('href')?.slice('/member/claims/'.length) ?? '';
    expect(segment).not.toContain('/');
    expect(decodeURIComponent(segment)).toBe(id);
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  function renderCase(id: string) {
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <Table>
          <TableBody>
            <MemberClaimRow
              phase={<CasePhase phase="sent" turn="office" size="small" />}
              locale="en"
              formatCategory={() => 'Vehicle'}
              claim={{
                id,
                title: 'Dot case',
                companyName: null,
                category: null,
                status: 'submitted',
                claimAmount: null,
                currency: 'EUR',
                createdAt: null,
                updatedAt: null,
              }}
            />
          </TableBody>
        </Table>
      </NextIntlClientProvider>
    );
  }

  it.each(['.', '..'])('shows the %s case title without a link that would leave the case', id => {
    // Even percent-encoded, a dot segment resolves away from the detail page.
    const resolved = new URL(`/sq/member/claims/${encodeURIComponent(id)}`, 'https://pilot.test');
    expect(resolved.pathname).not.toBe(`/sq/member/claims/${encodeURIComponent(id)}`);
    expect(resolved.pathname).toMatch(/^\/sq\/member\/(claims\/)?$/);
    renderCase(id);

    expect(screen.getByText('Dot case')).toBeVisible();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('keeps the link for an id that only contains dots beyond a dot segment', () => {
    renderCase('...');

    expect(screen.getByRole('link', { name: 'Dot case' })).toHaveAttribute(
      'href',
      '/member/claims/...'
    );
    expect(new URL('/sq/member/claims/...', 'https://pilot.test').pathname).toBe(
      '/sq/member/claims/...'
    );
  });

  // Every static route beside [id] under /member/claims, read from the app directory.
  const staticSiblings = readdirSync(
    path.resolve(import.meta.dirname, '../../../app/[locale]/(app)/member/claims'),
    { withFileTypes: true }
  )
    .filter(entry => entry.isDirectory() && !/^[[(_@]/.test(entry.name))
    .map(entry => entry.name);

  it('knows every static sibling route of the case detail', () => {
    expect(staticSiblings).toContain('new');
    expect(new Set(MEMBER_CLAIMS_STATIC_ROUTES)).toEqual(new Set(staticSiblings));
  });

  it.each(staticSiblings)('shows the %s case title without a link to that static page', id => {
    renderCase(id);

    expect(screen.getByText('Dot case')).toBeVisible();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('keeps the link for an id that only resembles a static route', () => {
    renderCase('New');

    expect(screen.getByRole('link', { name: 'Dot case' })).toHaveAttribute(
      'href',
      '/member/claims/New'
    );
  });
});
