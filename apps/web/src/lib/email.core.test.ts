import { describe, expect, it } from 'vitest';
import { paddleDunningEmailDeps } from './email';

describe('past-due mail dependencies', () => {
  it.each([
    ['mk', '02.01.2027'],
    ['sq', '02.01.2027'],
    ['en', '01/02/2027'],
  ])('writes the payment deadline for a %s reader as the Skopje day', (locale, expected) => {
    const end = new Date('2027-01-01T23:30:00.000Z');
    expect(paddleDunningEmailDeps.formatDate(end, locale)).toBe(expected);
  });

  it('keeps the shared senders', () => {
    expect(paddleDunningEmailDeps).toMatchObject({
      sendPaymentFailedEmail: expect.any(Function),
      preparePastDueEmail: expect.any(Function),
      sendPreparedPastDueEmail: expect.any(Function),
    });
  });
});
