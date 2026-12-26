import {
  deriveCaseCompanionNextStep,
  type PublicInformationRequest,
} from '@interdomestik/domain-claims';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.unmock('next-intl');
import trackingMk from '@/messages/mk/claims-tracking.json';
import memberCaseMk from '@/messages/mk/claims.json';
import trackingSq from '@/messages/sq/claims-tracking.json';
import memberCaseSq from '@/messages/sq/claims.json';

import { resolveMemberCaseTurn } from './member-case-turn';
import { MemberCaseTurnBox } from './member-case-turn-box';

const open: PublicInformationRequest = {
  requestId: 'request-1',
  requestedInformation: 'Preventivi i servisit',
  explanationForMember: 'Na duhet për krahasim.',
  dueAt: '2026-12-29T11:00:00.000Z',
  status: 'open',
  fulfilledAt: null,
  fulfilledDocumentId: null,
  slaPosture: 'incomplete',
  createdAt: '2026-12-22T10:00:00.000Z',
  evidence: [],
  progress: 'awaiting_evidence',
};
const catalogues = {
  sq: { ...trackingSq, ...memberCaseSq },
  mk: { ...trackingMk, ...memberCaseMk },
};

function box(requests: PublicInformationRequest[] | null, locale: 'sq' | 'mk' = 'sq') {
  return render(
    <NextIntlClientProvider locale={locale} messages={catalogues[locale]}>
      <MemberCaseTurnBox
        nextStep={deriveCaseCompanionNextStep({ status: 'evaluation' })}
        turn={resolveMemberCaseTurn(requests)}
      />
    </NextIntlClientProvider>
  );
}

describe('MemberCaseTurnBox', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T10:00:00.000Z') });
  });
  afterEach(() => vi.useRealTimers());

  it.each([
    ['sq', 'Ju', 'afati i kërkuar nga zyra'],
    ['mk', 'Вие', 'рок побаран од канцеларијата'],
  ] as const)(
    'names the member, the request and its stored date in %s',
    (locale, you, deadline) => {
      const { container } = box([open], locale);
      expect(screen.getByTestId('member-case-turn-who')).toHaveTextContent(you);
      const what = screen.getByTestId('member-case-turn-what');
      expect(what).toHaveTextContent(open.requestedInformation);
      expect(what).toHaveTextContent(open.explanationForMember);
      const until = screen.getByTestId('member-case-turn-until');
      expect(until).toHaveTextContent(`29.12.2026 12:00, ${deadline}`);
      expect(container.querySelector('time')).toHaveAttribute('datetime', open.dueAt);
      expect(until).not.toHaveTextContent(catalogues[locale].claims.memberCase.request.late);
    }
  );

  it('says that a passed date does not close the request', () => {
    box([{ ...open, dueAt: '2026-12-23T11:00:00.000Z' }]);
    expect(screen.getByTestId('member-case-turn-until')).toHaveTextContent(
      memberCaseSq.claims.memberCase.request.late
    );
  });

  it('gives a sent document to the office, without a date', () => {
    const { container } = box([{ ...open, progress: 'submitted' }]);
    expect(screen.getByTestId('member-case-turn-who')).toHaveTextContent('Zyra');
    expect(screen.getByTestId('member-case-turn-until')).toHaveTextContent(
      memberCaseSq.claims.memberCase.request.officeHours
    );
    expect(container.querySelector('time')).toBeNull();
  });

  it('names nobody and no date after a failed read', () => {
    const { container } = box(null);
    expect(screen.getByTestId('member-case-turn-unread')).toHaveTextContent(
      memberCaseSq.claims.memberCase.request.unread
    );
    expect(screen.getByTestId('member-case-turn-who')).toHaveTextContent('Nuk e dimë tani');
    expect(container.querySelector('time')).toBeNull();
  });

  it('shows the step of the case itself without an open request', () => {
    box([]);
    expect(screen.getByTestId('member-claim-next-step-owner')).toHaveTextContent('Zyra');
    expect(screen.queryByTestId('member-case-turn-who')).not.toBeInTheDocument();
  });
});
