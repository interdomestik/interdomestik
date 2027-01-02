import {
  and,
  asc,
  eq,
  inArray,
  or,
  sponsorMailOutbox,
  sql,
  type TenantTransaction,
} from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { gt, gte, lte, ne, notExists } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { SPONSOR_SYSTEM_ACTOR, writeSponsorAudit } from './audit';
import { entryStartIdempotencyKey } from '../sponsor-coverage/entry-start';
import type { ProvenNotAccepted } from '@interdomestik/domain-communications/types';
import { heldSponsorMailStates, sqlSponsorMailState } from './mail-state';
import type { MailFinish, MailLease, MailPhase, MailRow, SponsorMailState } from './mail-state';

export const OPT_OUT_CONFIRMATION_KEY = {
  prefix: 'sponsor-entry:',
  suffix: ':opt_out_confirmation',
} as const;

export type { MailFinish, MailLease, MailPhase, MailRow } from './mail-state';
export type MailSettlementPhase = MailPhase | 'closed_activation';
type FinishState = 'sent' | 'skipped' | 'queued' | 'failed' | 'unconfirmed';
const clock = sql`clock_timestamp()`;
export function scheduledMailAuthority(authority: TenantAuthority) {
  const descriptor = readTenantAuthority(authority);
  if (
    descriptor.purpose !== 'scheduled-work' ||
    descriptor.tenantId !== descriptor.accessTenantId
  ) {
    throw new Error('Sponsor mail requires scheduled home-tenant authority');
  }
  return descriptor;
}

const [keyPrefix, keySuffix] = entryStartIdempotencyKey('{entry}', 'activation').split('{entry}');
const resendSuffix = (days: number) =>
  entryStartIdempotencyKey('', 'activation', days).slice(keyPrefix.length + keySuffix.length);

function activationAdmitted(tx: TenantTransaction) {
  const sibling = alias(sponsorMailOutbox, 'activation_sibling');
  const initial = sql`(${keyPrefix} || ${sponsorMailOutbox.rosterEntryId} || ${keySuffix})`;
  const day3 = sql`(${keyPrefix} || ${sponsorMailOutbox.rosterEntryId} || ${keySuffix} || ${resendSuffix(3)})`;
  const day10 = sql`(${keyPrefix} || ${sponsorMailOutbox.rosterEntryId} || ${keySuffix} || ${resendSuffix(10)})`;
  const predecessor = or(
    and(eq(sibling.idempotencyKey, initial), ne(sponsorMailOutbox.idempotencyKey, initial)),
    and(eq(sibling.idempotencyKey, day3), eq(sponsorMailOutbox.idempotencyKey, day10))
  );
  const blocked = tx
    .select({ id: sibling.id })
    .from(sibling)
    .where(
      and(
        eq(sibling.tenantId, sponsorMailOutbox.tenantId),
        eq(sibling.rosterEntryId, sponsorMailOutbox.rosterEntryId),
        eq(sibling.kind, 'activation'),
        ne(sibling.id, sponsorMailOutbox.id),
        or(
          and(
            ne(sibling.idempotencyKey, initial),
            ne(sibling.idempotencyKey, day3),
            ne(sibling.idempotencyKey, day10)
          ),
          inArray(sibling.state, heldSponsorMailStates),
          and(eq(sibling.state, 'claimed'), gt(sibling.leaseUntil, clock)),
          and(predecessor, inArray(sibling.state, ['queued', 'claimed']))
        )
      )
    );
  const admitted = or(
    ne(sponsorMailOutbox.kind, 'activation'),
    and(
      or(
        eq(sponsorMailOutbox.idempotencyKey, initial),
        eq(sponsorMailOutbox.idempotencyKey, day3),
        eq(sponsorMailOutbox.idempotencyKey, day10)
      ),
      notExists(blocked)
    )
  );
  return (admitted ?? sql`false`).mapWith(Boolean);
}

const due = () =>
  or(
    and(eq(sponsorMailOutbox.state, 'queued'), lte(sponsorMailOutbox.nextAttemptAt, clock)),
    and(eq(sponsorMailOutbox.state, 'claimed'), lte(sponsorMailOutbox.leaseUntil, clock))
  );

