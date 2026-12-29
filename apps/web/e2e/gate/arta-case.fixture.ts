import {
  type E2EUserKey,
  E2E_PASSWORD,
  and,
  claims,
  dbAdmin,
  eq,
  freeStartDrafts,
  sql,
  subscriptions,
  user,
} from '@interdomestik/database';
import { claimLifecycleFieldsForStatus } from '@interdomestik/database/claim-lifecycle';
import {
  expect,
  type Browser,
  type BrowserContext,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { hasConfiguredSupabaseStorage } from '../../src/lib/storage/storage-credentials';
import { fixtureLegalAcceptance } from '../fixtures/legal-acceptance.fixture';
import { requireDoorActor, type DoorClaim } from '../fixtures/one-door-data.fixture';
import { routes } from '../routes';
import { cleanArtaRecords } from './arta-records.fixture';
import { signInAs } from './nine-role-actor';
import { isLocalOfficeHttpUrl, requireOfficeDatabase } from './office-mk-document.fixture';
import { teardown } from './s5-saved-draft.fixture';

const actors = {
  sq: { seed: 'KS_MEMBER', staff: 'KS_STAFF', other: 'KS_MEMBER_EMPTY', foreign: 'MK_STAFF' },
  mk: { seed: 'MK_MEMBER', staff: 'MK_STAFF', other: 'MK_MEMBER', foreign: 'KS_STAFF' },
} as const;

export type Arta = {
  info: TestInfo;
  locale: 'sq' | 'mk';
  id: string;
  email: string;
  tenantId: string;
  staffId: string;
  staffName: string;
  branchId: string;
  summary: string;
  realStorage: boolean;
  open: (options?: { info?: TestInfo; actor?: 'member' | E2EUserKey }) => Promise<Page>;
  readCases: () => Promise<DoorClaim[]>;
  readDrafts: () => Promise<(typeof freeStartDrafts.$inferSelect)[]>;
};

/** Plain members only: the seed tool receives them as JSON in a child process. */
export const artaLegalMember = ({ id, tenantId, email }: Arta) => ({ id, tenantId, email });

async function signInMember(page: Page, info: TestInfo, member: Arta) {
  const origin = new URL(String(info.project.use.baseURL)).origin;
  const response = await page.request.post(origin + '/api/auth/sign-in/email', {
    data: {
      email: member.email,
      password: E2E_PASSWORD,
      additionalData: { tenantId: member.tenantId },
    },
    headers: {
      ...info.project.use.extraHTTPHeaders,
      Origin: origin,
      Referer: origin + routes.login(member.locale),
      'x-forwarded-for': '10.0.76.15',
    },
    maxRedirects: 0,
  });
  expect(response.status(), 'synthetic member sign-in').toBe(200);
  expect((await response.json()).user.id).toBe(member.id);
}

async function seedArta(arta: Arta, seedId: string) {
  const source = await dbAdmin.query.subscriptions.findFirst({
    where: and(eq(subscriptions.tenantId, arta.tenantId), eq(subscriptions.userId, seedId)),
    columns: { planId: true, planKey: true },
  });
  if (!source) throw new Error('Arta needs the seeded member plan');
  await dbAdmin.transaction(async tx => {
    await tx.insert(user).values({
      id: arta.id,
      tenantId: arta.tenantId,
      branchId: arta.branchId,
      name: 'Arta synthetic',
      email: arta.email,
      role: 'member',
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const copied = await tx.execute(sql`
      insert into "account" (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
      select ${arta.id}, ${arta.id}, 'credential', ${arta.id}, password, now(), now()
      from "account" where "userId" = ${seedId} and "providerId" = 'credential' and password is not null
      returning id
    `);
    expect(copied).toHaveLength(1);
    await tx.insert(subscriptions).values({
      ...source,
      id: arta.id,
      userId: arta.id,
      tenantId: arta.tenantId,
      branchId: arta.branchId,
      status: 'active',
      provider: 'manual',
      currentPeriodStart: new Date('2025-01-01T00:00:00Z'),
      currentPeriodEnd: new Date('2096-01-01T00:00:00Z'),
    });
  });
  await fixtureLegalAcceptance('seed', [artaLegalMember(arta)]);
}

function storageMode(info: TestInfo) {
  const real = hasConfiguredSupabaseStorage();
  for (const url of [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_URL]) {
    if (url && !isLocalOfficeHttpUrl(url)) throw new Error('Arta needs loopback storage');
  }
  if (!real) {
    info.annotations.push({
      type: 'storage',
      description:
        'Deterministic storage exercises the download route. Photo bytes need real local storage.',
    });
  }
  return real;
}

export async function withArta(
  browser: Browser,
  info: TestInfo,
  walk: (arta: Arta) => Promise<void>
) {
  const origin = new URL(String(info.project.use.baseURL)).origin;
  requireOfficeDatabase(origin);
  const realStorage = storageMode(info);
  const locale = routes.getLocale(info) === 'mk' ? 'mk' : 'sq';
  const { seed, staff } = actors[locale];
  const member = await requireDoorActor(seed);
  const office = await requireDoorActor(staff);
  const staffRow = await dbAdmin.query.user.findFirst({
    columns: { name: true },
    where: eq(user.id, office.id),
  });
  if (!member.tenantId || !office.branchId || !staffRow?.name) {
    throw new Error('Arta needs the seeded member and assigned office');
  }
  const id = `arta-${locale}-${randomUUID()}`;
  const contexts = new Set<BrowserContext>();
  const arta: Arta = {
    info,
    locale,
    id,
    // The legal acceptance seed tool accepts only its synthetic domains.
    email: `${id}@example.test`,
    tenantId: member.tenantId,
    staffId: office.id,
    staffName: staffRow.name,
    branchId: office.branchId,
    summary: `Synthetic Arta collision and damaged lamp ${id}`,
    realStorage,
    readCases: () =>
      dbAdmin.query.claims.findMany({
        where: and(eq(claims.userId, id), eq(claims.tenantId, member.tenantId!)),
      }),
    readDrafts: () =>
      dbAdmin.query.freeStartDrafts.findMany({
        where: and(
          eq(freeStartDrafts.ownerUserId, id),
          eq(freeStartDrafts.tenantId, member.tenantId!)
        ),
      }),
    async open({ info: target = info, actor } = {}) {
      const baseURL = String(target.project.use.baseURL);
      if (!isLocalOfficeHttpUrl(baseURL)) throw new Error('Arta needs a loopback browser target');
      const context = await browser.newContext({
        baseURL,
        extraHTTPHeaders: target.project.use.extraHTTPHeaders,
        storageState: { cookies: [], origins: [] },
      });
      contexts.add(context);
      context.once('close', () => contexts.delete(context));
      await context.addCookies([
        { name: 'cookie_consent', value: 'necessary', url: new URL(baseURL).origin },
      ]);
      const page = await context.newPage();
      if (actor === 'member') await signInMember(page, target, arta);
      else if (actor) await signInAs(page, target, actor, '10.0.76.16');
      return page;
    },
  };
  let failure: unknown;
  try {
    await seedArta(arta, member.id);
    await walk(arta);
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    await teardown(
      [...Array.from(contexts, context => () => context.close()), () => cleanArtaRecords(arta)],
      failure
    );
  }
}

export function artaActors(arta: Arta) {
  return actors[arta.locale];
}

/** The MK post-submission steps start with a pre-existing case in the member's own list. */
export async function seedMkCase(arta: Arta): Promise<DoorClaim> {
  const [claim] = await dbAdmin
    .insert(claims)
    .values({
      id: `${arta.id}-case`,
      claimNumber: `AR-MK-${arta.id.slice(-12)}`,
      tenantId: arta.tenantId,
      accessTenantId: arta.tenantId,
      userId: arta.id,
      branchId: arta.branchId,
      title: arta.summary,
      companyName: 'Arta synthetic insurer',
      description: arta.summary,
      category: 'vehicle',
      ...claimLifecycleFieldsForStatus('submitted'),
    })
    .returning();
  return claim;
}
