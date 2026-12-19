import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import { act, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { Activity } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.unmock('next-intl');
import en from '@/messages/en/claims.json';
import { ClaimInformationRequests, request } from './information-request-component-test-support';

// Next keeps a left route's tree in a React Activity and reveals it when the same URL reopens;
// its own fragment handler scrolls without moving focus.
const scroll = vi.fn();
const other = { ...request, requestId: '87654321-4321-4321-8321-210987654321' };
const hash = `#information-request-${encodeURIComponent(other.requestId)}`;
type Route = 'claim' | 'dashboard';

// Both cached routes, as Next holds them: the dashboard with its open-request link, the claim page.
function app(route: Route, requests: PublicInformationRequest[] = [request, other]) {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <Activity mode={route === 'dashboard' ? 'visible' : 'hidden'}>
        <a href={`/en/member/claims/claim-1${hash}`} data-testid="open-request">
          Open request
        </a>
      </Activity>
      <Activity mode={route === 'claim' ? 'visible' : 'hidden'}>
        <ClaimInformationRequests audience="member" claimId="claim-1" requests={requests} />
      </Activity>
    </NextIntlClientProvider>
  );
}

function card(requestId: string) {
  return screen
    .getAllByTestId('claim-information-request')
    .find(node => node.id === `information-request-${requestId}`)!;
}

const dashboardLink = () => screen.getByTestId('open-request');

function expectLanded(times: number) {
  const target = card(other.requestId);
  expect(target).toBeVisible();
  expect(target).toHaveFocus();
  expect(scroll).toHaveBeenCalledTimes(times);
  expect(scroll.mock.contexts[times - 1]).toBe(target);
  expect(card(request.requestId)).not.toHaveFocus();
}

beforeEach(() => {
  scroll.mockReset();
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: scroll,
  });
  window.history.replaceState(null, '', `/en/member/claims/claim-1${hash}`);
});

afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  window.history.replaceState(null, '', window.location.pathname);
});

describe('member information request arrival across a React Activity', () => {
  it('lands again when the same link reopens the cached claim page while focus stays on the hidden link', () => {
    const view = render(app('claim'));
    expectLanded(1);

    // Back on the dashboard, the member focuses and activates the same open-request link.
    view.rerender(app('dashboard'));
    act(() => dashboardLink().focus());
    expect(dashboardLink()).toHaveFocus();

    // The claim page is revealed; like WebKit, the now-hidden link keeps document focus.
    view.rerender(app('claim'));
    expect(dashboardLink()).not.toBeVisible();
    expectLanded(2);
    expect(window.location.hash).toBe(hash);
  });

  it('lands again on a repeat arrival when focus fell back to the document', () => {
    const view = render(app('claim'));
    view.rerender(app('dashboard'));
    act(() => card(other.requestId).blur());
    expect(document.body).toHaveFocus();

    view.rerender(app('claim'));
    expectLanded(2);
  });

  it('lands again on a repeat arrival when the cached card itself kept focus', () => {
    const view = render(app('claim'));
    view.rerender(app('dashboard'));
    view.rerender(app('claim'));
    expectLanded(2);
  });

  it('does not refocus on a data refresh while the revealed page stays mounted', () => {
    const view = render(app('claim'));
    view.rerender(app('dashboard'));
    view.rerender(app('claim'));
    expectLanded(2);

    act(() => card(other.requestId).blur());
    view.rerender(app('claim', [request, { ...other, progress: 'submitted' }]));
    expect(scroll).toHaveBeenCalledTimes(2);
    expect(document.body).toHaveFocus();
  });

  it('keeps focus the user placed on a visible control when the page is revealed', () => {
    const view = render(app('claim'));
    view.rerender(app('dashboard'));
    const elsewhere = document.createElement('input');
    document.body.append(elsewhere);
    try {
      act(() => elsewhere.focus());
      view.rerender(app('claim'));
      expect(scroll).toHaveBeenCalledOnce();
      expect(elsewhere).toHaveFocus();
    } finally {
      elsewhere.remove();
    }
  });

  it('reveals without moving focus when the fragment names no listed request', () => {
    window.history.replaceState(null, '', '/en/member/claims/claim-1#information-request-unknown');
    const view = render(app('claim'));
    view.rerender(app('dashboard'));
    view.rerender(app('claim'));
    expect(scroll).not.toHaveBeenCalled();
    expect(document.body).toHaveFocus();
  });
});
