import { formatPilotDateTime } from '@/lib/utils/date';
import agent from '@/messages/sq/agent-claims.json';
import claims from '@/messages/sq/claims.json';
import common from '@/messages/sq/common.json';
import type { ComponentProps } from 'react';
import { render, screen, within } from '@testing-library/react';
import { createTranslator, NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import { StaffClaimsRow } from './staff-claims-row';

vi.unmock('next-intl');
vi.mock('@/i18n/routing', () => ({
  Link: ({ prefetch: _prefetch, ...props }: ComponentProps<'a'> & { prefetch?: boolean }) => (
    <a {...props} />
  ),
}));

const locale = 'sq';
const dueAt = '2026-09-28T09:00:00.000Z';
const messages = { ...claims, ...common, ...agent };
const tClaims = createTranslator({ locale, messages, namespace: 'agent-claims.claims' });

it('keeps the case, phase, person, awaited information and deadline on the phone', () => {
  render(
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Skopje">
      <table>
        <tbody>
          <StaffClaimsRow
            claim={{
              id: 'claim-1',
              title: 'Xham i thyer',
              claimNumber: 'CLM-77',
              staffId: 'staff-1',
              status: 'verification',
              stageLabel: 'Verification',
              companyName: null,
              isDiasporaOrigin: false,
              diasporaCountry: null,
              memberNumber: 'MEM-66',
              memberName: 'Arta Demo',
              updatedAt: dueAt,
            }}
            heading="h3"
            currentStaffId="staff-1"
            locale={locale}
            attention={{ nextActor: 'member', overdueFollowUpDueAt: dueAt }}
            tClaims={tClaims as (key: string, values?: Record<string, string | number>) => string}
          />
        </tbody>
      </table>
    </NextIntlClientProvider>
  );

  const row = screen.getByTestId('staff-claims-row');
  expect(row).toHaveTextContent('CLM-77');
  expect(row).toHaveTextContent('MEM-66');
  const compact = row.cloneNode(true) as HTMLElement;
  compact.querySelectorAll('[data-office-desktop], .sr-only').forEach(fact => fact.remove());
  expect(within(compact).getByRole('link', { name: 'Xham i thyer' })).toHaveAttribute(
    'href',
    '/staff/claims/claim-1'
  );
  expect(within(compact).getByTestId('case-phase-small')).toHaveTextContent('Kontroll');
  expect(compact).toHaveTextContent('Arta Demo');
  expect(within(compact).getByTestId('staff-claim-overdue-follow-up')).toHaveTextContent(
    `Informacioni i nevojshëm · Anëtar · ${formatPilotDateTime(dueAt, locale, '')}`
  );
  expect(compact).not.toHaveTextContent(/CLM-77|MEM-66|Pa përgjegjës/);
  const facts = Array.from(compact.querySelectorAll('td'), cell => cell.textContent);
  expect(facts.join(' ').match(/[\p{L}\p{N}][^\s]*/gu)?.length).toBeLessThanOrEqual(18);
});
