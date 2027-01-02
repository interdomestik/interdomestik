import { and, eq, sponsorMailOutbox, sql, type TenantTransaction } from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import {
  deferMail,
  markDispatching,
  readClaimedMail,
  readMailOrigin,
  scheduledMailAuthority,
  type MailFinish,
  type MailLease,
} from './mail-outbox';
import { MailLocaleUnavailable, prepareMail, type PreparedMail } from './mail-preparation';
import { lockMailInputs, lockMailSiblings } from './mail-target';
import type { SponsorMailDeps } from './mail-sender';

export const monotonicNow = () => performance.now();

export function stopped(reason: Extract<MailFinish, { state: 'skipped' }>['reason']): MailFinish {
  return { state: 'skipped', reason };
}

async function databaseMailBudget(
  tx: TenantTransaction,
  tenantId: string,
  lease: MailLease,
  mail: PreparedMail
) {
  const source = mail.sourceEnd?.toISOString() ?? 'infinity';
  const roster = mail.retentionDeadline?.toISOString() ?? 'infinity';
  const m0 = monotonicNow();
  const [budget] = await tx
    .select({
      remaining: sql<number>`floor(extract(epoch from (least(${source}::timestamptz,
        ${roster}::timestamptz, ${sponsorMailOutbox.leaseUntil} - interval '5 seconds')
        - clock_timestamp())) * 1000)::float8`,
      rosterFirst: sql<boolean>`${roster}::timestamptz <= least(
        ${source}::timestamptz, ${sponsorMailOutbox.leaseUntil} - interval '5 seconds')`,
    })
    .from(sponsorMailOutbox)
    .where(
      and(
        eq(sponsorMailOutbox.tenantId, tenantId),
        eq(sponsorMailOutbox.id, lease.id),
        eq(sponsorMailOutbox.leaseUntil, lease.leaseUntil),
        eq(sponsorMailOutbox.state, 'claimed')
      )
    );
  if (!budget || !Number.isFinite(budget.remaining)) throw new Error('Invalid sponsor mail budget');
  return {
    sendBy: m0 + budget.remaining,
    cutoff: budget.rosterFirst ? ('aged_mail' as const) : ('expired' as const),
  };
}

export type Stop = MailFinish | 'lease_lost' | 'deferred';
export type MailDeadline = Awaited<ReturnType<typeof databaseMailBudget>>;
type Prepared = PreparedMail & { recipient: string };
export type Approved = MailDeadline & { mail: Prepared };

function contentKey(mail: Prepared) {
  const { recipient, userId, locale, kind } = mail;
  const account = [recipient, userId, locale, kind];
  if (kind === 'activation') return account;
  const common = [...account, mail.companyName, mail.firstName];
  switch (kind) {
    case 'sponsor_notice':
      return [...common, mail.entryId, mail.entityName, mail.start, mail.end];
    case 'handover_confirmed':
      return [...common, mail.start];
    case 'renewal_notice':
      return [...common, mail.end];
    default:
      return common;
  }
}

function readPrepared(mail: PreparedMail | MailFinish): Prepared | MailFinish {
  if ('state' in mail) return mail;
  if (!mail.check.send) return stopped(mail.check.reason);
  if (!mail.recipient) return stopped('recipient_missing');
  return { ...mail, recipient: mail.recipient };
}

export async function authorize(
  authority: TenantAuthority,
  deps: SponsorMailDeps,
  lease: MailLease,
  bound: MailDeadline,
  prior?: Prepared,
  canSend = () => true
): Promise<Approved | Stop> {
  try {
    const { tenantId } = scheduledMailAuthority(authority);
    return await withTenantAuthority(authority, async tx => {
      const [context] = await tx
        .select({ isolation: sql<string>`current_setting('transaction_isolation')` })
        .from(sql`(values (1)) as transaction_context`);
      if (context?.isolation !== 'read committed')
        throw new Error('Sponsor authorization requires READ COMMITTED');
      const origin = await readMailOrigin(tx, tenantId, lease);
      if (!origin) return 'lease_lost';
      await lockMailInputs(tx, tenantId, origin);
      await lockMailSiblings(tx, tenantId, origin);
      const claim = await readClaimedMail(tx, tenantId, lease);
      if (!claim) return 'lease_lost';
      if (!claim.admitted) {
        return (await deferMail(tx, tenantId, lease)) ? 'deferred' : 'lease_lost';
      }
      const current = readPrepared(await prepareMail(tx, tenantId, claim.row, deps, !!prior));
      if ('state' in current) return current;
      if (prior && JSON.stringify(contentKey(prior)) !== JSON.stringify(contentKey(current)))
        return stopped('recipient_changed');
      const budget = await databaseMailBudget(tx, tenantId, lease, current);
      const deadline = bound.sendBy < budget.sendBy ? bound : budget;
      if (monotonicNow() >= deadline.sendBy) return stopped(deadline.cutoff);
      if (!canSend()) return stopped('expired');
      if (prior && !(await markDispatching(tx, tenantId, lease))) return 'lease_lost';
      return { mail: current, ...deadline };
    });
  } catch (error) {
    if (error instanceof MailLocaleUnavailable) {
      deps.reportError('locale_unavailable');
      return stopped('locale_unavailable');
    }
    deps.reportError('prepare_failed');
    return { state: 'error', code: 'facts_unavailable', retryable: true };
  }
}

export function approved(result: Approved | Stop): result is Approved {
  return typeof result === 'object' && 'sendBy' in result;
}
