import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import type {
  AuthMailResult,
  RecipientLocale,
} from '@interdomestik/domain-communications/auth-delivery';
import type { sendEmailOutcome } from '@interdomestik/domain-communications/email';
import type { EmailTemplate } from '@interdomestik/domain-communications/email-templates';
import type { reserveDeliveryOutcome } from '@interdomestik/domain-communications/notification-deliveries';

export type MailAccount = Readonly<{ tenantId: string; subject: string; email: string }>;
type OtpBinding = Omit<MailAccount, 'subject'> & { subject: string | null };
type Reservation = Extract<
  Awaited<ReturnType<typeof reserveDeliveryOutcome>>,
  { inserted: true }
>['reservation'];

export type ActivationBinding = Readonly<MailAccount & { id: string; reservation: Reservation }>;
type ActivationScope = { binding: ActivationBinding; result?: Promise<AuthMailResult> };
type SponsorDelivery = Awaited<ReturnType<typeof sendEmailOutcome>>;
type SponsorResult = SponsorDelivery | 'unsent' | 'held';
type SponsorScope = {
  account: MailAccount;
  authOrigin: string;
  redirectTo?: string;
  locale: RecipientLocale;
  deliver: (
    mail: EmailTemplate & {
      to: string;
      sendBy: number;
      canSend: () => boolean;
    }
  ) => Promise<SponsorDelivery>;
  sendBy: number;
  closed: boolean;
  result?: Promise<SponsorResult>;
  outcome?: SponsorResult;
};

const otpDispatch = new AsyncLocalStorage<OtpBinding>();
const activation = new AsyncLocalStorage<ActivationScope>();
const sponsorActivation = new AsyncLocalStorage<SponsorScope>();
const activationBindings = new WeakSet<ActivationBinding>();

export function registerActivationMailBinding(
  account: MailAccount,
  id: string,
  reservation: Reservation
): ActivationBinding {
  const binding = Object.freeze({ ...account, id, reservation });
  activationBindings.add(binding);
  return binding;
}

export function isActivationMailBinding(binding: ActivationBinding) {
  return activationBindings.has(binding);
}

export function withSignInMailBinding<T>(binding: OtpBinding, dispatch: () => T): T {
  return otpDispatch.run(Object.freeze({ ...binding }), dispatch);
}

export function readSignInMailBinding() {
  return otpDispatch.getStore();
}

export function withActivationMailBinding<T>(scope: ActivationScope, request: () => T): T {
  return activation.run(scope, request);
}

export function readActivationMailBinding() {
  return activation.getStore();
}

export function withSponsorActivationScope<T>(scope: SponsorScope, request: () => T): T {
  return sponsorActivation.run(scope, request);
}

export function readSponsorActivationScope() {
  return sponsorActivation.getStore();
}
