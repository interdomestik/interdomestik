import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import adminMessages from '@/messages/sq/admin-claims.json';
import claimMessages from '@/messages/sq/claims.json';

import type { ClaimOperationalRow } from '../types';
import { ClaimsOperationalList } from './ClaimsOperationalList';

const state = vi.hoisted(() => ({ query: '' }));

vi.unmock('next-intl');
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(state.query) }));
vi.mock('@/i18n/routing', () => ({ Link: (props: ComponentProps<'a'>) => <a {...props} /> }));

const claim = (over: Partial<ClaimOperationalRow>): ClaimOperationalRow => ({
  id: 'claim-1',
  code: 'CLM-0001',
  claimNumber: 'CLM-0001',
  title: 'Dëm nga uji',
  lifecycleStage: 'processing',
  stageStartedAt: null,
  daysInStage: 0,
  ownerRole: 'staff',
  ownerName: null,
  assigneeId: null,
  isStuck: false,
  hasSlaBreach: false,
  isUnassigned: true,
  waitingOn: 'staff',
  hasCashPending: false,
  memberId: 'member-synthetic',
  memberNumber: null,
  memberName: 'Anëtar Demo',
  memberEmail: 'member@example.test',
  branchCode: null,
  agentName: null,
  originType: 'portal',
  originRefId: null,
  originDisplayName: null,
  category: null,
  status: 'submitted',
  updatedAt: new Date('2026-12-23T10:00:00Z'),
  ...over,
});

const show = (...claims: ClaimOperationalRow[]) =>
  render(
    <NextIntlClientProvider
      locale="sq"
      messages={{ ...adminMessages, ...claimMessages }}
      timeZone="Europe/Skopje"
    >
      <ClaimsOperationalList claims={claims} />
    </NextIntlClientProvider>
  );
const cards = () => screen.getAllByTestId('claim-operational-card');

beforeEach(() => {
  state.query = '';
});

