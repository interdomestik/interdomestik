import { sql } from 'drizzle-orm';
import {
  foreignKey,
  index,
  integer,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { claimCorrespondence } from './claim-correspondence';

// Migration 0132 manages the deferred cascading upload-time FK and its paired document index.
export const claimDocumentUploadTimes = pgTable('claim_document_upload_times', {
  tenantId: text('tenant_id').notNull(),
  documentId: text('document_id').primaryKey(),
  uploadedAt: timestamp('uploaded_at', { withTimezone: true, precision: 3 }).notNull(),
}).enableRLS();

export const claimCorrespondenceDispatchProofs = pgTable(
  'claim_correspondence_dispatch_proofs',
  {
    tenantId: text('tenant_id').notNull(),
    claimId: text('claim_id').notNull(),
    correspondenceId: uuid('correspondence_id').primaryKey(),
    destination: text('destination').notNull(),
    addressSource: text('address_source').notNull(),
    sourceReference: text('source_reference').notNull(),
    recordedBy: text('recorded_by').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    activeDeliveredId: uuid('active_delivered_id'),
    activeAcknowledgedId: uuid('active_acknowledged_id'),
    version: integer('version').notNull().default(0),
  },
  t => [
    uniqueIndex('claim_dispatch_proofs_case_id_uq').on(t.tenantId, t.claimId, t.correspondenceId),
    foreignKey({
      name: 'claim_dispatch_proofs_entry_fk',
      columns: [t.tenantId, t.claimId, t.correspondenceId],
      foreignColumns: [
        claimCorrespondence.tenantId,
        claimCorrespondence.claimId,
        claimCorrespondence.id,
      ],
    }),
    pgPolicy('claim_dispatch_proofs_staff', {
      as: 'restrictive',
      for: 'select',
      using: sql`public.claim_recipient_proof_visible(${t.tenantId}, ${t.claimId})`,
    }),
  ]
).enableRLS();

export const claimCorrespondenceDispatchFiles = pgTable(
  'claim_correspondence_dispatch_files',
  {
    tenantId: text('tenant_id').notNull(),
    claimId: text('claim_id').notNull(),
    correspondenceId: uuid('correspondence_id').notNull(),
    documentId: text('document_id').notNull(),
    uploadedAt: timestamp('uploaded_at', { withTimezone: true, precision: 3 }).notNull(),
  },
  t => [
    uniqueIndex('claim_dispatch_files_entry_document_uq').on(t.correspondenceId, t.documentId),
    foreignKey({
      name: 'claim_dispatch_files_proof_fk',
      columns: [t.tenantId, t.claimId, t.correspondenceId],
      foreignColumns: [
        claimCorrespondenceDispatchProofs.tenantId,
        claimCorrespondenceDispatchProofs.claimId,
        claimCorrespondenceDispatchProofs.correspondenceId,
      ],
    }),
    pgPolicy('claim_dispatch_files_staff', {
      as: 'restrictive',
      for: 'select',
      using: sql`public.claim_recipient_proof_visible(${t.tenantId}, ${t.claimId})`,
    }),
  ]
).enableRLS();

export const claimCorrespondenceObservations = pgTable(
  'claim_correspondence_observations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: text('tenant_id').notNull(),
    claimId: text('claim_id').notNull(),
    correspondenceId: uuid('correspondence_id').notNull(),
    correlationId: uuid('correlation_id').notNull(),
    kind: text('kind').notNull(),
    eventAt: timestamp('event_at', { withTimezone: true, precision: 3 }).notNull(),
    evidenceDocumentId: text('evidence_document_id'),
    receiptReference: text('receipt_reference'),
    attestation: text('attestation'),
    correctsId: uuid('corrects_id'),
    correctionReason: text('correction_reason'),
    recordedBy: text('recorded_by').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  t => [
    index('claim_observations_history_idx').on(t.correspondenceId, t.recordedAt, t.id),
    uniqueIndex('claim_observations_correlation_uq').on(t.tenantId, t.correlationId),
    uniqueIndex('claim_observations_correction_uq').on(t.correctsId),
    foreignKey({
      name: 'claim_observations_proof_fk',
      columns: [t.tenantId, t.claimId, t.correspondenceId],
      foreignColumns: [
        claimCorrespondenceDispatchProofs.tenantId,
        claimCorrespondenceDispatchProofs.claimId,
        claimCorrespondenceDispatchProofs.correspondenceId,
      ],
    }),
    pgPolicy('claim_observations_staff', {
      as: 'restrictive',
      for: 'select',
      using: sql`public.claim_recipient_proof_visible(${t.tenantId}, ${t.claimId})`,
    }),
  ]
).enableRLS();
