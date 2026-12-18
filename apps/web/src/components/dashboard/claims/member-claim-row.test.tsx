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
import { MemberClaimRow } from './member-claim-row';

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
              locale={locale}
              formatCategory={() => 'Vehicle'}
              claim={{
                id: 'claim-1',
                title: 'Kërkesë për dëmshpërblim – Automjet',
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
    expect(link).toHaveAccessibleName('Kërkesë për dëmshpërblim – Automjet');
    expect(link).toHaveClass('max-md:min-h-14', 'max-md:w-full', 'dark:max-md:text-foreground');
    expect(link).toHaveAttribute('href', '/member/claims/claim-1');
    expect(link).toHaveClass('font-semibold', 'min-h-11', '[overflow-wrap:anywhere]');
    expect(link).not.toHaveClass('md:truncate');
    expect(link).not.toHaveClass('bg-[hsl(var(--primary))]');
    const cells = screen.getAllByRole('cell');
    expect(cells).toHaveLength(6);
    for (const [i, label] of (
      ['status', 'company', 'category', 'amount', 'created'] as const
    ).entries()) {
      const phoneLabel = cells[i + 1]?.querySelector('[aria-hidden="true"]');
      expect(phoneLabel).toHaveTextContent(messages.claims.table[label]);
      expect(phoneLabel).toHaveClass('md:hidden');
      expect(cells[i + 1]).toHaveClass('flex', 'md:table-cell');
    }
    expect(screen.getByText('Company with a long name')).toBeInTheDocument();
    expect(screen.getByText(messages.claims.status.submitted)).toBeInTheDocument();
    expect(cells[4]).toHaveTextContent('-');
    expect(cells[5]).toHaveTextContent('-');
    for (const cell of [cells[4], cells[5]]) {
      expect(cell).toHaveAccessibleName(messages.claims.table.unavailable);
    }
  });
});
