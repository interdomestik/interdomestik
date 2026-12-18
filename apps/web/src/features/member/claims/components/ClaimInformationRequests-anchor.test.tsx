import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
vi.unmock('next-intl');
import en from '@/messages/en/claims.json';
import { ClaimInformationRequests, request } from './information-request-component-test-support';

function card(audience: 'member' | 'staff') {
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <ClaimInformationRequests audience={audience} claimId="claim-1" requests={[request]} />
    </NextIntlClientProvider>
  );
  return screen.getByTestId('claim-information-request');
}

// 1a n29: the evidence receipt lives on this member request card; the card is an addressable,
// focusable anchor inside the case. Only the destination is pinned here, not any source link.
describe('information request card anchor', () => {
  it('gives the member card its request anchor id and makes it focusable', () => {
    const target = card('member');
    expect(target).toHaveAttribute('id', `information-request-${request.requestId}`);
    expect(target).toHaveAttribute('tabindex', '-1');
  });

  it('gives the staff card no member anchor', () => {
    expect(card('staff')).not.toHaveAttribute('id');
  });
});
