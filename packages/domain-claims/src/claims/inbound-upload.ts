import { randomUUID } from 'node:crypto';

import { and, eq, exists, getTableColumns, isNotNull, sql } from 'drizzle-orm';
import { type TenantTransaction } from '@interdomestik/database';
import { insertClaimInboundDecision } from '@interdomestik/database/claim-evidence-object-lock';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import {
  claimInboundPilotCases,
  claimInboundUploadDecisions,
  claimDocuments,
  claims,
} from '@interdomestik/database/schema';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { z } from 'zod';

import { withRefusalDetail } from '../refusal-detail';
import { registerId, registerUuid } from './case-register-input';
import { claimLifecycleStatusNotIn } from './lifecycle-read-sql';
import { buildStaffClaimReadScope } from '../staff-claims/scope';

export const INBOUND_PDF_MAX_BYTES = 1024 * 1024;
export const inboundUploadDecisionInput = z.strictObject({
  claimId: registerId.max(128),
  correlationId: registerUuid,
  classification: z.enum(['intended-for-member', 'approved-to-show']),
  officeReceiptRef: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/),
  fileName: z
    .string()
    .min(1)
    .max(255)
    .regex(/^[^\\/\u0000-\u001f]+\.pdf$/i),
  fileSize: z.number().int().min(1).max(INBOUND_PDF_MAX_BYTES),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});

type DecisionInput = z.infer<typeof inboundUploadDecisionInput>;
export type InboundUploadDecision = typeof claimInboundUploadDecisions.$inferSelect;

export async function readInboundPilotCase(
  tx: TenantTransaction,
  tenantId: string,
  claimId: string
) {
  const [row] = await tx
    .select({
      paused: claimInboundPilotCases.paused,
      enrolledAt: claimInboundPilotCases.enrolledAt,
    })
    .from(claimInboundPilotCases)
    .where(
      and(
        eq(claimInboundPilotCases.tenantId, tenantId),
        eq(claimInboundPilotCases.claimId, claimId)
      )
    );
  return row;
}

export function isInboundPilotCase(authority: TenantAuthority, claimId: string) {
  const { tenantId } = readTenantAuthority(authority);
  return withTenantAuthority(authority, async tx => {
    const [row] = await tx
      .select({ id: claimInboundPilotCases.claimId })
      .from(claimInboundPilotCases)
      .where(
        and(
          eq(claimInboundPilotCases.tenantId, tenantId),
          eq(claimInboundPilotCases.claimId, claimId),
          isNotNull(claimInboundPilotCases.enrolledAt)
        )
      );
    return Boolean(row);
  });
}

export function readClaimUploadCutoverState(
  authority: TenantAuthority,
  homeTenantId: string,
  claimId: string,
  mode: 'staff' | 'self-supply' = 'staff'
) {
  return withTenantAuthority(authority, async tx => {
    const [status] = await tx
      .select({
        paused: claimInboundPilotCases.paused,
        enrolledAt: claimInboundPilotCases.enrolledAt,
      })
      .from(claims)
      .leftJoin(
        claimInboundPilotCases,
        and(
          eq(claimInboundPilotCases.tenantId, claims.tenantId),
          eq(claimInboundPilotCases.claimId, claims.id)
        )
      )
      .where(and(eq(claims.tenantId, homeTenantId), eq(claims.id, claimId)));
    if (!status) return 'case_unavailable';
    return status.paused === true && (mode === 'staff' || !status.enrolledAt) ? 'paused' : 'open';
  });
}

export async function readClaimUploadPaused(
  ...args: Parameters<typeof readClaimUploadCutoverState>
) {
  return (await readClaimUploadCutoverState(...args)) !== 'open';
}

async function readInboundPilotScope(
  tx: TenantTransaction,
  tenantId: string,
  claimId: string,
  principal: NonNullable<ReturnType<typeof readTenantAuthority>['principal']>,
  lock: boolean
) {
  const staffScope =
    principal.role === 'staff'
      ? buildStaffClaimReadScope({
          claimId,
          role: principal.role,
          branchId: principal.branchId,
          userId: principal.userId,
        })
      : undefined;
  const query = tx
    .select({ recipientId: claims.userId, uploaderId: claims.staffId })
    .from(claims)
    .where(
      and(
        eq(claims.tenantId, tenantId),
        eq(claims.id, claimId),
        claimLifecycleStatusNotIn(['draft']),
        staffScope
      )
    );
  const [row] = await (lock ? query.for('update') : query);
  if (!row?.recipientId || !row.uploaderId) return 'case_unavailable' as const;
  const enrollment = await readInboundPilotCase(tx, tenantId, claimId);
  if (!enrollment?.enrolledAt || enrollment.paused) return 'closed' as const;
  return { recipientId: row.recipientId, uploaderId: row.uploaderId };
}

function matchesDecision(
  row: InboundUploadDecision,
  input: DecisionInput,
  actorId: string,
  bucket: string
) {
  return (
    row.claimId === input.claimId &&
    row.decidedBy === actorId &&
    row.classification === input.classification &&
    row.officeReceiptRef === input.officeReceiptRef &&
    row.fileName === input.fileName &&
    row.fileSize === input.fileSize &&
    row.sha256 === input.sha256 &&
    row.bucket === bucket
  );
}

