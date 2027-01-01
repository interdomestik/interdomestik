import { vi } from 'vitest';

import { createTransport } from '../../../../domain-communications/src/__tests__/smtp-transport.fixture';

import { stubProvider } from './renewal-notices.test-support';

export const mailTransports = ['smtp', 'resend'] as const;

/** Both provider receipts go through the real email adapter. */
export function stubAcceptedMail(transport: (typeof mailTransports)[number]) {
  createTransport.mockReset();
  const resend = stubProvider();
  if (transport === 'resend') {
    return Object.assign(resend, {
      prepareOnce: (prepare: () => void) => {
        const stringify = JSON.stringify;
        return vi.spyOn(JSON, 'stringify').mockImplementationOnce((value: unknown) => {
          prepare();
          return stringify(value);
        });
      },
    });
  }

  let onCall: (() => Promise<void>) | null = null;
  const sendMail = vi.fn(async ({ to }: { to: string }) => {
    if (onCall) await onCall();
    return { accepted: [to], rejected: [] };
  });
  const setup = createTransport.mockReturnValue({ sendMail });
  vi.stubEnv('SMTP_HOST', 'localhost');
  return Object.assign(sendMail, {
    sentTo: () => sendMail.mock.calls.map(([mail]) => mail.to),
    onCall: (hook: (() => Promise<void>) | null) => {
      onCall = hook;
    },
    prepareOnce: (prepare: () => void) =>
      setup.mockImplementationOnce(() => {
        prepare();
        return { sendMail };
      }),
  });
}