async function auditFailures(
  tx: TenantTransaction,
  tenantId: string,
  rows: Pick<MailRow, 'id' | 'kind'>[],
  code: ProvenNotAccepted
) {
  if (!rows.length) return;
  await writeSponsorAudit(
    tx,
    tenantId,
    rows.map(row => ({
      action: 'sponsor_mail.failed',
      entityType: 'sponsor_mail',
      entityId: row.id,
      ...SPONSOR_SYSTEM_ACTOR,
      metadata: { kind: row.kind, code },
    }))
  );
}

export async function claimDueMail(
  authority: TenantAuthority,
  limit: number
): Promise<MailLease[]> {
  return (await claimMailBatch(authority, limit)).leases;
}

export async function claimMailBatch(authority: TenantAuthority, limit: number) {
  const { tenantId } = scheduledMailAuthority(authority);
  const empty = { leases: [], exhausted: 0 };
  if (!Number.isSafeInteger(limit) || limit < 1) return empty;
  return await withTenantAuthority(authority, async tx => {
    const candidates = await tx
      .select({ id: sponsorMailOutbox.id })
      .from(sponsorMailOutbox)
      .where(and(eq(sponsorMailOutbox.tenantId, tenantId), due(), activationAdmitted(tx)))
      .orderBy(asc(sponsorMailOutbox.nextAttemptAt), asc(sponsorMailOutbox.id))
      .limit(limit)
      .for('update', { skipLocked: true });
    if (!candidates.length) return empty;
    const selected = and(
      eq(sponsorMailOutbox.tenantId, tenantId),
      inArray(
        sponsorMailOutbox.id,
        candidates.map(row => row.id)
      )
    );
    const exhausted = await tx
      .update(sponsorMailOutbox)
      .set({ state: 'failed', leaseUntil: null, terminalAt: clock, lastErrorCode: 'lease_expired' })
      .where(and(selected, due(), gte(sponsorMailOutbox.attempts, 8)))
      .returning({ id: sponsorMailOutbox.id, kind: sponsorMailOutbox.kind });
    await auditFailures(tx, tenantId, exhausted, 'lease_expired');
    const leases = await tx
      .update(sponsorMailOutbox)
      .set({
        state: 'claimed',
        leaseUntil: sql`${clock} + interval '10 minutes'`,
        attempts: sql`${sponsorMailOutbox.attempts} + 1`,
      })
      .where(and(selected, due()))
      .returning({
        id: sponsorMailOutbox.id,
        leaseUntil: sql<string>`${sponsorMailOutbox.leaseUntil}::text`,
      });
    const byId = new Map(leases.map(lease => [lease.id, lease]));
    const ordered = candidates.flatMap(({ id }) => byId.get(id) ?? []);
    return { leases: ordered, exhausted: exhausted.length };
  });
}

function exactClaim(tenantId: string, lease: MailLease, phase: MailSettlementPhase) {
  const state = phase === 'dispatching' ? sqlSponsorMailState.dispatching : phase;
  const phaseFilter =
    state === 'closed_activation'
      ? and(
          eq(sponsorMailOutbox.kind, 'activation'),
          inArray(sponsorMailOutbox.state, ['claimed', sqlSponsorMailState.dispatching])
        )
      : eq(sponsorMailOutbox.state, state);
  return and(
    eq(sponsorMailOutbox.tenantId, tenantId),
    eq(sponsorMailOutbox.id, lease.id),
    phaseFilter,
    eq(sponsorMailOutbox.leaseUntil, lease.leaseUntil)
  );
}

const liveLease = () => sql`${sponsorMailOutbox.leaseUntil} > ${clock}`;

export async function readMailOrigin(tx: TenantTransaction, tenantId: string, lease: MailLease) {
  const [row] = await tx
    .select()
    .from(sponsorMailOutbox)
    .where(and(exactClaim(tenantId, lease, 'claimed'), liveLease()));
  return row;
}

