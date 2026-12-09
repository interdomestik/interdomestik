import { randomUUID } from 'node:crypto';

import type { TenantTransaction } from '@interdomestik/database';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import { auditLog } from '@interdomestik/database/schema';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';

import type { ContactActor } from './authority';
import { failedContact } from './contracts';

function retryableTransactionFailure(error: unknown): boolean {
  if (typeof error !== 'object' || !error) return false;
  if ('code' in error && (error.code === '40001' || error.code === '40P01')) return true;
  return 'cause' in error && error.cause !== error && retryableTransactionFailure(error.cause);
}

export async function runContactTransaction<T>(
  authority: TenantAuthority,
  command: (tx: TenantTransaction) => Promise<T>,
  retry = false
) {
  try {
    return await withPrincipalTenantContext(authority, command);
  } catch (error) {
    if (!retry || !retryableTransactionFailure(error)) return failedContact;
    try {
      return await withPrincipalTenantContext(authority, command);
    } catch {
      return failedContact;
    }
  }
}

type ContactAudit =
  | { action: 'office_agent_contact_requested' }
  | {
      action: 'office_agent_contact_outcome_recorded';
      outcome: 'contacted' | 'not_found';
      skippedNotification?: 'no_eligible_office_recipient';
    };

export async function writeContactAudit(
  tx: TenantTransaction,
  actor: ContactActor,
  requestId: string,
  event: ContactAudit
) {
  const metadata =
    event.action === 'office_agent_contact_requested'
      ? {}
      : {
          outcome: event.outcome,
          ...(event.skippedNotification ? { notificationReason: event.skippedNotification } : {}),
        };
  // db-access-guard: tenant-scoped -- reason: audit belongs to the authority's already scoped transaction.
  await tx.insert(auditLog).values({
    id: randomUUID(),
    action: event.action,
    entityType: 'office_agent_contact_request',
    entityId: requestId,
    metadata,
    tenantId: actor.tenantId,
    actorId: actor.userId,
    actorRole: actor.role,
  });
}
