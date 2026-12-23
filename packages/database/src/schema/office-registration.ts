import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

// Staff-intake PR 3 (migration 0129). Private Billing relations: FORCE RLS, owner-only policies and
// SECURITY DEFINER commands and the ten cross-module tenant FKs are SQL-managed. These stay outside the
// application schema barrel; the generate command includes this file explicitly.
const opaqueRef = `'^[a-z][a-z0-9_]{0,31}:([0-9a-f]{64}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'`;

export const officeIdentityApprovals = pgTable(
  'office_identity_approvals',
  {
    tenantId: text('tenant_id').primaryKey(),
    approvalRef: text('approval_ref').notNull(),
    normalizationVersion: text('normalization_version').notNull(),
    approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow().notNull(),
  },
  table => [
    check('office_identity_approval_ref_ck', sql`${table.approvalRef} ~ ${sql.raw(opaqueRef)}`),
    check(
      'office_identity_approval_version_ck',
      sql`${table.normalizationVersion} = 'office-mailbox-v1'`
    ),
  ]
).enableRLS();

export const officeOperatorRoleVersions = pgTable(
  'office_operator_role_versions',
  {
    tenantId: text('tenant_id').notNull(),
    userId: text('user_id').notNull(),
    version: integer('version').notNull(),
    // Actor of the latest K1 role mutation of this user (any role). Not provenance.
    grantorId: text('grantor_id'),
    changedAt: timestamp('changed_at', { withTimezone: true }).notNull(),
    // Provenance of the user's staff assignment only: an owner baseline, or the K1 grant of the
    // staff role and its grantor. A mutation of another role never changes these two columns.
    staffProvenance: text('staff_provenance'),
    staffGrantorId: text('staff_grantor_id'),
  },
  table => [
    primaryKey({
      name: 'office_operator_role_versions_pk',
      columns: [table.tenantId, table.userId],
    }),
    check(
      'office_operator_role_version_ck',
      sql`${table.version} >= 0 AND isfinite(${table.changedAt})`
    ),
    check(
      'office_operator_staff_provenance_ck',
      sql`(${table.staffProvenance} is null and ${table.staffGrantorId} is null)
        or (${table.staffProvenance} = 'owner_baseline' and ${table.staffGrantorId} is null)
        or (${table.staffProvenance} = 'k1_grant' and ${table.staffGrantorId} is not null)`
    ),
  ]
).enableRLS();