export async function recordInboundUploadDecision(
  authority: TenantAuthority,
  input: DecisionInput,
  storage: { bucket: string; pathForDocument: (documentId: string) => string }
) {
  const { tenantId, accessTenantId, principal } = readTenantAuthority(authority);
  const role = input.classification === 'intended-for-member' ? 'staff' : 'tenant_admin';
  if (tenantId !== accessTenantId || principal?.role !== role) {
    return { ok: false, code: 'forbidden' } as const;
  }
  return withPrincipalTenantContext(authority, async tx => {
    const scope = await readInboundPilotScope(tx, tenantId, input.claimId, principal, true);
    if (typeof scope === 'string') {
      return withRefusalDetail({ ok: false, code: 'forbidden' } as const, 'scope', scope);
    }
    if (role === 'staff' && principal.userId !== scope.uploaderId) {
      return { ok: false, code: 'forbidden' } as const;
    }
    const correlation = and(
      eq(claimInboundUploadDecisions.tenantId, tenantId),
      eq(claimInboundUploadDecisions.correlationId, input.correlationId)
    );
    const [existing] = await tx.select().from(claimInboundUploadDecisions).where(correlation);
    if (existing) return decisionResult(existing, input, principal.userId, storage.bucket);
    const documentId = 'wp12-inbound-' + randomUUID().replaceAll('-', '');
    const created = await insertClaimInboundDecision(tx, {
      tenantId,
      claimId: input.claimId,
      correlationId: input.correlationId,
      classification: input.classification,
      decidedBy: principal.userId,
      roleBasis: role,
      recipientId: scope.recipientId,
      uploaderId: scope.uploaderId,
      officeReceiptRef: input.officeReceiptRef,
      documentId,
      bucket: storage.bucket,
      filePath: storage.pathForDocument(documentId),
      fileName: input.fileName,
      mimeType: 'application/pdf',
      fileSize: input.fileSize,
      sha256: input.sha256,
    });
    if (created) return { ok: true, decisionId: created.id } as const;
    const [winner] = await tx.select().from(claimInboundUploadDecisions).where(correlation);
    return decisionResult(winner, input, principal.userId, storage.bucket);
  });
}

function decisionResult(
  row: InboundUploadDecision | undefined,
  input: DecisionInput,
  actorId: string,
  bucket: string
) {
  return row && matchesDecision(row, input, actorId, bucket)
    ? ({ ok: true, decisionId: row.id } as const)
    : ({ ok: false, code: 'conflict' } as const);
}

export async function loadInboundUploadDecisionForAction(
  tx: TenantTransaction,
  authority: TenantAuthority,
  claimId: string,
  decisionId: string,
  { forPublication = false } = {}
) {
  const { tenantId, accessTenantId, principal } = readTenantAuthority(authority);
  if (tenantId !== accessTenantId || principal?.role !== 'staff') return 'case_unavailable';
  const scope = await readInboundPilotScope(tx, tenantId, claimId, principal, forPublication);
  if (typeof scope === 'string') return scope;
  if (scope.uploaderId !== principal.userId) return 'case_unavailable';
  const published = exists(
    tx
      .select({ id: claimDocuments.id })
      .from(claimDocuments)
      .where(
        and(
          eq(claimDocuments.tenantId, claimInboundUploadDecisions.tenantId),
          eq(claimDocuments.claimId, claimInboundUploadDecisions.claimId),
          eq(claimDocuments.id, claimInboundUploadDecisions.documentId),
          eq(claimDocuments.bucket, claimInboundUploadDecisions.bucket),
          eq(claimDocuments.filePath, claimInboundUploadDecisions.filePath),
          eq(claimDocuments.uploadedBy, claimInboundUploadDecisions.uploaderId)
        )
      )
  );
  const [decision] = await tx
    .select({
      ...getTableColumns(claimInboundUploadDecisions),
      published: sql<boolean>`${published}`,
      withinDeadline: sql<boolean>`public.claim_inbound_decision_deadline(${claimInboundUploadDecisions.decidedAt}) > clock_timestamp()`,
      expiresAt: sql<number>`
      floor(extract(epoch from public.claim_inbound_decision_deadline(${claimInboundUploadDecisions.decidedAt})) * 1000)::bigint
    `.mapWith(Number),
    })
    .from(claimInboundUploadDecisions)
    .where(
      and(
        eq(claimInboundUploadDecisions.tenantId, tenantId),
        eq(claimInboundUploadDecisions.claimId, claimId),
        eq(claimInboundUploadDecisions.id, decisionId),
        eq(claimInboundUploadDecisions.uploaderId, principal.userId),
        eq(claimInboundUploadDecisions.recipientId, scope.recipientId)
      )
    );
  if (!decision) return 'decision_unavailable';
  return decision.withinDeadline || decision.published ? decision : 'closed';
}

export async function loadInboundUploadDecision(
  ...args: Parameters<typeof loadInboundUploadDecisionForAction>
) {
  const result = await loadInboundUploadDecisionForAction(...args);
  return typeof result === 'string' ? null : result;
}
