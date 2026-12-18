import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.unmock('next-intl');
import en from '@/messages/en/claims.json';
import {
  ClaimInformationRequests,
  mocks,
  request,
} from './information-request-component-test-support';

// A dashboard link opened the claim page while the request read failed; the member presses Enter
// on the real Retry button and the refreshed route data arrives. React's real transition runs.
const scroll = vi.fn();
const other = { ...request, requestId: '87654321-4321-4321-8321-210987654321' };
const copy = en.claims.informationRequests;

function view(requests: PublicInformationRequest[] | null) {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <textarea aria-label="Draft message" defaultValue="kept draft" />
      <ClaimInformationRequests audience="member" claimId="claim-1" requests={requests} />
    </NextIntlClientProvider>
  );
}

function card(requestId: string) {
  return screen
    .getAllByTestId('claim-information-request')
    .find(node => node.id === `information-request-${requestId}`)!;
}

async function pressRetryWithEnter() {
  const user = userEvent.setup();
  const retry = screen.getByRole('button', { name: copy.retryRead });
  act(() => retry.focus());
  await user.keyboard('{Enter}');
  expect(mocks.refresh).toHaveBeenCalledOnce();
  expect(retry).toHaveFocus();
  return retry;
}

const region = () => screen.getByRole('region', { name: copy.title });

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

describe('member request arrival after a keyboard retry recovers the read', () => {
  it('focuses the exact matching card instead of the recovery region', async () => {
    const hash = `#information-request-${encodeURIComponent(other.requestId)}`;
    window.history.replaceState(null, '', `/en/member/claims/claim-1${hash}`);
    const { rerender } = render(view(null));
    const retry = await pressRetryWithEnter();

    rerender(view([request, other]));
    const target = card(other.requestId);
    expect(retry).not.toBeInTheDocument();
    expect(target).toHaveFocus();
    expect(region()).not.toHaveFocus();
    expect(card(request.requestId)).not.toHaveFocus();
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'start', behavior: 'instant' });
    expect(scroll.mock.contexts[0]).toBe(target);
    expect(window.location.hash).toBe(hash);
  });

  it('keeps the region fallback when the fragment names no listed request', async () => {
    window.history.replaceState(null, '', '/en/member/claims/claim-1#information-request-unknown');
    const { rerender } = render(view(null));
    await pressRetryWithEnter();

    rerender(view([request, other]));
    expect(region()).toHaveFocus();
    expect(scroll).not.toHaveBeenCalled();
  });

  it('leaves deliberate user focus in place after the keyboard retry', async () => {
    const hash = `#information-request-${encodeURIComponent(other.requestId)}`;
    window.history.replaceState(null, '', `/en/member/claims/claim-1${hash}`);
    const { rerender } = render(view(null));
    await pressRetryWithEnter();
    const draft = screen.getByRole('textbox', { name: 'Draft message' });
    act(() => draft.focus());

    rerender(view([request, other]));
    expect(draft).toHaveFocus();
    expect(draft).toHaveValue('kept draft');
    expect(region()).not.toHaveFocus();
    expect(card(other.requestId)).not.toHaveFocus();
    expect(scroll).not.toHaveBeenCalled();
  });
});
