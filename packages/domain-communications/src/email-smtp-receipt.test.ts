import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sendEmailOutcome } from './email';

const { sendMail } = vi.hoisted(() => ({ sendMail: vi.fn() }));
vi.mock('nodemailer', () => ({ createTransport: () => ({ sendMail }) }));

const recipient = 'member@example.com';
const attempt = () =>
  sendEmailOutcome(
    'smtp',
    recipient,
    { subject: 'Update', html: '', text: '' },
    {
      idempotencyKey: 'receipt-check',
      timeoutMs: 1000,
    }
  );

beforeEach(() => {
  sendMail.mockReset();
  vi.stubEnv('INTERDOMESTIK_AUTOMATED', '0');
  vi.stubEnv('PLAYWRIGHT', '0');
  vi.stubEnv('SMTP_HOST', 'localhost');
  vi.stubEnv('SMTP_PORT', '1025');
});
afterEach(() => vi.unstubAllEnvs());

it.each([
  { accepted: [], rejected: [] },
  { accepted: ['@'], rejected: [] },
  { accepted: ['other@example.com'], rejected: [recipient] },
  { accepted: [recipient], rejected: [recipient] },
  { accepted: [recipient, 'other@example.com'], rejected: [] },
  { accepted: [recipient], rejected: recipient },
  { accepted: [recipient], rejected: ['@'] },
  { accepted: [recipient] },
])('holds an SMTP acknowledgement without one exact acceptance: %j', async receipt => {
  sendMail.mockResolvedValue(receipt);
  await expect(attempt()).resolves.toMatchObject({
    ok: false,
    ambiguous: true,
    preAcceptance: false,
    retryable: false,
  });
  expect(sendMail).toHaveBeenCalledOnce();
});

it('accepts the exact intended mailbox in a structured acknowledgement', async () => {
  sendMail.mockResolvedValue({ accepted: [{ address: recipient }], rejected: [] });
  await expect(attempt()).resolves.toEqual({ ok: true, transport: 'smtp' });
});
