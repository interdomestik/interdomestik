import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import claims from '@/messages/sq/claims.json';
import messages from '@/messages/sq/dashboard.json';

import { asksForChassisPhoto } from './member-home-case';
import { MemberHomeSecondaryCase } from './member-home-secondary-case';
import { MemberPortalFrame } from './member-portal-frame';
import { PortalCasesRegion } from './member-portal-runtime';
import { copy, request, summaries } from './member-portal-runtime-test-support';
import { MemberTurn } from './member-turn-region';

vi.unmock('next-intl');
vi.mock('@/i18n/routing', () => ({
  getPathname: ({ href, locale }: { href: string; locale: string }) => `/${locale}${href}`,
  Link: ({ prefetch: _prefetch, ...props }: ComponentProps<'a'> & { prefetch?: boolean }) => (
    <a {...props} data-router-link="true" />
  ),
}));

const portal = messages.dashboard.portal;
const home = {
  ...copy.home,
  ...portal.home,
  more: messages.dashboard.member_assistance.bottomNav.more,
  greeting: 'Mirë se vini, Liridona!',
};
const copySQ = {
  ...copy,
  home,
  navigation: { ...copy.navigation, membership: portal.navigation.membership },
};
const turnCopy = { ...portal.member_turn, office_time_zone: 'Ora e Shkupit' };

const cases = [
  { ...summaries[0]!, title: 'Xhami i përparmë i thyer', status: 'verification' as const },
  {
    ...summaries[1]!,
    title: 'Dëm nga uji në banesë',
    status: 'evaluation' as const,
    nextStep: 'team_review' as const,
  },
];
const withTitle = (requestedInformation: string) =>
  Promise.resolve({
    ok: true as const,
    request: { ...request, requestedInformation, dueAt: '2096-12-05T23:30:00.000Z' },
  });

