import {
  account,
  branches,
  dbAdmin,
  E2E_USERS,
  notifications,
  session,
  user,
} from '@interdomestik/database';
import { and, eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

import { fixtureLegalAcceptance } from '../fixtures/legal-acceptance.fixture';
import { inSequence } from './in-sequence';

export interface AgentInboxFixture {
  userId: string;
  email: string;
  claimTitle: string;
  typedClaimTitle: string;
  controlTitle: string;
  claimIds: string[];
  controlId: string;
}

/**
 * A disposable account that held `member`, owns stored member-claim notices, and now holds `agent`
 * (owner R-37, 2026-12-08). The shared seeded accounts are only read, for the credential hash and
 * the tenant; everything written here is removed afterwards.
 */
export async function withFormerMemberAgent<T>(
  projectName: string,
  action: (fixture: AgentInboxFixture) => Promise<T>
): Promise<T> {
  const seeded = await dbAdmin.query.user.findFirst({
    where: eq(
      user.email,
      projectName.includes('mk') ? E2E_USERS.MK_AGENT.email : E2E_USERS.KS_AGENT.email
    ),
  });
  if (!seeded?.tenantId) throw new Error('Missing seeded agent');
  const tenantId = seeded.tenantId;
  const credential = await dbAdmin.query.account.findFirst({
    where: and(eq(account.userId, seeded.id), eq(account.providerId, 'credential')),
  });
  if (!credential?.password) throw new Error('Missing seeded agent credential');

  const prefix = `inbox-r37-${randomUUID()}`;
  const userId = `${prefix}-user`;
  const branchId = `${prefix}-branch`;
  const email = `${userId}@example.test`;
  const ids = {
    typed: `${prefix}-typed`,
    message: `${prefix}-message`,
    control: `${prefix}-control`,
  };
  const claimTitle = `Claim notice ${prefix}`;
  const typedClaimTitle = `Typed claim notice ${prefix}`;
  const controlTitle = `Control notice ${prefix}`;
  const now = new Date();
  const members = [{ id: userId, tenantId, email }];
  const notice = (id: string, type: string, title: string, actionUrl: string, minute: number) => ({
    id,
    tenantId,
    userId,
    type,
    title,
    content: 'R-37 synthetic inbox fixture',
    actionUrl,
    isRead: false,
    createdAt: new Date(now.getTime() + minute * 1000),
  });
  try {
    await dbAdmin.insert(branches).values({ id: branchId, tenantId, name: prefix, slug: prefix });
    await dbAdmin.insert(user).values({
      id: userId,
      tenantId,
      name: prefix,
      email,
      role: 'member',
      emailVerified: true,
      branchId,
      createdAt: now,
      updatedAt: now,
    });
    await dbAdmin.insert(account).values({
      id: `${prefix}-credential`,
      // R-27: the credential account id equals the user id (Better Auth 1.7 signs in only that row).
      accountId: userId,
      providerId: 'credential',
      userId,
      password: credential.password,
      createdAt: now,
      updatedAt: now,
    });
    await fixtureLegalAcceptance('seed', members);
    await dbAdmin
      .insert(notifications)
      .values([
        notice(ids.typed, 'claim_status_changed', typedClaimTitle, `/member/claims/${prefix}`, 1),
        notice(ids.message, 'new_message', claimTitle, `/member/claims/${prefix}`, 2),
        notice(ids.control, 'new_message', controlTitle, '/dashboard', 3),
      ]);
    // The role changes after the notices were written; the rows keep no audience.
    await dbAdmin.update(user).set({ role: 'agent' }).where(eq(user.id, userId));
    return await action({
      userId,
      email,
      claimTitle,
      typedClaimTitle,
      controlTitle,
      claimIds: [ids.typed, ids.message],
      controlId: ids.control,
    });
  } finally {
    let cleanupError: unknown;
    await inSequence(
      [
        () => dbAdmin.delete(notifications).where(inArray(notifications.id, Object.values(ids))),
        () => dbAdmin.delete(session).where(eq(session.userId, userId)),
        () => dbAdmin.delete(account).where(eq(account.userId, userId)),
        () => fixtureLegalAcceptance('clean', members),
        () => dbAdmin.delete(user).where(eq(user.id, userId)),
        () => dbAdmin.delete(branches).where(eq(branches.id, branchId)),
      ],
      step =>
        Promise.resolve()
          .then(async () => {
            await step();
          })
          .catch((error: unknown) => {
            cleanupError ??= error;
          })
    );
    if (cleanupError) throw cleanupError;
  }
}
