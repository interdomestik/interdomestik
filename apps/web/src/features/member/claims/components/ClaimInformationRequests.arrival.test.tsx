import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.unmock('next-intl');
import en from '@/messages/en/claims.json';
import { ClaimInformationRequests, request } from './information-request-component-test-support';

const scroll = vi.fn();
const other = { ...request, requestId: '87654321-4321-4321-8321-210987654321' };
// The member dashboard link: `/member/claims/{claimId}#information-request-{requestId}`.
const arrivalHash = (requestId: string) => `#information-request-${encodeURIComponent(requestId)}`;

function intl(children: ReactNode) {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      {children}
    </NextIntlClientProvider>
  );
}

function memberList(requests: PublicInformationRequest[] | null) {
  return <ClaimInformationRequests audience="member" claimId="claim-1" requests={requests} />;
}

function card(requestId: string) {
  return screen
    .getAllByTestId('claim-information-request')
    .find(node => node.id === `information-request-${requestId}`)!;
}

beforeEach(() => {
  scroll.mockReset();
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: scroll,
  });
});

afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  window.history.replaceState(null, '', window.location.pathname);
});

describe('member information request arrival', () => {
  it('lands the dashboard fragment on the matching card when it mounts after a loading state', () => {
    window.history.replaceState(
      null,
      '',
      `/en/member/claims/claim-1${arrivalHash(other.requestId)}`
    );
    // The route loading skeleton commits first; Next has already dropped the missing target.
    const view = render(intl(<p>Loading</p>));
    expect(scroll).not.toHaveBeenCalled();

    view.rerender(intl(memberList([request, other])));
    const target = card(other.requestId);
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'start', behavior: 'instant' });
    expect(scroll.mock.contexts[0]).toBe(target);
    expect(target).toHaveFocus();
    expect(target).toHaveAttribute('tabindex', '-1');
    expect(card(request.requestId)).not.toHaveFocus();
    // Source URL and ids stay as the link wrote them.
    expect(window.location.hash).toBe(arrivalHash(other.requestId));

    // A refresh with new data is an unrelated render: no second jump.
    view.rerender(intl(memberList([request, { ...other, progress: 'submitted' }])));
    expect(scroll).toHaveBeenCalledOnce();
  });

  it('Tabs from each focused request card to its own single upload', async () => {
    window.history.replaceState(null, '', arrivalHash(request.requestId));
    const user = userEvent.setup();
    render(
      intl(
        <ClaimInformationRequests
          audience="member"
          claimId="claim-1"
          requests={[request, other]}
          showConfirmation
        />
      )
    );
    const target = card(request.requestId);
    expect(target.closest('details')).toHaveAttribute('open');
    expect(target).toHaveFocus();
    await user.tab();
    expect(within(target).getByRole('link')).toHaveFocus();
    expect(document.activeElement).toHaveAttribute(
      'href',
      `/member/claims/claim-1/upload?request=${request.requestId}`
    );
    expect(within(card(other.requestId)).getByRole('link')).not.toHaveFocus();
    const following = card(other.requestId);
    following.focus();
    await user.tab();
    const followingUpload = within(following).getByRole('link');
    expect(followingUpload).toHaveFocus();
    expect(followingUpload).toHaveAttribute(
      'href',
      `/member/claims/claim-1/upload?request=${other.requestId}`
    );
  });

  it('lands after a failed read recovers into the list', () => {
    window.location.hash = arrivalHash(request.requestId);
    const view = render(intl(memberList(null)));
    expect(scroll).not.toHaveBeenCalled();

    view.rerender(intl(memberList([request])));
    expect(scroll).toHaveBeenCalledOnce();
    expect(card(request.requestId)).toHaveFocus();
  });

  it('ignores a fragment naming no listed request, or none at all', () => {
    window.location.hash = arrivalHash('unknown-request');
    const view = render(intl(memberList([request])));
    expect(scroll).not.toHaveBeenCalled();
    expect(document.body).toHaveFocus();
    view.unmount();

    window.location.hash = '#information-request';
    render(intl(memberList([request])));
    expect(scroll).not.toHaveBeenCalled();
    expect(card(request.requestId)).not.toHaveFocus();
  });

  it('never moves focus the user already placed elsewhere', () => {
    window.location.hash = arrivalHash(request.requestId);
    const elsewhere = document.createElement('input');
    document.body.append(elsewhere);
    elsewhere.focus();
    try {
      render(intl(memberList([request])));
      expect(scroll).not.toHaveBeenCalled();
      expect(elsewhere).toHaveFocus();
    } finally {
      elsewhere.remove();
    }
  });

  it('leaves the staff view untouched even with a matching fragment', () => {
    window.location.hash = arrivalHash(request.requestId);
    render(
      intl(<ClaimInformationRequests audience="staff" claimId="claim-1" requests={[request]} />)
    );
    expect(scroll).not.toHaveBeenCalled();
    expect(screen.getByTestId('claim-information-request')).not.toHaveAttribute('id');
  });

  it('lands on its own visible list, not a hidden cached copy holding the same id', () => {
    window.location.hash = arrivalHash(request.requestId);
    render(
      intl(
        <>
          {/* A hidden route copy keeps its markup but runs no effects. */}
          <div hidden data-testid="hidden-copy">
            <section id={`information-request-${request.requestId}`} tabIndex={-1} />
          </div>
          {memberList([request])}
        </>
      )
    );
    const hidden = screen.getByTestId('hidden-copy');
    // The native fragment target would be the hidden copy's card.
    expect(hidden).toContainElement(
      document.getElementById(`information-request-${request.requestId}`)
    );
    const visible = screen.getByTestId('claim-information-request');
    expect(hidden).not.toContainElement(visible);
    expect(scroll).toHaveBeenCalledOnce();
    expect(scroll.mock.contexts[0]).toBe(visible);
    expect(visible).toHaveFocus();
  });
});
