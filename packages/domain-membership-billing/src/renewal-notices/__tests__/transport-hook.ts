import { vi } from 'vitest';

/** A hook that runs inside the worker's transport call: after the authorization committed. */
export const transportHook = {
  beforeSend: null as null | (() => Promise<void>),
};

type EmailModule = typeof import('@interdomestik/domain-communications/email');

export async function mockEmailTransport(): Promise<EmailModule> {
  const actual = await vi.importActual<EmailModule>('@interdomestik/domain-communications/email');
  return {
    ...actual,
    sendEmailOutcome: async (...args: Parameters<typeof actual.sendEmailOutcome>) => {
      await transportHook.beforeSend?.();
      return actual.sendEmailOutcome(...args);
    },
  };
}
