import { db, eq, leadPaymentAttempts, memberLeads } from '@interdomestik/database';
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { routes, type Locale } from '../routes';
import { gotoApp } from './navigation';
import { insertOwnedMemberLead, removeOwnedMemberLead, type OwnedLead } from './owned-member-lead';

/** Shared steps of the office proof specs (office review 3, section 4). */
export function tenantOf(info: TestInfo): 'ks' | 'mk' {
  return info.project.name.startsWith('mk') || info.project.name.includes('-mk') ? 'mk' : 'ks';
}

export async function ownedPendingCash(info: TestInfo, prefix: string): Promise<OwnedLead> {
  const lead = await insertOwnedMemberLead(tenantOf(info), prefix, 'Office proof');
  try {
    const [row] = await db
      .select({ tenantId: memberLeads.tenantId })
      .from(memberLeads)
      .where(eq(memberLeads.id, lead.id));
    await db.insert(leadPaymentAttempts).values({
      id: `${lead.id}_attempt`,
      tenantId: row.tenantId,
      leadId: lead.id,
      method: 'cash',
      status: 'pending',
      amount: 15000,
    });
    await db
      .update(memberLeads)
      .set({ status: 'payment_pending' })
      .where(eq(memberLeads.id, lead.id));
  } catch (error) {
    await removeOwnedMemberLead(lead);
    throw error;
  }
  return lead;
}

export async function cashState(lead: OwnedLead) {
  const [attempt] = await db
    .select({ status: leadPaymentAttempts.status, note: leadPaymentAttempts.verificationNote })
    .from(leadPaymentAttempts)
    .where(eq(leadPaymentAttempts.leadId, lead.id));
  const [row] = await db
    .select({ status: memberLeads.status, memberId: memberLeads.convertedUserId })
    .from(memberLeads)
    .where(eq(memberLeads.id, lead.id));
  return { ...attempt, converted: row?.status === 'converted' && row.memberId !== null };
}

export async function openCashQueue(
  page: Page,
  info: TestInfo,
  lead: OwnedLead,
  locale?: Locale
): Promise<Locator> {
  const query = new URLSearchParams({ query: lead.email });
  await gotoApp(page, `${routes.adminLeads(locale ?? info)}?${query}`, info, {
    marker: 'verification-ops-page',
  });
  const row = page
    .getByTestId('cash-verification-row')
    .filter({ visible: true })
    .filter({ has: page.getByText(lead.email, { exact: true }) });
  await expect(row).toHaveCount(1);
  return row;
}

/** Server HTML is clickable before React listens; wait for the node to be hydrated. */
export async function hydrated(target: Locator): Promise<void> {
  await expect
    .poll(() =>
      target.evaluate(node => Object.keys(node).some(key => key.startsWith('__reactProps$')))
    )
    .toBe(true);
}

/** Counts server-action requests whose body holds `marker`. */
export function countActions(page: Page, marker: string): () => number {
  let sent = 0;
  page.on('request', request => {
    if (request.method() !== 'POST' || !request.headers()['next-action']) return;
    if ((request.postData() ?? '').includes(marker)) sent += 1;
  });
  return () => sent;
}

type FocusRecord = { focusBeforeStrayClick?: Element | null };

/**
 * The dialog can close between the look at the button and the click. That click lands on the page
 * and takes the focus with it, as it does for a person. Remember what had the focus until then.
 */
async function rememberFocusBeforeStrayClick(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.addEventListener(
      'pointerdown',
      event => {
        if (event.target instanceof Element && event.target.closest('[role="dialog"]')) return;
        (window as FocusRecord).focusBeforeStrayClick = document.activeElement;
      },
      { capture: true }
    );
  });
}

/** A real double click, then more real clicks for as long as the button is still on screen. */
export async function doubleClickThroughExit(page: Page, button: Locator): Promise<number> {
  await expect(button).toBeEnabled();
  // Let the opening animation end so both clicks land on the button.
  await button.click({ trial: true });
  const box = await button.boundingBox();
  if (!box) throw new Error('confirm button has no box');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await rememberFocusBeforeStrayClick(page);
  await page.mouse.dblclick(x, y);
  const clickWhileShown = async (extra: number): Promise<number> => {
    if (extra >= 200 || (await button.count()) === 0) return extra;
    await page.mouse.click(x, y);
    return clickWhileShown(extra + 1);
  };
  return clickWhileShown(0);
}

export async function expectNoErrorToast(page: Page): Promise<void> {
  await expect(page.locator('[data-sonner-toast][data-type="error"]')).toHaveCount(0);
}

/**
 * What the page gave the focus to. After a stray click of `doubleClickThroughExit` that is the
 * element focused before it, if it is still on the page: a focus lost with its row stays lost.
 */
export function focusedElement(page: Page): Promise<string> {
  return page.evaluate(() => {
    const before = (window as FocusRecord).focusBeforeStrayClick;
    const strayed = document.activeElement === document.body && before?.isConnected;
    const node = (strayed ? before : document.activeElement) as HTMLElement | null;
    if (!node) return 'NONE';
    const id = node.dataset.testid ? `[${node.dataset.testid}]` : '';
    const text = (node.getAttribute('aria-label') ?? node.innerText ?? '').trim().slice(0, 60);
    return `${node.tagName}${id} "${text.replace(/\s+/g, ' ')}"`;
  });
}

/** On its way out of a closing drawer the focus passes the drawer and the body. */
export const FOCUS_ON_THE_WAY = /^(BODY|NONE|DIV\[ops-drawer\])/;

/** Where the focus comes to rest. A focus that stays lost is returned as it is, for the test to refuse. */
export async function restingFocus(page: Page): Promise<string> {
  let focus = '';
  await expect
    .poll(async () => (focus = await focusedElement(page)))
    .not.toMatch(FOCUS_ON_THE_WAY)
    .catch(() => undefined);
  return focus;
}

export function note(message: string): void {
  console.log(`OFFICE ${message}`);
}
