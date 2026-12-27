import { formatPilotDate, formatPilotDateTime } from '@/lib/utils/date';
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
              staffId: 'staff-2',
              assigneeEmail: 'handler@example.test',
              status: 'verification',
              stageLabel: 'Verification',
              companyName: 'Sigurimi Demo',
              isDiasporaOrigin: true,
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
  const desktop = row.cloneNode(true) as HTMLElement;
  desktop.querySelectorAll('[data-office-phone]').forEach(fact => fact.remove());
  expect(within(desktop).getByTestId('staff-claim-reference')).toHaveTextContent('CLM-77');
  expect(within(desktop).getByText('#MEM-66')).toHaveAttribute('data-office-desktop');
  expect(within(desktop).getByTestId('staff-claim-assignment-state')).toHaveTextContent(
    'handler@example.test'
  );
  expect(within(desktop).getByTestId('staff-claim-origin-badge')).toHaveTextContent(
    tClaims('staff_queue.origin_badge')
  );
  expect(desktop.querySelector('[data-office-column="updated"]')).toHaveTextContent(
    formatPilotDate(dueAt, locale, '')
  );
  expect(desktop.querySelector('[data-office-column="phase"]')).toHaveTextContent('Sigurimi Demo');
  const compact = row.cloneNode(true) as HTMLElement;
  compact.querySelectorAll('[data-office-desktop], .sr-only').forEach(fact => fact.remove());
  expect(within(compact).getByRole('link', { name: 'Xham i thyer' })).toHaveAttribute(
    'href',
    '/staff/claims/claim-1'
  );
  expect(within(compact).getByTestId('case-phase-small')).toHaveTextContent('Kontroll');
  expect(compact).toHaveTextContent('Arta Demo');
  expect(compact).toContainElement(within(compact).getByText('Informacioni i nevojshëm'));
  expect(within(compact).getByTestId('staff-claim-deadline')).toHaveTextContent(
    `Afati i regjistruar · Anëtar · ${formatPilotDateTime(dueAt, locale, '')}`
  );
  expect(compact).not.toHaveTextContent(/CLM-77|MEM-66|Pa përgjegjës/);
  expect(compact).not.toHaveTextContent('handler@example.test');
  expect(within(compact).queryByTestId('staff-claim-origin-badge')).not.toBeInTheDocument();
  expect(compact.querySelector('[data-office-column="updated"]')).toBeNull();
  expect(within(compact).queryByText('Sigurimi Demo')).not.toBeInTheDocument();
  expect(compact).toContainElement(
    within(compact).getByTestId('case-phase-small').querySelector('strong > svg')
  );
  const facts = Array.from(compact.querySelectorAll('td'), cell =>
    Array.from(cell.childNodes, fact => fact.textContent).join(' ')
  );
  expect(facts.join(' ').match(/[\p{L}\p{N}][^\s]*/gu)?.length).toBeLessThanOrEqual(18);
});

it('shows the phase chip, case reference and one member name beside the task and deadline', () => {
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
              companyName: 'Sigurimi Demo',
              isDiasporaOrigin: false,
              diasporaCountry: null,
              memberNumber: 'MEM-66',
              memberName: 'Arta Demo',
              updatedAt: dueAt,
            }}
            heading="h3"
            currentStaffId="staff-1"
            locale={locale}
            picture
            attention={{
              nextActor: 'member',
              overdueFollowUpDueAt: null,
              task: 'await',
              deadline: { dueAt, source: 'member_request' },
            }}
            tClaims={tClaims as (key: string, values?: Record<string, string | number>) => string}
          />
        </tbody>
      </table>
    </NextIntlClientProvider>
  );

  const row = screen.getByTestId('staff-claims-row');
  const details = within(row);
  const phase = details.getByText('Kontroll');
  expect(phase.parentElement?.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  expect(details.queryByTestId('case-phase-small')).not.toBeInTheDocument();
  expect(details.getByTestId('staff-claim-reference')).toHaveTextContent('CLM-77');
  expect(details.getAllByText('Arta Demo')).toHaveLength(1);
  expect(row).not.toHaveTextContent('MEM-66');
  expect(row.querySelector('[data-office-column="updated"]')).toBeNull();
  expect(details.getByTestId('staff-claim-deadline')).toHaveTextContent('Afati i anëtarit');
  const action = within(details.getByTestId('staff-claims-task-link')).getByRole('link');
  expect(details.getAllByRole('link')).toEqual([action]);
  expect(details.getByRole('heading', { name: 'Xham i thyer' })).not.toContainElement(action);
  expect(action).toHaveAttribute('href', '/staff/claims/claim-1#staff-claim-requests');
});
