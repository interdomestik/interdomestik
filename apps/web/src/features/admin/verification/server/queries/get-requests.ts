import { cashVersion } from '@interdomestik/domain-leads/cash-decision';
import { branches, documents, user } from '@interdomestik/database/schema';
import { leadPaymentAttempts, memberLeads } from '@interdomestik/database/schema/leads';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { aliasedTable, and, asc, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CashVerificationRequestDTO, VerificationView } from '../types';
import {
  canResendActivationInvite,
  resolveVerificationReadScope,
  type VerificationReadContext,
  type VerificationReadScope,
} from './read-access';

const VERIFICATION_QUEUE_LIMIT = 100;
const exactVerificationQueueCount = z
  .number()
  .int()
  .min(0)
  .max(VERIFICATION_QUEUE_LIMIT)
  .brand<'ExactVerificationQueueCount'>();
export type VerificationQueueCount = z.infer<typeof exactVerificationQueueCount> | '100+';
type VerificationTransaction = Parameters<Parameters<typeof withTenantAuthority>[1]>[0];
export type VerificationQueueRow = Pick<
  CashVerificationRequestDTO,
  'id' | 'firstName' | 'lastName' | 'amount' | 'currency' | 'status'
>;

function verificationQueueOrder() {
  return [
    desc(leadPaymentAttempts.isResubmission),
    asc(leadPaymentAttempts.createdAt),
    asc(leadPaymentAttempts.id),
  ];
}

function verificationJoins(tenantId: string) {
  return {
    lead: eq(memberLeads.id, leadPaymentAttempts.leadId),
    branch: eq(memberLeads.branchId, branches.id),
    agent: eq(memberLeads.agentId, user.id),
    document: and(
      eq(documents.entityId, leadPaymentAttempts.id),
      eq(documents.entityType, 'payment_attempt'),
      eq(documents.tenantId, tenantId),
      isNull(documents.deletedAt),
      // The queue links to one proof. The details drawer lists all admitted proofs.
      eq(
        documents.id,
        sql`(
        select proof.id from documents as proof
        where proof.entity_id = lead_payment_attempts.id
          and proof.entity_type = ${'payment_attempt'}
          and proof.tenant_id = ${tenantId}
          and proof.deleted_at is null
        order by proof.uploaded_at desc, proof.id desc
        limit 1
      )`
      )
    ),
  };
}

function verificationConditions(
  tenantId: string,
  readScope: Exclude<VerificationReadScope, { kind: 'none' }>,
  { view, query }: { view: VerificationView; query?: string }
) {
  const conditions = [
    eq(leadPaymentAttempts.tenantId, tenantId),
    eq(leadPaymentAttempts.method, 'cash'),
    // Join condition safety
    eq(memberLeads.id, leadPaymentAttempts.leadId),
  ];

  // View Filter
  if (view === 'queue') {
    conditions.push(inArray(leadPaymentAttempts.status, ['pending', 'needs_info']));
  } else {
    conditions.push(inArray(leadPaymentAttempts.status, ['succeeded', 'rejected']));
  }

  // Search Filter (Lead Name, Email, ID)
  if (query && query.trim().length > 0) {
    const q = `%${query.trim()}%`;
    conditions.push(
      or(
        ilike(memberLeads.firstName, q),
        ilike(memberLeads.lastName, q),
        ilike(memberLeads.email, q),
        ilike(leadPaymentAttempts.id, q)
      )!
    );
  }

  // If staff/BM, strictly limit to their branch
  if (readScope.kind === 'branch') {
    conditions.push(eq(memberLeads.branchId, readScope.branchId));
  }
  return and(...conditions);
}

/** The preview joins only single rows by primary key, so each attempt counts once. */
export async function readVerificationQueuePreview(
  tx: VerificationTransaction,
  ctx: VerificationReadContext
): Promise<{ count: VerificationQueueCount; rows: VerificationQueueRow[] }> {
  const readScope = resolveVerificationReadScope(ctx);
  if (readScope.kind === 'none') return { count: exactVerificationQueueCount.parse(0), rows: [] };

  const joins = verificationJoins(ctx.tenantId);
  const queue = tx
    .select({
      id: leadPaymentAttempts.id,
      firstName: memberLeads.firstName,
      lastName: memberLeads.lastName,
      amount: leadPaymentAttempts.amount,
      currency: leadPaymentAttempts.currency,
      status: leadPaymentAttempts.status,
      isResubmission: leadPaymentAttempts.isResubmission,
      createdAt: leadPaymentAttempts.createdAt,
    })
    .from(leadPaymentAttempts)
    .innerJoin(memberLeads, joins.lead)
    .innerJoin(branches, joins.branch)
    .innerJoin(user, joins.agent)
    .where(verificationConditions(ctx.tenantId, readScope, { view: 'queue' }))
    .orderBy(...verificationQueueOrder())
    .limit(VERIFICATION_QUEUE_LIMIT + 1)
    .as('verification_queue');
  const { id, firstName, lastName, amount, currency, status } = queue;
  const result = await tx
    .select({
      id,
      firstName,
      lastName,
      amount,
      currency,
      status,
      total: sql<number>`count(*) over ()`.mapWith(Number),
    })
    .from(queue)
    .orderBy(desc(queue.isResubmission), asc(queue.createdAt), asc(id))
    .limit(3);
  const total = result[0]?.total ?? 0;
  return {
    count: total > VERIFICATION_QUEUE_LIMIT ? '100+' : exactVerificationQueueCount.parse(total),
    rows: result.map(({ total: _total, ...row }) => row),
  };
}

