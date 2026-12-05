import { z } from 'zod';

import { skopjeDate } from '../port/calendar';
import type { PriorPaidCommandRefusal } from './command-types';

const opaque = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9][A-Za-z0-9:._-]*$/u);
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const instant = z.string().datetime({ offset: true });
const day = z.iso.date();
const origin = z.enum(['prior_paid_individual', 'prior_paid_company']);
const targetKind = z.enum(['individual_source', 'company_year']);
const root = {
  tenantId: opaque,
  legalEntityId: opaque,
  listId: opaque,
  origin,
  listDigest: digest,
};
const subject = {
  ...root,
  importRowId: opaque,
  memberUserId: opaque,
  memberVerifiedAt: instant,
  evidenceClass: z.enum(['invoice', 'receipt']),
  evidenceRef: opaque,
  sourcePaidThrough: day,
};
const principal = z.strictObject({
  authenticated: z.boolean(),
  tenantId: opaque,
  homeTenantId: opaque,
  actorUserId: opaque,
  databaseActorUserId: opaque,
  databaseTenantId: opaque,
  sessionExpiresAt: instant,
});
const designation = z.strictObject({
  tenantId: opaque,
  legalEntityId: opaque,
  targetKind,
  targetId: opaque,
  actorUserId: opaque,
  issuerUserId: opaque,
  designationId: opaque,
  revision: z.number().int().positive(),
  validFrom: instant,
  validUntil: instant,
  revoked: z.boolean(),
});
const source = z.strictObject({
  ...subject,
  handle: opaque,
  targetKind,
  targetId: opaque,
  state: z.enum(['available', 'inaccessible', 'replaced', 'revoked']),
  objectVersion: opaque,
  contentDigest: digest,
  recorderUserId: opaque,
  recorderAuthorityVersion: opaque,
  recordedAt: instant,
});
const financeInput = z.strictObject({
  principal,
  designation,
  subject: z.strictObject(subject),
  evidence: source.nullable(),
  scope: z.strictObject({ kind: targetKind, id: opaque }),
  sourceVersionHandle: opaque,
  at: z.date(),
});

type ContractValidation =
  Readonly<{ ok: true }> | Readonly<{ ok: false; code: PriorPaidCommandRefusal }>;
const refused = (code: PriorPaidCommandRefusal): ContractValidation => ({ ok: false, code });

/** Pure consistency validation of already-resolved facts. It cannot authenticate a source. */
export function validatePriorPaidFinanceProof(input: unknown): ContractValidation {
  const parsed = financeInput.safeParse(input);
  if (!parsed.success) return refused('invalid');
  const {
    principal: actor,
    designation: grant,
    subject: row,
    evidence,
    scope,
    sourceVersionHandle,
    at,
  } = parsed.data;
  const now = at.getTime();
  const scoped =
    actor.tenantId === row.tenantId &&
    actor.homeTenantId === row.tenantId &&
    actor.databaseTenantId === row.tenantId &&
    actor.databaseActorUserId === actor.actorUserId;
  if (!actor.authenticated || !scoped || Date.parse(actor.sessionExpiresAt) <= now)
    return refused('forbidden');
  const designated =
    grant.tenantId === row.tenantId &&
    grant.legalEntityId === row.legalEntityId &&
    grant.actorUserId === actor.actorUserId &&
    grant.issuerUserId !== actor.actorUserId &&
    grant.targetKind === scope.kind &&
    grant.targetId === scope.id &&
    !grant.revoked &&
    Date.parse(grant.validFrom) <= now &&
    Date.parse(grant.validUntil) > now;
  const kindMatches =
    (row.origin === 'prior_paid_individual' && scope.kind === 'individual_source') ||
    (row.origin === 'prior_paid_company' && scope.kind === 'company_year');
  if (!designated || !kindMatches) return refused('forbidden');
  if (!evidence || evidence.state !== 'available') return refused('proof_unavailable');
  if (
    evidence.handle !== sourceVersionHandle ||
    evidence.targetKind !== scope.kind ||
    evidence.targetId !== scope.id
  )
    return refused('proof_mismatch');
  if (evidence.recorderUserId === actor.actorUserId) return refused('forbidden');
  if (
    Object.keys(subject).some(
      key => evidence[key as keyof typeof evidence] !== row[key as keyof typeof row]
    )
  )
    return refused('proof_mismatch');
  if (Date.parse(evidence.recordedAt) > now || Date.parse(row.memberVerifiedAt) > now)
    return refused('proof_unavailable');
  if (row.sourcePaidThrough < skopjeDate(at)) return refused('expired');
  return { ok: true };
}