describe('ClaimsOperationalList', () => {
  it.each([
    { id: 'claim-1', href: '/admin/claims/claim-1' },
    { id: 'a/b?c#d%e', href: '/admin/claims/a%2Fb%3Fc%23d%25e' },
    // `number` alone is a plain id: /admin/claims/number has no one-segment page.
    { id: 'number', href: '/admin/claims/number' },
  ])('opens $href by the one link of the row, named by the case', ({ id, href }) => {
    show(claim({ id }));

    const row = within(cards()[0]);
    expect(row.getAllByRole('link')).toHaveLength(1);
    expect(row.getByRole('link', { name: 'Dëm nga uji' })).toHaveAttribute('href', href);
    expect(row.queryByRole('button')).toBeNull();
    expect(cards()[0]).not.toHaveAttribute('tabindex');
  });

  it.each(['', '.', '..'])('shows id %j without a link', id => {
    show(claim({ id }));

    expect(within(cards()[0]).getByText('CLM-0001')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it.each([
    { title: 'CLM-0001', claimNumber: 'CLM-0001', name: 'CLM-0001' },
    { title: '     ', claimNumber: 'CLM-0001', name: 'CLM-0001' },
    { title: '     ', claimNumber: null, name: 'Rasti' },
  ])('names the link of title "$title" and shows the number once', ({ name, ...facts }) => {
    show(claim({ ...facts, category: null }));
    expect(screen.getByRole('link', { name })).toHaveTextContent(name);
    expect(within(cards()[0]).getAllByText(name)).toHaveLength(1);
  });

  it.each([
    ['injury', 'Mjekësor'],
    ['invalidity', 'Mjekësor'],
    [' Vehicle ', 'Automjet'],
  ])('names the category %s in the words of the catalogue', (category, word) => {
    show(claim({ category }));
    expect(within(cards()[0]).getByText(word)).toBeInTheDocument();
  });

  it.each(['unheard_of', 'constructor', 'toString', '__proto__', 'constructor.name', 'a.b', ' '])(
    'never shows the key of the category "%s", which has no name',
    category => {
      show(claim({ claimNumber: null, category }));
      expect(screen.getByTestId('claim-identity')).toHaveTextContent(/^Dëm nga uji$/);
    }
  );

  it('leaves out what is missing: no dash, no title in place of the number, no "0d"', () => {
    show(claim({ code: 'Dëm nga uji', claimNumber: null, updatedAt: null }));

    expect(screen.getAllByText(/Dëm nga uji/)).toHaveLength(1);
    expect(cards()[0]).not.toHaveTextContent(/—|Asnjë|\bd\b|ditë|Përditësuar/);
  });

  it('shows every fact of the case once', () => {
    show(
      claim({
        ownerName: 'Drita Demo',
        daysInStage: 9,
        hasSlaBreach: true,
        branchCode: 'KS-D',
        diasporaCountry: 'DE',
        category: 'vehicle',
      })
    );

    const text = cards()[0].textContent ?? '';
    for (const fact of [
      'CLM-0001',
      'Automjet',
      'Veprim stafi — Drita Demo',
      'Me vonesë',
      'Procesim',
      '9 ditë në këtë fazë',
      'Anëtar Demo',
      'KS-D · Portali · Diaspora / Kartoni i Gjelbër (DE)',
      'Përditësuar 23.12.2026',
    ]) {
      expect(text.split(fact), fact).toHaveLength(2);
    }
    const row = within(cards()[0]);
    expect(row.getByTestId('claim-identity')).toHaveTextContent('CLM-0001 · Automjet');
    expect(row.getAllByRole('cell').map(cell => cell.dataset.officeColumn)).toEqual([
      'turn',
      'updated',
      'title',
      'step',
      'phase',
      'member',
    ]);
    expect(row.getAllByRole('cell')[4]).toHaveTextContent('Procesim9 ditë në këtë fazë');
    expect(row.getByTestId('state-spine')).toHaveTextContent('Procesim9 ditë në këtë fazë');
    expect(row.getAllByRole('link')).toEqual([row.getByRole('link', { name: 'Dëm nga uji' })]);
  });

  it('puts the cases under who acts now', () => {
    show(
      claim({ id: '1', title: 'Pa njeri' }),
      claim({ id: '2', title: 'Me staf', ownerName: 'Drita Demo' }),
      claim({ id: '3', title: 'Te anëtari', status: 'verification' }),
      claim({ id: '4', title: 'I mbyllur', status: 'resolved' })
    );

    const headings = screen.getAllByRole('rowheader').map(heading => heading.textContent);
    expect(headings).toEqual([
      'Në pritje të stafit',
      'Në pritje të anëtarit',
      'Raste të pacaktuara',
      'Raste të mbyllura',
    ]);
    expect(screen.getAllByRole('link').map(link => link.textContent)).toEqual([
      'Me staf',
      'Te anëtari',
      'Pa njeri',
      'I mbyllur',
    ]);
    expect(within(cards()[2]).getByText('Caktoni një përgjegjës')).toBeInTheDocument();
  });

  it.each([
    'search=ana',
    'status=draft',
    'assigned=unassigned',
    'diaspora=diaspora',
    'lifecycle=legal',
  ])('offers the way out of the filters when nothing fits %s', query => {
    state.query = query;
    show();
    expect(screen.getByRole('heading')).toHaveTextContent('Nuk ka raste për këtë filtër.');
    expect(screen.getByRole('link', { name: 'Hiqni filtrat' })).toHaveAttribute(
      'href',
      '/admin/claims'
    );
  });

  // The read acts on none of these, so nothing was filtered.
  it.each([
    'view=list&page=1',
    'search=%20%20%20',
    'assigned=all',
    'assigned=me',
    'status=all',
    'diaspora=all',
    'lifecycle=constructor',
  ])('tells an empty list from a filtered one for %s', query => {
    state.query = query;
    show();
    expect(screen.getByRole('heading')).toHaveTextContent('Nuk ka ende raste.');
    expect(screen.queryByRole('link')).toBeNull();
  });
});
