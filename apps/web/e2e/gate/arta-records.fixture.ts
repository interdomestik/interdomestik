import {
  account,
  and,
  auditLog,
  claimDocuments,
  claimDocumentAiExtractionConsents,
  claimInformationRequestEvidence,
  claimInformationRequests,
  claimMessages,
  claimResponseRequests,
  claimStageHistory,
  claims,
  commercialActionIdempotency,
  createAdminClient,
  dbAdmin,
  domainEventDeliveries,
  domainEvents,
  eq,
  freeStartDrafts,
  inArray,
  membershipPayments,
  membershipSales,
  notificationDeliveries,
  notifications,
  session,
  subscriptions,
  user,
} from '@interdomestik/database';
import { expect } from '@playwright/test';
import { fixtureLegalAcceptance } from '../fixtures/legal-acceptance.fixture';
import { artaLegalMember, type Arta } from './arta-case.fixture';
import { inSequence } from './in-sequence';
import { teardown } from './s5-saved-draft.fixture';

export const artaDocuments = (claimId: string, tenantId: string) =>
  dbAdmin.query.claimDocuments.findMany({
    where: and(eq(claimDocuments.tenantId, tenantId), eq(claimDocuments.claimId, claimId)),
  });

export const artaRequests = (claimId: string, tenantId: string) =>
  dbAdmin.query.claimInformationRequests.findMany({
    where: and(
      eq(claimInformationRequests.tenantId, tenantId),
      eq(claimInformationRequests.claimId, claimId)
    ),
  });

export const artaMessages = (claimId: string, tenantId: string) =>
  dbAdmin.query.claimMessages.findMany({
    where: and(eq(claimMessages.tenantId, tenantId), eq(claimMessages.claimId, claimId)),
  });

export async function artaCommercialState(arta: Arta, claimId: string) {
  const claim = (await arta.readCases()).find(row => row.id === claimId);
  if (!claim) throw new Error('Arta case disappeared');
  const sales = await dbAdmin
    .select({ id: membershipSales.id })
    .from(membershipSales)
    .where(
      and(eq(membershipSales.tenantId, arta.tenantId), eq(membershipSales.memberUserId, arta.id))
    );
  const payments = await dbAdmin
    .select({ id: membershipPayments.id })
    .from(membershipPayments)
    .innerJoin(
      membershipSales,
      and(
        eq(membershipSales.id, membershipPayments.saleId),
        eq(membershipSales.tenantId, membershipPayments.tenantId)
      )
    )
    .where(
      and(eq(membershipSales.tenantId, arta.tenantId), eq(membershipSales.memberUserId, arta.id))
    );
  return {
    caseLifecycleState: claim.caseLifecycleState,
    lifecycleVersion: claim.lifecycleVersion,
    recoveryLifecycleState: claim.recoveryLifecycleState,
    claimAmount: claim.claimAmount,
    statusUpdatedAt: claim.statusUpdatedAt,
    sales,
    payments,
  };
}

async function removeArtaStorage(arta: Arta, claimIds: string[]) {
  if (!arta.realStorage || claimIds.length === 0) return;
  const documents = await dbAdmin.query.claimDocuments.findMany({
    where: and(
      eq(claimDocuments.tenantId, arta.tenantId),
      inArray(claimDocuments.claimId, claimIds)
    ),
  });
  const buckets = [...new Set(documents.map(document => document.bucket))];
  await inSequence(buckets, async bucket => {
    const paths = documents
      .filter(document => document.bucket === bucket)
      .map(document => document.filePath);
    const result = await createAdminClient().storage.from(bucket).remove(paths);
    if (result.error) throw new Error('Could not remove synthetic Arta storage objects');
  });
}

async function removeArtaCases(tenantId: string, ids: string[]) {
  if (ids.length === 0) return;
  await dbAdmin.transaction(async tx => {
    const events = await tx.query.domainEvents.findMany({
      columns: { id: true },
      where: and(eq(domainEvents.tenantId, tenantId), inArray(domainEvents.entityId, ids)),
    });
    const eventIds = events.map(event => event.id);
    if (eventIds.length > 0) {
      await tx
        .delete(domainEventDeliveries)
        .where(inArray(domainEventDeliveries.eventId, eventIds));
      await tx.delete(domainEvents).where(inArray(domainEvents.id, eventIds));
    }
    const requests = await tx.query.claimInformationRequests.findMany({
      columns: { id: true },
      where: and(
        eq(claimInformationRequests.tenantId, tenantId),
        inArray(claimInformationRequests.claimId, ids)
      ),
    });
    const documents = await tx.query.claimDocuments.findMany({
      columns: { id: true },
      where: and(eq(claimDocuments.tenantId, tenantId), inArray(claimDocuments.claimId, ids)),
    });
    await tx
      .delete(auditLog)
      .where(
        and(
          eq(auditLog.tenantId, tenantId),
          inArray(auditLog.entityId, [
            ...ids,
            ...requests.map(request => request.id),
            ...documents.map(doc => doc.id),
          ])
        )
      );
    await tx.delete(notifications).where(
      and(
        eq(notifications.tenantId, tenantId),
        inArray(
          notifications.actionUrl,
          ids.flatMap(id => [`/member/claims/${id}`, `/staff/claims/${id}`])
        )
      )
    );
    await inSequence(
      [
        notificationDeliveries,
        claimResponseRequests,
        claimStageHistory,
        claimMessages,
        claimInformationRequests,
        claimInformationRequestEvidence,
        claimDocumentAiExtractionConsents,
        claimDocuments,
      ] as const,
      table =>
        tx.delete(table).where(and(eq(table.tenantId, tenantId), inArray(table.claimId, ids)))
    );
    await tx.delete(claims).where(and(eq(claims.tenantId, tenantId), inArray(claims.id, ids)));
  });
}

async function removeArtaMember(arta: Arta) {
  const drafts = await arta.readDrafts();
  await fixtureLegalAcceptance('clean', [artaLegalMember(arta)]);
  await dbAdmin.transaction(async tx => {
    await tx
      .delete(auditLog)
      .where(
        and(
          eq(auditLog.tenantId, arta.tenantId),
          inArray(auditLog.entityId, [arta.id, ...drafts.map(draft => draft.id)])
        )
      );
    const submitKeys = drafts.map(draft => `ida-ui03a2-b1:${draft.id}`);
    if (submitKeys.length > 0) {
      await tx
        .delete(commercialActionIdempotency)
        .where(
          and(
            eq(commercialActionIdempotency.tenantId, arta.tenantId),
            inArray(commercialActionIdempotency.idempotencyKey, submitKeys)
          )
        );
    }
    await tx.delete(freeStartDrafts).where(eq(freeStartDrafts.ownerUserId, arta.id));
    await tx.delete(notifications).where(eq(notifications.userId, arta.id));
    await tx.delete(subscriptions).where(eq(subscriptions.userId, arta.id));
    await tx.delete(session).where(eq(session.userId, arta.id));
    await tx.delete(account).where(eq(account.userId, arta.id));
    await tx.delete(user).where(eq(user.id, arta.id));
  });
}

export async function cleanArtaRecords(arta: Arta) {
  const ids = (await arta.readCases()).map(row => row.id);
  await teardown([
    () => removeArtaStorage(arta, ids),
    () => removeArtaCases(arta.tenantId, ids),
    () => removeArtaMember(arta),
  ]);
  expect(await arta.readCases()).toEqual([]);
  expect(await arta.readDrafts()).toEqual([]);
}