// Query: Get Verification Requests (Queue or History)
// OPS-GRADE: Strict tenant + RBAC scoping + Search + Pagination(limit)
export async function getVerificationRequests(
  ctx: VerificationReadContext,
  params: { view: VerificationView; query?: string }
): Promise<CashVerificationRequestDTO[]> {
  const { tenantId, userRole } = ctx;
  const { view } = params;

  // RBAC: resource admission before any transaction (throws FORBIDDEN for other roles)
  const readScope = resolveVerificationReadScope(ctx);
  // Staff/BM without a branch have no scope
  if (readScope.kind === 'none') {
    return [];
  }

  // Verifier Alias for History Join
  const verifier = aliasedTable(user, 'verifier');
  // History rows of converted members who have not yet proven their mailbox (ACQ-2b2 resend).
  const member = aliasedTable(user, 'member');
  const showActivation = view === 'history' && canResendActivationInvite(userRole);

  // Limit: Keep UI fast
  const limit = view === 'history' ? 50 : VERIFICATION_QUEUE_LIMIT;
  const joins = verificationJoins(tenantId);

  return withTenantAuthority(ctx.authority, async tx => {
    // Resubmissions first, then oldest in the queue. History shows newest updates first.
    const orderBy =
      view === 'queue' ? verificationQueueOrder() : [desc(leadPaymentAttempts.updatedAt)];
    let queryBuilder = tx
      .select({
        id: leadPaymentAttempts.id,
        leadId: memberLeads.id,
        firstName: memberLeads.firstName,
        lastName: memberLeads.lastName,
        email: memberLeads.email,
        amount: leadPaymentAttempts.amount,
        currency: leadPaymentAttempts.currency,
        status: leadPaymentAttempts.status,
        isResubmission: leadPaymentAttempts.isResubmission,
        createdAt: leadPaymentAttempts.createdAt,
        updatedAt: leadPaymentAttempts.updatedAt,
        observedVersion: cashVersion(),
        // Branch Info
        branchId: branches.id,
        branchCode: branches.code,
        branchName: branches.name,
        // Agent Info
        agentId: user.id, // Original 'user' table is Agent via join below
        agentName: user.name,
        agentEmail: user.email,
        // Document Info
        documentId: documents.id,
        documentPath: documents.storagePath,
        // Audit Info
        verificationNote: leadPaymentAttempts.verificationNote,
        verifierName: view === 'history' ? verifier.name : sql<null>`null`,
        memberEmailVerified: showActivation ? member.emailVerified : sql<null>`null`,
      })
      .from(leadPaymentAttempts)
      .innerJoin(memberLeads, joins.lead)
      .innerJoin(branches, joins.branch)
      .innerJoin(user, joins.agent)
      .leftJoin(documents, joins.document);

    // Conditional Join for Verifier (Only in History)
    if (view === 'history') {
      // Drizzle chain allows dynamic joins.
      queryBuilder = queryBuilder.leftJoin(
        verifier,
        eq(leadPaymentAttempts.verifiedBy, verifier.id)
      );
    }

    if (showActivation) {
      queryBuilder = queryBuilder.leftJoin(
        member,
        and(
          eq(leadPaymentAttempts.status, 'succeeded'),
          eq(memberLeads.status, 'converted'),
          eq(member.id, memberLeads.convertedUserId),
          eq(member.tenantId, tenantId)
        )
      );
    }

    const rows = await queryBuilder
      .where(verificationConditions(tenantId, readScope, params))
      .orderBy(...orderBy)
      .limit(limit);

    return rows.map(({ memberEmailVerified, ...row }) => ({
      ...row,
      memberActivationPending: memberEmailVerified === false,
    })) as CashVerificationRequestDTO[];
  });
}