export async function readClaimedMail(tx: TenantTransaction, tenantId: string, lease: MailLease) {
  const [row] = await tx
    .select({ row: sponsorMailOutbox, admitted: activationAdmitted(tx) })
    .from(sponsorMailOutbox)
    .where(and(exactClaim(tenantId, lease, 'claimed'), liveLease()))
    .for('update');
  return row ?? null;
}

export async function markDispatching(tx: TenantTransaction, tenantId: string, lease: MailLease) {
  const [marked] = await tx
    .update(sponsorMailOutbox)
    .set({ state: sqlSponsorMailState.dispatching, lastErrorCode: null })
    .where(and(exactClaim(tenantId, lease, 'claimed'), liveLease(), activationAdmitted(tx)))
    .returning({ id: sponsorMailOutbox.id });
  return Boolean(marked);
}

export async function deferMail(tx: TenantTransaction, tenantId: string, lease: MailLease) {
  const [deferred] = await tx
    .update(sponsorMailOutbox)
    .set({
      state: 'queued',
      leaseUntil: null,
      attempts: sql`greatest(0, ${sponsorMailOutbox.attempts} - 1)`,
    })
    .where(and(exactClaim(tenantId, lease, 'claimed'), liveLease()))
    .returning({ id: sponsorMailOutbox.id });
  return Boolean(deferred);
}

function finishState(attempts: number, result: MailFinish): FinishState {
  if (result.state !== 'error') return result.state;
  return result.retryable && attempts < 8 ? 'queued' : 'failed';
}

function finishCode(result: MailFinish) {
  if (result.state === 'error') return result.code;
  if (result.state === 'skipped') return result.reason;
  return result.state === 'unconfirmed' ? 'acceptance_unknown' : null;
}

async function finishRow(
  tx: TenantTransaction,
  tenantId: string,
  lease: MailLease,
  phase: MailSettlementPhase,
  result: MailFinish
) {
  const exact = exactClaim(tenantId, lease, phase);
  const [row] = await tx.select().from(sponsorMailOutbox).where(exact).for('update');
  if (!row) return 'lease_lost';
  const state = finishState(row.attempts, result);
  const retryMinutes = Math.min(1440, 15 * 2 ** Math.max(0, row.attempts - 1));
  const updated = await tx
    .update(sponsorMailOutbox)
    .set({
      state: state === 'unconfirmed' ? sqlSponsorMailState.unconfirmed : state,
      leaseUntil: null,
      terminalAt: state === 'queued' ? null : clock,
      lastErrorCode: finishCode(result),
      nextAttemptAt:
        state === 'queued' ? sql`${clock} + ${retryMinutes} * interval '1 minute'` : undefined,
    })
    .where(and(exact, liveLease()))
    .returning({ id: sponsorMailOutbox.id, kind: sponsorMailOutbox.kind });
  if (state === 'failed' && result.state === 'error') {
    await auditFailures(tx, tenantId, updated, result.code);
  }
  return updated.length ? state : 'lease_lost';
}

export async function finishMail(
  authority: TenantAuthority,
  lease: MailLease,
  phase: MailSettlementPhase,
  result: MailFinish
) {
  const { tenantId } = scheduledMailAuthority(authority);
  if (phase === 'closed_activation' && result.state !== 'skipped') return 'lease_lost';
  if (phase === 'claimed' && (result.state === 'sent' || result.state === 'unconfirmed')) {
    return 'lease_lost';
  }
  return await withTenantAuthority(authority, tx => finishRow(tx, tenantId, lease, phase, result));
}

export async function readMailFinish(authority: TenantAuthority, lease: MailLease) {
  const { tenantId } = scheduledMailAuthority(authority);
  return await withTenantAuthority<SponsorMailState | undefined>(authority, async tx => {
    const [row] = await tx
      .select({
        state: sponsorMailOutbox.state,
        leaseUntil: sql<string>`${sponsorMailOutbox.leaseUntil}::text`,
      })
      .from(sponsorMailOutbox)
      .where(and(eq(sponsorMailOutbox.tenantId, tenantId), eq(sponsorMailOutbox.id, lease.id)));
    return row?.leaseUntil === null ? row.state : undefined;
  });
}