describe('member home view', () => {
  it.each([
    ['Foto e numrit të shasisë', true],
    ['Shtoni të dhënat e rastit', false],
    ['Raport për numrin e shasisë', false],
    ['Mos dërgoni foto të shasisë', false],
    ['  MUNGON FOTOJA E SHASISË!  '.normalize('NFD'), true],
    ['Потребна е фотографија од бројот на шасијата.', true],
    ['Недостига фотографија на бројот на шасијата', true],
    ['A photograph of the chassis number.', true],
    ['Photo of the VIN!', true],
    ['Ein Foto der Fahrgestellnummer', true],
    ['Fotografija broja šasije', true],
    ['Photo of the VIN!!', false],
    ['Please send a photo of the VIN', false],
    ['Photo of the VIN and registration', false],
    ['Foto  e shasisë', false],
  ] as const)('classifies the complete chassis photo title %s as %s', (title, expected) => {
    expect(asksForChassisPhoto({ requestedInformation: title })).toBe(expected);
  });

  it('shows the chassis request, the secondary case and the ordered quick entries', async () => {
    const turnPromise = withTitle('Foto e numrit të shasisë');
    const { request: pending } = await turnPromise;
    const secondary = await MemberHomeSecondaryCase({
      copy: copySQ,
      promise: Promise.resolve(cases),
      turnPromise,
    });
    render(
      <NextIntlClientProvider locale="sq" messages={claims} timeZone="UTC">
        <MemberPortalFrame
          copy={copySQ}
          actionsRegion={null}
          caseRegion={
            <>
              <MemberTurn
                copy={turnCopy}
                home={home}
                locale="sq"
                request={pending}
                caseHeading={<h2>{cases[0]?.title}</h2>}
              />
              {secondary}
            </>
          }
        />
      </NextIntlClientProvider>
    );
    const view = screen.getByTestId('member-home-view');
    expect(within(view).getByRole('heading', { level: 1 })).toHaveTextContent(home.greeting);
    const task = within(screen.getByTestId('member-turn'));
    expect(task.getByTestId('member-chassis-art')).toHaveAttribute('aria-hidden', 'true');
    expect(task.getByText(home.chassis_missing)).toBeVisible();
    expect(task.getByText(home.chassis_hint)).toBeVisible();
    expect(task.getAllByRole('link')).toHaveLength(1);
    const next = task.getByRole('link', { name: home.add_photo });
    const pageLinks = within(view).getAllByRole('link');
    expect(pageLinks.filter(link => !link.hasAttribute('data-router-link'))).toEqual([next]);
    expect(next).toHaveAttribute('href', '/sq/member/claims/claim-1/upload?request=r&step=next');
    const second = within(screen.getByTestId('member-secondary-case'));
    expect(second.getByRole('heading')).toHaveTextContent('Dëm nga uji në banesë');
    expect(second.getByText(home.office_assessment)).toBeVisible();
    expect(second.queryByTestId('case-phase-small')).not.toBeInTheDocument();
    expect(second.queryByText(claims.claims.memberCase.phase.assessment)).not.toBeInTheDocument();
    expect(second.getByRole('link', { name: home.view_progress })).toHaveAttribute(
      'href',
      '/member/claims/claim-2'
    );
    const quick = screen.getByRole('list', { name: home.quick_access });
    expect(
      within(quick)
        .getAllByRole('link')
        .map(link => link.getAttribute('href'))
    ).toEqual(['/member/claim-report', '/member/claims', '/member/membership']);
    const walker = document.createTreeWalker(view, NodeFilter.SHOW_TEXT);
    let words = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (parent?.closest('.sr-only, svg')) continue;
      if (parent?.closest('details:not([open])') && !parent.closest('summary')) continue;
      words += [...(node.textContent ?? '').matchAll(/[\p{L}\p{N}][^\s]*/gu)].length;
    }
    expect(words).toBeLessThanOrEqual(60);
  });

  it.each([
    'Shtoni të dhënat e rastit',
    'Raport për numrin e shasisë',
    'Mos dërgoni foto të shasisë',
  ])('keeps office text for a request that is not a confirmed chassis photo: %s', async title => {
    const { request: pending } = await withTitle(title);
    render(<MemberTurn copy={turnCopy} home={home} locale="sq" request={pending} />);
    expect(screen.getByText(pending.requestedInformation)).toBeVisible();
    expect(screen.getByText(pending.explanationForMember)).toBeVisible();
    expect(screen.queryByTestId('member-chassis-art')).not.toBeInTheDocument();
    expect(screen.getByTestId('member-document-art')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByText(home.chassis_hint)).not.toBeInTheDocument();
  });

  it('keeps the all-cases link inside More at the existing threshold and labels a second pending case', async () => {
    const turnPromise = Promise.resolve({
      ok: true as const,
      request: { ...request, waitingClaimIds: ['claim-1', 'claim-2'] },
    });
    const otherCases = [
      { ...cases[0]!, id: 'claim-3' },
      { ...cases[0]!, id: 'claim-4' },
    ];
    for (const remainder of [otherCases.slice(0, 1), otherCases]) {
      const props = {
        copy: copySQ,
        promise: Promise.resolve([...cases, ...remainder]),
        turnPromise,
      };
      const view = render(
        <NextIntlClientProvider locale="sq" messages={claims} timeZone="UTC">
          <MemberPortalFrame
            copy={copySQ}
            caseRegion={await MemberHomeSecondaryCase({
              ...props,
              copy: { ...copySQ, home: { ...home, your_turn: turnCopy.title } },
            })}
            actionsRegion={await PortalCasesRegion({ ...props, locale: 'sq' })}
          />
        </NextIntlClientProvider>
      );
      const secondary = within(screen.getByTestId('member-secondary-case'));
      expect(secondary.getByText(turnCopy.title)).toBeVisible();
      expect(secondary.getByRole('link', { name: home.view_progress })).toHaveAttribute(
        'href',
        '/member/claims/claim-2'
      );
      const more = screen.getByTestId('member-home-more');
      fireEvent.click(within(more).getByText(home.more));
      expect(more).toHaveAttribute('open');
      expect(
        within(more).getAllByTestId('case-phase-small')[0]?.querySelectorAll('[data-mark]')
      ).toHaveLength(5);
      if (remainder.length === 2) {
        const allCases = screen.getByRole('link', { name: new RegExp(home.all_cases) });
        expect(more).toContainElement(allCases);
        expect(allCases).toHaveAttribute('href', '/member/claims');
      } else {
        expect(
          screen.queryByRole('link', { name: new RegExp(home.all_cases) })
        ).not.toBeInTheDocument();
      }
      view.unmount();
    }
  });

  it('fits a long first name into one greeting and keeps the membership entry out of sales', () => {
    const name = 'Veronika'.repeat(18);
    render(
      <MemberPortalFrame
        copy={{ ...copySQ, home: { ...home, greeting: `Mirë se vini, ${name}!` } }}
        actionsRegion={null}
        caseRegion={null}
      />
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(name);
    const quick = screen.getByRole('list', { name: home.quick_access });
    expect(
      within(quick)
        .getAllByRole('link')
        .map(link => link.getAttribute('href'))
    ).toEqual(['/member/claim-report', '/member/claims', '/member/membership']);
    expect(screen.getByTestId('member-home-more')).not.toHaveAttribute('open');
  });
});
