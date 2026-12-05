import { z } from 'zod';

import type { PriorPaidCommandRefusal } from './command-types';

const opaque = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9][A-Za-z0-9:._-]*$/u);
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const instant = z.string().datetime({ offset: true });
const day = z.iso.date();
const root = z.strictObject({
  tenantId: opaque,
  legalEntityId: opaque,
  listId: opaque,
  origin: z.enum(['prior_paid_individual', 'prior_paid_company']),
  listDigest: digest,
});
const mappingSchema = z.strictObject({
  ...root.shape,
  uploadKey: opaque,
  uploadFingerprint: digest,
  importRowId: opaque,
  memberUserId: opaque,
  addressConfirmationVersion: opaque,
  approvedSourceVersion: opaque,
  canonicalizationVersion: opaque,
  confirmerUserId: opaque,
  confirmedAt: instant,
  withdrawn: z.boolean(),
});
const addressInput = z.strictObject({
  root,
  mapping: mappingSchema.nullable(),
  uploadKey: opaque,
  uploadFingerprint: digest,
  importRowId: opaque,
  memberUserId: opaque,
  canonicalizationVersion: opaque,
  addressConfirmationVersion: opaque,
  approvedSourceVersion: opaque,
  confirmerUserId: opaque,
  at: z.date(),
});
const agreementSchema = z.strictObject({
  tenantId: opaque,
  legalEntityId: opaque,
  sponsorId: opaque,
  termId: opaque,
  contractYearId: opaque,
  agreementVersionId: opaque,
  revision: z.number().int().positive(),
  digest,
  approverUserId: opaque,
  decisionId: opaque,
  decidedAt: instant,
  startsOn: day,
  endsBefore: day,
  signed: z.boolean(),
  approved: z.boolean(),
  withdrawn: z.boolean(),
});
const companyInput = z.strictObject({
  root,
  agreement: agreementSchema.nullable(),
  sponsorId: opaque,
  termId: opaque,
  contractYearId: opaque,
  commercialRevision: z.number().int().positive().nullable(),
  sourcePaidThrough: day,
  at: z.date(),
});
type Validation = Readonly<{ ok: true }> | Readonly<{ ok: false; code: PriorPaidCommandRefusal }>;
const refusal = (code: PriorPaidCommandRefusal): Validation => ({ ok: false, code });

/** Compares a trusted resolver result. A caller-authored object supplies no authority. */
export function validatePriorPaidAddressMapping(input: unknown): Validation {
  const parsed = addressInput.safeParse(input);
  if (!parsed.success) return refusal('invalid');
  const { root: list, mapping, at, ...expected } = parsed.data;
  if (!mapping || mapping.withdrawn || Date.parse(mapping.confirmedAt) > at.getTime())
    return refusal('mapping_unavailable');
  const bound = Object.entries({ ...list, ...expected }).every(
    ([key, value]) => mapping[key as keyof typeof mapping] === value
  );
  return bound ? { ok: true } : refusal('mapping_unavailable');
}

/** Checks the authoritative approval version, including nullable commercial-revision semantics. */
export function validatePriorPaidCompanyAgreement(input: unknown): Validation {
  const parsed = companyInput.safeParse(input);
  if (!parsed.success) return refusal('invalid');
  const {
    root: list,
    agreement,
    sponsorId,
    termId,
    contractYearId,
    commercialRevision,
    sourcePaidThrough,
    at,
  } = parsed.data;
  if (!agreement) return refusal('agreement_unavailable');
  const exactScope =
    list.origin === 'prior_paid_company' &&
    agreement.tenantId === list.tenantId &&
    agreement.legalEntityId === list.legalEntityId &&
    agreement.sponsorId === sponsorId &&
    agreement.termId === termId &&
    agreement.contractYearId === contractYearId;
  const approved =
    agreement.signed &&
    agreement.approved &&
    !agreement.withdrawn &&
    Date.parse(agreement.decidedAt) <= at.getTime() &&
    (commercialRevision === null || commercialRevision === agreement.revision);
  const covered =
    agreement.startsOn <= sourcePaidThrough && sourcePaidThrough < agreement.endsBefore;
  return exactScope && approved && covered ? { ok: true } : refusal('agreement_unavailable');
}
