import { PROVEN_NOT_ACCEPTED } from '@interdomestik/database/constants';
import { expect, it } from 'vitest';
import type { DeliveryFailure } from '../delivery-outcome';
import { failureTransition } from './transport';
import type { ClaimedDelivery } from './types';

const row: Pick<ClaimedDelivery, 'attempts' | 'transport' | 'avoidTransport'> = {
  attempts: 2,
  transport: null,
  avoidTransport: null,
};
const unknown = [
  'timeout',
  'smtp_ambiguous',
  'resend_ambiguous',
  'resend_unknown',
  'email_failed',
  'push_unknown',
  'push_failed',
  'provider_failed',
  'acceptance_unknown',
  'finish_missing',
  'dispatch_authorized',
  'send_failed',
  'send_exception',
  'transport_failed',
  'smtp_rejected',
  'brand_new_code',
  null,
];

it.each(PROVEN_NOT_ACCEPTED)('allows retry for proof code %s', code => {
  const failure = { ok: false, retryable: true, code, detail: '' } as const;
  expect(failureTransition(row, failure, 'webpush', [])).toMatchObject({
    retry: true,
    unknown: false,
  });
  expect(
    failureTransition(row, { ...failure, retryable: false }, 'resend', ['smtp', 'resend'])
  ).toMatchObject({ retry: true, unknown: false, avoidTransport: 'resend', transport: null });
  expect(
    failureTransition({ ...row, transport: 'resend' }, { ...failure, retryable: false }, 'resend', [
      'smtp',
      'resend',
    ])
  ).toMatchObject({ retry: false, unknown: false, avoidTransport: null, transport: 'resend' });
});

it.each(unknown)('holds code %s even when the provider suggests retry', code => {
  const failure = { ok: false, retryable: true, code, detail: '' } as DeliveryFailure;
  expect(failureTransition(row, failure, 'resend', ['smtp', 'resend'])).toMatchObject({
    retry: false,
    unknown: true,
    avoidTransport: null,
    transport: 'resend',
  });
});
