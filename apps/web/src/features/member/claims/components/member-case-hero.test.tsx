import { render, screen, within } from '@testing-library/react';
import {
  deriveCaseCompanionNextStep,
  type PublicInformationRequest,
} from '@interdomestik/domain-claims';
import { describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import claims from '@/messages/sq/claims.json';
import tracking from '@/messages/sq/claims-tracking.json';
import dashboard from '@/messages/sq/dashboard.json';
import mkClaims from '@/messages/mk/claims.json';
import mkTracking from '@/messages/mk/claims-tracking.json';
import mkDashboard from '@/messages/mk/dashboard.json';
import { MemberCaseHero } from './member-case-hero';
import { memberCaseHeroState } from './member-case-hero-state';
import type { MemberClaimDetailOpsClaim } from './member-claim-detail-types';
import { resolveMemberCaseTurn } from './member-case-turn';

vi.unmock('next-intl');
vi.mock('@/i18n/routing', () => ({
  Link: (props: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props} />,
}));

const request: PublicInformationRequest = {
  requestId: 'request-1',
  requestedInformation: 'Fotoja e numrit të shasisë',
  explanationForMember: 'Kërkohet për kontrollin e dokumentit.',
  dueAt: '2000-01-01T10:00:00.000Z',
  createdAt: '1999-12-30T10:00:00.000Z',
  status: 'open',
  fulfilledAt: null,
  fulfilledDocumentId: null,
  slaPosture: 'incomplete',
  evidence: [],
  progress: 'awaiting_evidence',
};

type Status = MemberClaimDetailOpsClaim['status'];
function claimFor(status: Status, previous?: Status, erased = false): MemberClaimDetailOpsClaim {
  const date = '2000-01-02T10:00:00.000Z';
  return {
    id: 'case-1',
    status,
    title: 'Dëm në automjet',
    timeline: previous
      ? [
          {
            id: 'move-1',
            date,
            statusFrom: previous,
            statusTo: status,
            labelKey: '',
            note: null,
            isPublic: true,
          },
        ]
      : [],
    progressSummary: {
      latestUpdateAt: date,
      latestUpdateLabelKey: '',
      currentStatusLabelKey: '',
      latestUpdateNote: null,
      nextStepKey: '',
    },
    caseCompanionNextStep: deriveCaseCompanionNextStep({
      status,
      ...(erased && { piiStatus: 'erased_or_unavailable' }),
    }),
  } as MemberClaimDetailOpsClaim;
}

const messages = {
  sq: { ...claims, ...tracking, ...dashboard },
  mk: { ...mkClaims, ...mkTracking, ...mkDashboard },
};

function hero(
  claim: MemberClaimDetailOpsClaim,
  requests: PublicInformationRequest[] | null,
  locale: keyof typeof messages = 'sq'
) {
  render(
    <NextIntlClientProvider locale={locale} messages={messages[locale]} timeZone="Europe/Skopje">
      <MemberCaseHero
        claim={claim}
        turn={resolveMemberCaseTurn(requests)}
        hasPhaseLabel
        canUpload
      />
    </NextIntlClientProvider>
  );
  return screen.getByTestId('member-case-hero');
}

describe('member case head', () => {
  it('shows the stored deadline and a direct upload for the earliest request', () => {
    const later = { ...request, requestId: 'request-2', dueAt: '2000-01-02T10:00:00.000Z' };
    const card = hero(claimFor('verification'), [later, request]);
    expect(card).toHaveAttribute('data-state', 'you');
    expect(screen.getByTestId('member-case-turn-until')).toHaveTextContent(/^01\.01\.2000 11:00$/u);
    expect(screen.getByTestId('member-case-turn-until').querySelector('time')).toHaveAttribute(
      'datetime',
      request.dueAt
    );
    expect(within(card).getByText(claims.claims.memberCase.request.late)).toBeVisible();
    expect(within(card).getAllByRole('link')).toHaveLength(1);
    expect(
      within(card).getByRole('link', { name: dashboard.dashboard.portal.home.add_photo })
    ).toHaveAttribute('href', '/member/claims/case-1/upload?request=request-1');
  });

  const requestCopy = [
    {
      locale: 'sq',
      title: 'Fotoja e numrit të shasisë',
      sentence: 'Mungon fotoja e numrit të shasisë.',
      explanation: 'Për vlerësimin e dëmit.',
      freeText:
        'Dërgoni një kopje të plotë të raportit të servisit me datën dhe nënshkrimin e mekanikut.',
    },
    {
      locale: 'mk',
      title: 'Фотографија од бројот на шасијата',
      sentence: 'Недостига фотографија од бројот на шасијата.',
      explanation: 'За процена на штетата.',
      freeText:
        'Испратете целосна копија од извештајот на сервисот со датум и потпис на механичарот.',
    },
  ] as const;

  it.each(requestCopy)(
    'shows the V7 chassis sentence and office explanation in $locale',
    ({ locale, title, sentence, explanation }) => {
      const card = hero(
        claimFor('verification'),
        [{ ...request, requestedInformation: title, explanationForMember: explanation }],
        locale
      );
      expect(within(card).getByText(sentence, { exact: true })).toBeVisible();
      expect(within(card).getByText(explanation, { exact: true })).toBeVisible();
    }
  );

  it.each(requestCopy)(
    'shows the full free request and office explanation in $locale',
    ({ locale, freeText, explanation }) => {
      const card = hero(
        claimFor('verification'),
        [{ ...request, requestedInformation: freeText, explanationForMember: explanation }],
        locale
      );
      expect(within(card).getByText(freeText, { exact: true })).toBeVisible();
      expect(within(card).getByText(explanation, { exact: true })).toBeVisible();
    }
  );

  it('shows only the date for a deadline at the end of the office day', () => {
    const dueAt = '2000-01-01T22:59:00.000Z';
    hero(claimFor('verification'), [{ ...request, dueAt }]);
    const deadline = screen.getByTestId('member-case-turn-until');
    expect(deadline).toHaveTextContent(/^01\.01\.2000$/u);
    expect(deadline.querySelector('time')).toHaveAttribute('datetime', dueAt);
  });

  it('switches to the office once evidence has been submitted, without showing a member deadline', () => {
    const card = hero(claimFor('evaluation'), [{ ...request, progress: 'submitted' }]);
    expect(card).toHaveAttribute('data-state', 'office');
    expect(screen.getByTestId('member-claim-turn')).toHaveTextContent('Punon zyra');
    expect(card.querySelector('time')).toBeNull();
    expect(within(card).getByText(claims.claims.memberCase.phase.noAction)).toBeVisible();
    expect(within(card).getAllByRole('link')).toHaveLength(1);
    expect(
      within(card).queryByText(claims.claims.memberCase.request.officeHours)
    ).not.toBeInTheDocument();
    expect(within(card).queryByText(request.explanationForMember)).not.toBeInTheDocument();
    expect(
      within(card).queryByText(claims.claims.memberCase.upload.toDocuments)
    ).not.toBeInTheDocument();
  });

  it.each([
    ['evaluation', 'office'],
    ['court', 'court'],
    ['resolved', 'resolved'],
    ['rejected', 'rejected'],
    ['draft', 'draft'],
    ['submitted_to_airline', 'other'],
  ] as const)('shows the recorded %s state as %s', (status, state) => {
    expect(hero(claimFor(status), [])).toHaveAttribute('data-state', state);
  });

  it('shows a step back only when the latest public transition records it', () => {
    expect(hero(claimFor('verification', 'evaluation'), [request])).toHaveAttribute(
      'data-state',
      'returned'
    );
    const privateTransition = claimFor('verification', 'evaluation');
    privateTransition.timeline[0]!.isPublic = false;
    expect(memberCaseHeroState(privateTransition, resolveMemberCaseTurn([request]))).toBe('you');
  });

  it('leaves the actor unknown on a failed request read and respects the restricted summary', () => {
    const card = hero(claimFor('evaluation'), null);
    expect(card).toHaveAttribute('data-state', 'unread');
    expect(within(card).getByText(claims.claims.memberCase.request.unread)).toBeVisible();
    expect(within(card).queryByTestId('member-claim-upload')).not.toBeInTheDocument();
    expect(
      memberCaseHeroState(claimFor('evaluation', undefined, true), resolveMemberCaseTurn([request]))
    ).toBe('restricted');
  });
});
