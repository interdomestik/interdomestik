import { type TenantAuthority } from '@interdomestik/database/tenant-authority';
import { type sendEmailOutcome } from '@interdomestik/domain-communications/email';
import type { EmailTemplate } from '@interdomestik/domain-communications/email-templates';
import { renderSponsorMail } from '@interdomestik/domain-communications/sponsor-mail';
import { provesNotAccepted } from '@interdomestik/domain-communications/types';

import { inRecipientLanguage, sponsorMailInput, type SponsorMailInput } from './mail-input';
import {
  claimMailBatch,
  finishMail,
  readMailFinish,
  scheduledMailAuthority,
  type MailFinish,
  type MailLease,
  type MailPhase,
  type MailSettlementPhase,
} from './mail-outbox';
import {
  approved,
  authorize,
  monotonicNow,
  stopped,
  type Approved,
  type MailDeadline,
  type Stop,
} from './mail-authorization';

export type { PreparedMail } from './mail-preparation';

type RecipientLocale = SponsorMailInput['locale'];
type SendResult = Awaited<ReturnType<typeof sendEmailOutcome>>;
export type MailHandoff = { id: string; sendBy: number; canSend: () => boolean };
type Activation = {
  account: { tenantId: string; subject: string; email: string };
  locale: RecipientLocale;
  sendBy: number;
  onScopeExpiry?: () => void;
  deliver: (mail: EmailTemplate & Omit<MailHandoff, 'id'> & { to: string }) => Promise<SendResult>;
};
type Incident =
  | 'prepare_failed'
  | 'locale_unavailable'
  | 'send_failed'
  | 'finish_write_failed'
  | 'finish_read_failed';

export type SponsorMailDeps = {
  secret: string;
  locale: RecipientLocale;
  formatDate(date: Date, locale?: RecipientLocale): string;
  appUrl: string;
  supportEmail: string;
  hasCredential(userId: string): Promise<boolean>;
  sendMail(
    to: string,
    input: EmailTemplate,
    handoff: MailHandoff,
    activation?: boolean
  ): Promise<SendResult>;
  sendActivation(input: Activation): Promise<SendResult | 'unsent' | 'held'>;
  reportError(incident: Incident): void;
};

export { sponsorMailInput } from './mail-input';

const RESERVE_MS = 5000;
const noEntry = {
  ok: false,
  retryable: false,
  code: 'transport_deadline_elapsed',
  detail: 'transport_deadline_elapsed',
} as const satisfies SendResult;
const closedScope = { ...noEntry, deadlineCause: 'scope' } as const satisfies SendResult;

export function sponsorMailOutcome(
  result: SendResult | 'unsent' | 'held',
  cutoff: 'aged_mail' | 'expired'
): MailFinish {
  if (result === 'held') return { state: 'unconfirmed' };
  if (result === 'unsent') return stopped(cutoff);
  if (result.ok) return { state: 'sent' };
  if (result.code === 'recipient_missing') return stopped('recipient_missing');
  if (result.code === 'email_suppressed') return stopped('email_suppressed');
  if (result.code === 'transport_deadline_elapsed') {
    return stopped('deadlineCause' in result ? 'expired' : cutoff);
  }
  if (!provesNotAccepted(result.code)) return { state: 'unconfirmed' };
  return { state: 'error', code: result.code, retryable: result.retryable };
}

async function dispatchSponsorMail(
  authority: TenantAuthority,
  deps: SponsorMailDeps,
  lease: MailLease,
  authorityEnd: MailDeadline,
  initial: Approved,
  marked: () => void
): Promise<Stop | { state: 'closed_activation'; cutoff: Approved['cutoff'] }> {
  if (monotonicNow() >= initial.sendBy) return stopped(initial.cutoff);
  if (initial.mail.kind !== 'activation') {
    const input = sponsorMailInput(initial.mail, inRecipientLanguage(initial.mail, deps));
    const template = renderSponsorMail(input);
    const auth = await authorize(authority, deps, lease, authorityEnd, initial.mail);
    if (!approved(auth)) return auth;
    marked();
    if (monotonicNow() >= auth.sendBy) return stopped(auth.cutoff);
    return sponsorMailOutcome(
      await deps.sendMail(auth.mail.recipient, template, {
        id: lease.id,
        sendBy: auth.sendBy,
        canSend: () => monotonicNow() < auth.sendBy,
      }),
      auth.cutoff
    );
  }
  const { tenantId } = scheduledMailAuthority(authority);
  const { recipient: email, userId: subject, locale } = initial.mail;
  if (!subject) return stopped('recipient_missing');
  let callbackStop: Stop | undefined;
  let deadline: MailDeadline = initial;
  let entered = false;
  let scopeExpired = false;
  const result = await deps.sendActivation({
    account: { tenantId, email, subject },
    locale,
    sendBy: initial.sendBy,
    onScopeExpiry: () => {
      scopeExpired = true;
    },
    deliver: async ({ to, sendBy, canSend, ...template }) => {
      deadline = sendBy < initial.sendBy ? { sendBy, cutoff: 'expired' } : initial;
      const auth = await authorize(authority, deps, lease, deadline, initial.mail, canSend);
      if (!approved(auth)) {
        callbackStop = auth;
        return noEntry;
      }
      marked();
      deadline = auth;
      if (monotonicNow() >= auth.sendBy) return noEntry;
      if (!canSend()) return closedScope;
      entered = true;
      return deps.sendMail(to, template, { id: lease.id, sendBy: auth.sendBy, canSend }, true);
    },
  });
  if (callbackStop) return callbackStop;
  if (result === 'held' && !entered && monotonicNow() >= initial.sendBy)
    return { state: 'closed_activation', cutoff: deadline.cutoff };
  if (result === 'unsent') {
    if (scopeExpired) return stopped('expired');
    if (monotonicNow() < initial.sendBy) {
      return { state: 'error', code: 'render_failed', retryable: true };
    }
  }
  return sponsorMailOutcome(result, deadline.cutoff);
}

