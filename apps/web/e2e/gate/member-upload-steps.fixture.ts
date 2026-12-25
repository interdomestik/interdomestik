import {
  and,
  claimInformationRequests,
  claims,
  db,
  E2E_USERS,
  eq,
  user,
} from '@interdomestik/database';
import { claimLifecycleFieldsForStatus } from '@interdomestik/database/claim-lifecycle';
import type { TestInfo } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { cleanupInformationRequest } from './information-request-cleanup.fixture';

export type UploadCase = Readonly<{
  claimId: string;
  claimNumber: string;
  dueAt: Date;
  memberId: string;
  requestId: string;
  tenantId: string;
}>;

const people = {
  ks: [E2E_USERS.KS_MEMBER, E2E_USERS.KS_STAFF],
  mk: [E2E_USERS.MK_MEMBER, E2E_USERS.MK_STAFF],
} as const;

export const countryOf = (info: TestInfo): 'ks' | 'mk' =>
  info.project.name.includes('mk') ? 'mk' : 'ks';

/** A case of the seeded member of one country with one open request of the office. */
export async function withUploadCase(
  country: 'ks' | 'mk',
  run: (fixture: UploadCase) => Promise<void>
): Promise<void> {
  const [member, staff] = await Promise.all(
    people[country].map(actor =>
      db.query.user.findFirst({
        where: and(eq(user.tenantId, actor.tenantId), eq(user.email, actor.email)),
      })
    )
  );
  if (!member?.tenantId || !staff) throw new Error('Seeded upload actors missing');
  const { tenantId } = member;
  const claimId = `s4-${randomUUID()}`;
  const claimNumber = `UP-${claimId.slice(3, 11).toUpperCase()}`;
  // A whole minute: the page shows no seconds.
  const dueAt = new Date('2096-12-29T11:00:00.000Z');
  try {
    await db.insert(claims).values({
      id: claimId,
      claimNumber,
      tenantId,
      accessTenantId: tenantId,
      userId: member.id,
      staffId: staff.id,
      branchId: staff.branchId,
      title: 'Upload steps case',
      category: 'vehicle',
      companyName: 'Fixture insurer',
      ...claimLifecycleFieldsForStatus('evaluation'),
    });
    const [request] = await db
      .insert(claimInformationRequests)
      .values({
        tenantId,
        claimId,
        correlationId: randomUUID(),
        requestedInformation: 'Repair estimate',
        explanationForMember: 'For the comparison with the offer',
        dueAt,
        responsibleStaffId: staff.id,
        createdByStaffId: staff.id,
        slaPosture: 'incomplete',
      })
      .returning({ id: claimInformationRequests.id });
    await run({
      claimId,
      claimNumber,
      dueAt,
      memberId: member.id,
      requestId: request.id,
      tenantId,
    });
  } finally {
    await cleanupInformationRequest(claimId, tenantId);
  }
}
