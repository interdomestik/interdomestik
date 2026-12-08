import { E2E_USERS, agentClients, claims, db, user } from '@interdomestik/database';
import { claimLifecycleFieldsForStatus } from '@interdomestik/database/claim-lifecycle';
import type { Page, TestInfo } from '@playwright/test';
import { and, desc, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { expect, test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';

// Owner decision 2026-12-08: the agent portal has no claim views. Agent claim access is
// deny-by-default (ACT-04) and client attribution never grants it (IDA-CRM-007).
const SUBMITTED_LIFECYCLE = claimLifecycleFieldsForStatus('submitted');
const CLAIM_SURFACE_TEST_IDS = [
  'agent-claims-page',
  'agent-claim-row',
  'agent-claims-pro-page',
  'claim-row',
  'workspace-selected-claim-id',
  'workspace-claim-not-accessible',
  'workspace-card-claims',
  'agent-claims-queue-cta',
  'messaging-panel',
] as const;

type AttributedClaim = {
  claimId: string;
  title: string;
  memberId: string;
  createdFallback: boolean;
};

function isMkProject(testInfo: TestInfo): boolean {
  return testInfo.project.name.includes('mk');
}

/** A claim of a member actively attributed to the seeded agent: attribution must not open it. */
async function resolveAttributedClaim(agentEmail: string): Promise<AttributedClaim> {
  const seededAgent = await db.query.user.findFirst({
    where: eq(user.email, agentEmail),
    columns: { id: true, tenantId: true, branchId: true },
  });
  if (!seededAgent?.id || !seededAgent.tenantId) {
    throw new Error(`Expected seeded agent with tenant context for ${agentEmail}`);
  }

  const assignment = await db.query.agentClients.findFirst({
    where: and(
      eq(agentClients.tenantId, seededAgent.tenantId),
      eq(agentClients.agentId, seededAgent.id),
      eq(agentClients.status, 'active')
    ),
    columns: { memberId: true },
    orderBy: [desc(agentClients.id)],
  });
  if (!assignment?.memberId) {
    throw new Error(`Expected seeded active assignment for ${agentEmail}`);
  }

  const existing = await db.query.claims.findFirst({
    where: and(
      eq(claims.tenantId, seededAgent.tenantId),
      eq(claims.userId, assignment.memberId),
      eq(claims.caseLifecycleState, SUBMITTED_LIFECYCLE.caseLifecycleState),
      eq(claims.recoveryLifecycleState, SUBMITTED_LIFECYCLE.recoveryLifecycleState)
    ),
    columns: { id: true, title: true },
    orderBy: [desc(claims.createdAt)],
  });
  if (existing?.id) {
    return {
      claimId: existing.id,
      title: existing.title,
      memberId: assignment.memberId,
      createdFallback: false,
    };
  }

  const claimId = `e2e-${randomUUID()}`;
  const title = `E2E attributed claim ${claimId}`;
  await db.insert(claims).values({
    id: claimId,
    tenantId: seededAgent.tenantId,
    userId: assignment.memberId,
    title,
    companyName: 'Interdomestik QA',
    category: 'vehicle',
    branchId: seededAgent.branchId ?? null,
    ...SUBMITTED_LIFECYCLE,
  });
  return { claimId, title, memberId: assignment.memberId, createdFallback: true };
}

async function cleanupFallbackClaim(claim: AttributedClaim): Promise<void> {
  if (!claim.createdFallback) return;
  try {
    await db.delete(claims).where(eq(claims.id, claim.claimId));
  } catch (error) {
    console.warn(
      `[agent-no-claim-views-e2e] Failed to cleanup fallback claim ${claim.claimId}:`,
      error instanceof Error ? error.message : String(error)
    );
  }
}

async function expectNoClaimData(page: Page, claim: AttributedClaim, label: string) {
  for (const testId of CLAIM_SURFACE_TEST_IDS) {
    await expect(page.getByTestId(testId), `${label} ${testId}`).toHaveCount(0);
  }
  await expect(page.locator('a[href*="/claims"]'), `${label} claim links`).toHaveCount(0);
  const html = await page.content();
  expect(html.includes(claim.claimId), `${label} claim id`).toBe(false);
  expect(html.includes(claim.title), `${label} claim title`).toBe(false);
}

test.describe('Agent portal has no claim views', () => {
  test('retired agent claim URLs land on the workspace without claim data', async ({
    agentPage: page,
  }, testInfo) => {
    const agentEmail = isMkProject(testInfo) ? E2E_USERS.MK_AGENT.email : E2E_USERS.KS_AGENT.email;
    const claim = await resolveAttributedClaim(agentEmail);
    const id = encodeURIComponent(claim.claimId);
    const workspace = routes.agentWorkspace(testInfo);
    const locale = routes.getLocale(testInfo);

    try {
      for (const path of [
        `/${locale}/agent/claims`,
        `/${locale}/agent/claims?claimId=${id}`,
        routes.agentWorkspaceClaims(testInfo),
        `${routes.agentWorkspaceClaims(testInfo)}?claimId=${id}`,
        `${routes.agentWorkspaceClaims(testInfo)}?selected=${id}`,
      ]) {
        await gotoApp(page, path, testInfo, { marker: 'agent-pro-shell' });
        await expect(page, path).toHaveURL(url => url.pathname === workspace && url.search === '');
        await expectNoClaimData(page, claim, path);
      }
    } finally {
      await cleanupFallbackClaim(claim);
    }
  });

  test('attributed client detail, member list and workspace carry no claim data', async ({
    agentPage: page,
  }, testInfo) => {
    const agentEmail = isMkProject(testInfo) ? E2E_USERS.MK_AGENT.email : E2E_USERS.KS_AGENT.email;
    const claim = await resolveAttributedClaim(agentEmail);
    const locale = routes.getLocale(testInfo);

    try {
      for (const path of [
        routes.agentMemberDetail(claim.memberId, testInfo),
        `/${locale}/agent/clients/${encodeURIComponent(claim.memberId)}`,
      ]) {
        await gotoApp(page, path, testInfo, { marker: 'agent-member-detail-ready' });
        await expectNoClaimData(page, claim, path);
      }

      await gotoApp(page, routes.agentMembers(testInfo), testInfo, {
        marker: 'agent-members-ready',
      });
      await expect(page.getByTestId('agent-attention-queue')).toHaveCount(0);
      await expect(page.getByTestId('agent-member-attention-badge')).toHaveCount(0);
      await expectNoClaimData(page, claim, 'agent members');

      await gotoApp(page, routes.agentWorkspace(testInfo), testInfo, {
        marker: 'agent-pro-shell',
      });
      await expectNoClaimData(page, claim, 'agent workspace');
    } finally {
      await cleanupFallbackClaim(claim);
    }
  });
});