export const officeRegistrationScopes = pgTable(
  'office_registration_scopes',
  {
    id: uuid('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    branchId: text('branch_id').notNull(),
    legalEntityId: text('legal_entity_id').notNull(),
    sourceKey: text('source_key').notNull(),
    caseId: uuid('case_id').notNull(),
    mailboxCommitment: text('mailbox_commitment').notNull(),
    releaseRef: text('release_ref').notNull(),
    ownerRef: text('owner_ref').notNull(),
    recorderId: text('recorder_id').notNull(),
    proofReviewerId: text('proof_reviewer_id').notNull(),
    deciderId: text('decider_id').notNull(),
    caseVerifierId: text('case_verifier_id').notNull(),
    converterId: text('converter_id').notNull(),
    recorderVersion: integer('recorder_version').notNull(),
    proofReviewerVersion: integer('proof_reviewer_version').notNull(),
    deciderVersion: integer('decider_version').notNull(),
    validFrom: timestamp('valid_from', { withTimezone: true }).notNull(),
    validUntil: timestamp('valid_until', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  table => [
    unique('office_registration_scopes_tenant_id_uq').on(table.tenantId, table.id),
    unique('office_registration_scopes_source_uq').on(table.sourceKey),
    unique('office_registration_scopes_case_uq').on(table.caseId),
    unique('office_registration_scopes_mailbox_uq').on(table.tenantId, table.mailboxCommitment),
    check(
      'office_registration_scope_source_ck',
      sql`${table.sourceKey} = 'office:' || ${table.id}::text`
    ),
    check(
      'office_registration_scope_refs_ck',
      sql`${table.mailboxCommitment} ~ '^[0-9a-f]{64}$'
        and ${table.releaseRef} ~ ${sql.raw(opaqueRef)}
        and ${table.ownerRef} ~ ${sql.raw(opaqueRef)}`
    ),
    check(
      'office_registration_scope_operators_ck',
      sql`${table.recorderId} <> ${table.proofReviewerId}
        and ${table.recorderId} <> ${table.deciderId}
        and ${table.proofReviewerId} <> ${table.deciderId}
        and ${table.converterId} not in (${table.recorderId}, ${table.proofReviewerId}, ${table.deciderId})
        and ${table.caseVerifierId} not in (${table.recorderId}, ${table.converterId})`
    ),
    check(
      'office_registration_scope_window_ck',
      sql`isfinite(${table.validFrom}) and isfinite(${table.validUntil})
        and ${table.validFrom} < ${table.validUntil}
        and ${table.validUntil} <= ${table.validFrom} + interval '120 days'
        and least(${table.recorderVersion}, ${table.proofReviewerVersion}, ${table.deciderVersion}) >= 0`
    ),
  ]
).enableRLS();

export const officeRegistrations = pgTable(
  'office_registrations',
  {
    id: uuid('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    scopeId: uuid('scope_id').notNull(),
    state: text('state').notNull(),
    revision: integer('revision').notNull(),
    listId: text('list_id'),
    rowId: text('row_id'),
    memberName: text('member_name'),
    memberEmail: text('member_email'),
    proofReviewedBy: text('proof_reviewed_by'),
    proofReviewedAt: timestamp('proof_reviewed_at', { withTimezone: true }),
    proofEvidenceRef: text('proof_evidence_ref'),
    proofPaidThrough: date('proof_paid_through'),
    memberUserId: text('member_user_id'),
    periodId: uuid('period_id'),
    suspensionReason: text('suspension_reason'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  table => [
    unique('office_registrations_scope_uq').on(table.scopeId),
    foreignKey({
      name: 'office_registrations_scope_fk',
      columns: [table.tenantId, table.scopeId],
      foreignColumns: [officeRegistrationScopes.tenantId, officeRegistrationScopes.id],
    }),
    check(
      'office_registration_state_ck',
      sql`${table.state} in ('authorized', 'pending', 'proof_verified', 'rejected', 'registered', 'suspended')
        and ${table.revision} >= 0 and isfinite(${table.updatedAt})`
    ),
    check(
      'office_registration_submission_ck',
      sql`(${table.state} = 'authorized') = (${table.listId} is null)
        and num_nonnulls(${table.listId}, ${table.rowId}, ${table.memberName}, ${table.memberEmail}) in (0, 4)
        and (${table.memberEmail} is null or (${table.memberEmail} = lower(btrim(${table.memberEmail}))
          and ${table.memberEmail} ~ '^[^@[:space:]]+@[^@[:space:]]+$'))
        and (${table.memberName} is null or ${table.memberName} ~ '[^[:space:]]')`
    ),
    check(
      'office_registration_proof_ck',
      sql`num_nonnulls(${table.proofReviewedBy}, ${table.proofReviewedAt}, ${table.proofEvidenceRef}, ${table.proofPaidThrough})
          = case when ${table.state} in ('proof_verified', 'registered', 'suspended') then 4
            when ${table.state} in ('authorized', 'pending') then 0
            else num_nonnulls(${table.proofReviewedBy}) * 4 end
        and (${table.proofReviewedAt} is null or isfinite(${table.proofReviewedAt}))`
    ),
    check(
      'office_registration_member_ck',
      sql`((${table.state} in ('registered', 'suspended')) = (${table.memberUserId} is not null))
        and (${table.memberUserId} is null) = (${table.periodId} is null)
        and ((${table.state} = 'suspended') = (${table.suspensionReason} is not null))
        and (${table.suspensionReason} is null or ${table.suspensionReason} ~ '^[a-z][a-z0-9_]{0,31}$')`
    ),
  ]
).enableRLS();

export const officeRegistrationReceipts = pgTable(
  'office_registration_receipts',
  {
    tenantId: text('tenant_id').notNull(),
    actorId: text('actor_id').notNull(),
    operationKey: uuid('operation_key').notNull(),
    registrationId: uuid('registration_id')
      .notNull()
      .references(() => officeRegistrations.id),
    operation: text('operation').notNull(),
    requestDigest: text('request_digest').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
  },
  table => [
    primaryKey({
      name: 'office_registration_receipts_pk',
      columns: [table.tenantId, table.actorId, table.operationKey],
    }),
    check(
      'office_registration_receipt_operation_ck',
      sql`${table.operation} in ('submit', 'verify_proof', 'reject', 'approve_and_fulfill', 'suspend')`
    ),
    check('office_registration_receipt_digest_ck', sql`${table.requestDigest} ~ '^[0-9a-f]{64}$'`),
  ]
).enableRLS();
