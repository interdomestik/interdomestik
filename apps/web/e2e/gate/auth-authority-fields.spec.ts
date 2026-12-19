import { account, db, eq, session as authSession, user } from '@interdomestik/database';
import { expect, test, type APIRequestContext, type TestInfo } from '@playwright/test';
import { DOOR_ADMISSION_TENANT } from '../fixtures/door-signup';

// One entry door: public sign-up admits only the door's admission tenant, deferred. Every other
// selector is refused by the route guard before Better Auth runs, so nothing is written.
const FOREIGN_TENANT = DOOR_ADMISSION_TENANT === 'tenant_mk' ? 'tenant_ks' : 'tenant_mk';
const REFUSED_SELECTORS = [
  ['resolved mode for the admission tenant', { tenant: DOOR_ADMISSION_TENANT, mode: 'resolved' }],
  ['resolved mode for a foreign tenant', { tenant: FOREIGN_TENANT, mode: 'resolved' }],
  ['deferred mode for a foreign tenant', { tenant: FOREIGN_TENANT, mode: 'deferred' }],
  ['an unknown tenant id', { tenant: 'tenant_unknown_sec_auth01', mode: 'deferred' }],
] as const;

function doorOrigin(testInfo: TestInfo): { baseURL: string; origin: string } {
  const baseURL = testInfo.project.use.baseURL?.toString();
  if (!baseURL) throw new Error('Project baseURL is required');
  return { baseURL, origin: new URL(baseURL).origin };
}

async function removeUser(email: string): Promise<void> {
  const created = await db.query.user.findFirst({
    where: eq(user.email, email),
    columns: { id: true },
  });
  if (!created) return;
  await db.delete(account).where(eq(account.userId, created.id));
  await db.delete(authSession).where(eq(authSession.userId, created.id));
  await db.delete(user).where(eq(user.id, created.id));
}

function signUp(
  request: APIRequestContext,
  baseURL: string,
  origin: string,
  data: Record<string, unknown>
) {
  return request.post('/api/auth/sign-up/email', {
    data,
    headers: { Origin: origin, Referer: `${baseURL}/register` },
  });
}

test.describe('SEC-AUTH01 Better Auth authority gate', () => {
  for (const [label, onboarding] of REFUSED_SELECTORS) {
    test(`door refuses sign-up with ${label} and writes nothing`, async ({ browser }, testInfo) => {
      const { baseURL, origin } = doorOrigin(testInfo);
      const slug = label.replaceAll(' ', '-');
      const email = `sec-auth01-refused-${slug}-${testInfo.project.name}-${Date.now()}@example.com`;
      const context = await browser.newContext({
        baseURL: origin,
        extraHTTPHeaders: testInfo.project.use.extraHTTPHeaders,
        storageState: { cookies: [], origins: [] },
      });
      try {
        const refused = await signUp(context.request, baseURL, origin, {
          email,
          password: 'Password123!',
          name: 'Authority Refused',
          onboarding,
          tenantId: onboarding.tenant,
          tenantClassificationPending: false,
        });
        expect(refused.status(), await refused.text()).toBe(401);
        expect(await refused.json()).toMatchObject({ code: 'WRONG_TENANT_CONTEXT' });
        expect(refused.headers()['set-cookie']).toBeUndefined();
        expect(await db.query.user.findFirst({ where: eq(user.email, email) })).toBeUndefined();
        expect(await context.cookies(origin)).toEqual([]);
      } finally {
        await removeUser(email);
        await context.close();
      }
    });
  }

  test('signup is canonical and generic update is atomic', async ({ browser }, testInfo) => {
    const { baseURL, origin } = doorOrigin(testInfo);
    const tenant = DOOR_ADMISSION_TENANT;
    const hostileBranch = tenant === 'tenant_mk' ? 'ks_branch_a' : 'mk_branch_a';
    const email = `sec-auth01-${testInfo.project.name}-${Date.now()}@example.com`;
    const context = await browser.newContext({
      baseURL: origin,
      extraHTTPHeaders: testInfo.project.use.extraHTTPHeaders,
      storageState: { cookies: [], origins: [] },
    });

    try {
      // Every authority field is hostile. `tenantClassificationPending: false` is the opposite of
      // what deferred admission assigns, so a smuggled value would show in the created user.
      const created = await signUp(context.request, baseURL, origin, {
        email,
        password: 'Password123!',
        name: 'Authority Original',
        onboarding: { tenant, mode: 'deferred' },
        role: 'super_admin',
        tenantId: FOREIGN_TENANT,
        branchId: hostileBranch,
        memberNumber: 'ATTACKER',
        tenantClassificationPending: false,
        agentId: 'agent-attacker',
        referralCode: 'OWNED',
      });
      expect(created.status(), await created.text()).toBe(200);
      const createdBody = await created.json();
      expect(createdBody.user).toMatchObject({
        role: 'member',
        tenantId: tenant,
        branchId: null,
        tenantClassificationPending: true,
        agentId: null,
        referralCode: null,
      });
      expect(createdBody.user.memberNumber).not.toBe('ATTACKER');

      const before = await db.query.user.findFirst({ where: eq(user.email, email) });
      expect(before).toMatchObject({ tenantId: tenant, tenantClassificationPending: true });
      for (const poisoned of [
        { name: 'Poisoned', role: 'super_admin', tenantClassificationPending: false },
        { tenantClassificationPending: false },
      ]) {
        const denied = await context.request.post('/api/auth/update-user', {
          data: poisoned,
          headers: { Origin: origin, Referer: `${baseURL}/member/profile` },
        });
        expect(denied.status()).toBe(400);
        expect(await denied.json()).toMatchObject({ code: 'AUTHORITY_FIELD_NOT_WRITABLE' });
        expect(denied.headers()['set-cookie']).toBeUndefined();
        const afterDenied = await db.query.user.findFirst({ where: eq(user.email, email) });
        expect(afterDenied).toEqual(before);
      }

      const safe = await context.request.post('/api/auth/update-user', {
        data: { name: 'Authority Changed', image: 'https://example.test/a.png' },
        headers: { Origin: origin, Referer: `${baseURL}/member/profile` },
      });
      expect(safe.status(), await safe.text()).toBe(200);
      const afterSafe = await db.query.user.findFirst({ where: eq(user.email, email) });
      expect(afterSafe).toMatchObject({
        name: 'Authority Changed',
        role: before?.role,
        tenantId: before?.tenantId,
        branchId: before?.branchId,
        tenantClassificationPending: true,
        agentId: before?.agentId,
      });
    } finally {
      await removeUser(email);
      await context.close();
    }
  });
});
