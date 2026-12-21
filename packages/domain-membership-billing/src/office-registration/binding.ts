import {
  officeRegistrationClosed,
  officeRegistrationSqlState,
  readOfficeRegistrationBindingRow,
} from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { z } from 'zod';

import { evaluatePeriodEligibility } from '../period-eligibility/predicate';
import type { EligiblePeriod, PeriodBinding } from '../period-eligibility/types';
import { resolveOfficeActor, type OfficeOperator } from './commands';

const civilDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u);
const row = z.strictObject({
  periodId: z.uuid(),
  tenantId: z.string().min(1),
  legalEntityId: z.string().min(1),
  memberUserId: z.string().min(1),
  startsOn: civilDate,
  endsBefore: civilDate,
  importRowId: z.string().min(1),
  listId: z.string().min(1),
  origin: z.literal('prior_paid_individual'),
  listDigest: z.string().regex(/^[0-9a-f]{64}$/u),
  evidenceRef: z.string().min(1),
  sourcePaidThrough: civilDate,
  listApproved: z.boolean(),
  latestJournalEvent: z.enum(['approved', 'revoked']).nullable(),
  memberVerified: z.boolean(),
  evidenceVerified: z.boolean(),
  sourceAvailable: z.boolean(),
});

/** Projects the committed office rows into the existing period binding contract. */
export function officeBindingFromRow(raw: unknown): PeriodBinding | null {
  if (raw === null) return null;
  const parsed = row.safeParse(raw);
  if (!parsed.success) throw new Error('Office registration binding is unrecognized');
  const facts = parsed.data;
  const identity = {
    tenantId: facts.tenantId,
    memberId: facts.memberUserId,
    legalEntityId: facts.legalEntityId,
    sourceRootId: facts.listId,
    sourceVersion: facts.listDigest,
  };
  return {
    ...identity,
    periodId: facts.periodId,
    kind: 'imported',
    startsOn: facts.startsOn,
    endsBefore: facts.endsBefore,
    sourceAvailable: facts.sourceAvailable,
    revoked: facts.latestJournalEvent !== 'approved',
    evidence: {
      ...identity,
      kind: 'imported',
      importRowId: facts.importRowId,
      // The reviewer's proof and the journal decision are recorded against this exact row.
      proofRowId: facts.importRowId,
      decisionRowId: facts.importRowId,
      decisionApproved: facts.latestJournalEvent === 'approved',
      listApproved: facts.listApproved,
      memberVerified: facts.memberVerified,
      evidenceVerified: facts.evidenceVerified,
      evidenceRef: facts.evidenceRef,
      sourcePaidThrough: facts.sourcePaidThrough,
      origin: facts.origin,
    },
  };
}

export async function readOfficeRegistrationEligibility(
  authority: TenantAuthority,
  operator: OfficeOperator,
  registrationId: string,
  asOfDay: string
): Promise<
  | Readonly<{ ok: true; binding: PeriodBinding | null; eligible: EligiblePeriod | null }>
  | Readonly<{ ok: false; code: 'closed' | 'denied' }>
> {
  const actor = resolveOfficeActor(authority, operator);
  if (!actor) return { ok: false, code: 'denied' };
  let raw: unknown;
  try {
    raw = await readOfficeRegistrationBindingRow(actor, registrationId);
  } catch (error) {
    const code = officeRegistrationSqlState(error);
    if (code === 'PO101') return { ok: false, code: 'closed' };
    if (code === 'PO103') return { ok: false, code: 'denied' };
    throw error;
  }
  if (raw === officeRegistrationClosed) return { ok: false, code: 'closed' };
  const binding = officeBindingFromRow(raw);
  return {
    ok: true,
    binding,
    eligible: binding ? evaluatePeriodEligibility(binding, asOfDay) : null,
  };
}