async function settle(
  authority: TenantAuthority,
  deps: SponsorMailDeps,
  lease: MailLease,
  phase: MailSettlementPhase,
  result: Stop
) {
  if (typeof result === 'string') return result;
  try {
    const state = await finishMail(authority, lease, phase, result);
    if (state !== 'lease_lost' || phase === 'claimed') return state;
    deps.reportError('finish_write_failed');
  } catch {
    deps.reportError('finish_write_failed');
  }
  const unsettled = phase === 'dispatching' ? 'unconfirmed' : 'finish_failed';
  try {
    const state = await readMailFinish(authority, lease);
    return state ?? unsettled;
  } catch {
    deps.reportError('finish_read_failed');
    return unsettled;
  }
}

async function runMail(
  authority: TenantAuthority,
  deps: SponsorMailDeps,
  lease: MailLease,
  authorityEnd: MailDeadline
) {
  const attempt: { phase: MailPhase } = { phase: 'claimed' };
  const initial = await authorize(authority, deps, lease, authorityEnd);
  let result: Awaited<ReturnType<typeof dispatchSponsorMail>>;
  try {
    result = approved(initial)
      ? await dispatchSponsorMail(authority, deps, lease, authorityEnd, initial, () => {
          attempt.phase = 'dispatching';
        })
      : initial;
  } catch {
    deps.reportError('send_failed');
    result =
      attempt.phase === 'dispatching'
        ? { state: 'unconfirmed' }
        : { state: 'error', code: 'render_failed', retryable: true };
  }
  // The closed callback cannot enter the provider even if its marker committed during settlement.
  if (typeof result === 'object' && result.state === 'closed_activation') {
    return settle(authority, deps, lease, 'closed_activation', stopped(result.cutoff));
  }
  // Leave an unresolved claim for recovery. Only a committed dispatch marker can lead to a send.
  if (typeof result === 'object' && result.state === 'unconfirmed' && attempt.phase === 'claimed')
    return 'unconfirmed';
  return settle(authority, deps, lease, attempt.phase, result);
}

export type SponsorMailSummary = { claimed: number; outcomes: Record<string, number> };

export async function runSponsorMailOutbox(
  authority: TenantAuthority,
  deps: SponsorMailDeps,
  options: { now: Date; limit: number }
): Promise<SponsorMailSummary> {
  const m0 = monotonicNow();
  const { expiresAtMs } = scheduledMailAuthority(authority);
  const expiresAt = m0 + (expiresAtMs - Date.now());
  const authorityEnd: MailDeadline = { sendBy: expiresAt - RESERVE_MS, cutoff: 'expired' };
  const { leases, exhausted } = await claimMailBatch(authority, options.limit);
  const summary: SponsorMailSummary = {
    claimed: leases.length,
    outcomes: exhausted ? { failed: exhausted } : {},
  };
  // Settle each claim before the next starts, then recheck its lease and cutoff.
  const runFrom = async (index: number): Promise<void> => {
    if (index === leases.length) return;
    if (monotonicNow() >= expiresAt || Date.now() >= expiresAtMs) {
      summary.outcomes.not_started = leases.length - index;
      return;
    }
    const outcome = await runMail(authority, deps, leases[index], authorityEnd);
    summary.outcomes[outcome] = (summary.outcomes[outcome] ?? 0) + 1;
    await runFrom(index + 1);
  };
  await runFrom(0);
  return summary;
}
