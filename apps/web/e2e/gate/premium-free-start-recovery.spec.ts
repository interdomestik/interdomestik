import { db, E2E_PASSWORD, E2E_USERS, eq, user } from '@interdomestik/database';
import {
  deleteFreeStartDraft,
  listFreeStartDrafts,
  resumeFreeStartDraft,
} from '@interdomestik/database/free-start-drafts';
// prettier-ignore
import { expect, test, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { routes, type Locale } from '../routes';
import { gotoApp } from '../utils/navigation';
import { openDeviceDetails, openSaveArea } from './public-save-options.fixture';
const KEY = 'interdomestik_free_start_recovery_v1';
const LOCK = 'interdomestik:free-start:anonymous-draft:v1';
// prettier-ignore
type BarrierWindow = Window & { __idaStorageTrace?: Array<string | null>; __idaRestoreStorage?: () => void; __idaArm?: () => void; __idaHeld?: boolean; __idaRelease?: () => void; __idaReleaseTurn?: (expire: boolean) => void; __idaRestore?: () => void; __idaSeam?: () => { held: boolean; owned: boolean; turn: number } };
// prettier-ignore
function resolveIdaTarget(info: TestInfo): TestInfo {
  const explicit = process.env.IDA_RECOVERY_ORIGIN?.trim();
  const configured = explicit || process.env.IDA_HOST?.trim() || 'ida.127.0.0.1.nip.io:3000';
  const target = new URL(configured.includes('://') ? configured : `http://${configured}`);
  if (!explicit && target.hostname === 'ida.127.0.0.1.nip.io') target.hostname = 'ida.localhost';
  return { ...info, project: { ...info.project, use: { ...info.project.use, baseURL: `${target.origin}/${routes.getLocale(info)}`, extraHTTPHeaders: {}, ignoreHTTPSErrors: target.protocol === 'https:' || Boolean(info.project.use.ignoreHTTPSErrors) } } } as TestInfo;
}
// prettier-ignore
async function withPage(browser: Browser, info: TestInfo, callback: (page: Page) => Promise<void>) {
  const context = await browser.newContext({ baseURL: info.project.use.baseURL, extraHTTPHeaders: info.project.use.extraHTTPHeaders, ignoreHTTPSErrors: Boolean(info.project.use.ignoreHTTPSErrors), storageState: undefined });
  try { await callback(await context.newPage()); } finally { await context.close(); }
}
// prettier-ignore
async function openOrganizer(page: Page, info: TestInfo, recovery = true, enableRecovery = true, locale: Locale = 'en') {
  const response = await gotoApp(page, routes.home(locale), info, { marker: 'free-start-intake-shell' });
  expect([200, 304]).toContain(response?.status());
  const organizer = page.getByTestId('premium-free-start-organizer');
  await expect(organizer).toBeVisible();
  if (recovery) {
    const capability = await page.evaluate(() => ({ locks: typeof navigator.locks?.request === 'function', origin: location.origin, secure: isSecureContext }));
    expect(capability).toEqual({ locks: true, origin: new URL(String(info.project.use.baseURL)).origin, secure: true });
    await openSaveArea(organizer);
    await expect(organizer.getByTestId('browser-recovery-details-open').or(organizer.getByTestId('anonymous-draft-recovery-offer')).or(organizer.getByTestId('anonymous-draft-recovery-status')).or(organizer.getByTestId('browser-recovery-disabled')).first()).toBeVisible();
    if (await organizer.getByTestId('browser-recovery-details-open').isVisible()) {
      await openDeviceDetails(organizer);
    }
    if (enableRecovery) {
      const enable = organizer.getByTestId('browser-recovery-enable');
      await expect(
        enable
          .or(organizer.getByTestId('anonymous-draft-recovery-offer'))
          .or(organizer.getByTestId('anonymous-draft-recovery-status'))
          .first()
      ).toBeVisible();
      if (await enable.isVisible()) await enable.click();
    }
  }
  return organizer;
}
// prettier-ignore
async function enterVehicleDetails(organizer: Locator) {
  const summary = organizer.getByLabel('Brief summary'); if (await summary.isVisible()) return;
  await organizer.getByTestId('free-start-category-vehicle').click(); const next = organizer.getByRole('button', { name: 'Continue to guided intake' }); if (await next.isVisible()) await next.click(); await expect(summary).toBeVisible();
}
// prettier-ignore
async function holdLock(page: Page) {
  await page.evaluate(lock => { const view = window as BarrierWindow; view.__idaHeld = false; void navigator.locks.request(lock, { mode: 'exclusive' }, () => new Promise<void>(resolve => { view.__idaHeld = true; view.__idaRelease = resolve; })); }, LOCK);
  await expect.poll(() => page.evaluate(() => Boolean((window as BarrierWindow).__idaHeld))).toBe(true);
}
// prettier-ignore
async function releaseLock(page: Page, count = 2) { const observed = await page.evaluate(async ({ lock, pending }) => { const view = window as BarrierWindow; for (let attempt = 0; attempt < 100; attempt += 1) { const state = await navigator.locks.query(), current = (state.pending ?? []).filter(item => item.name === lock).length; if (current === pending) { view.__idaRelease?.(); view.__idaRelease = undefined; view.__idaHeld = false; return current; } await new Promise(resolve => setTimeout(resolve, 10)); } return -1; }, { lock: LOCK, pending: count }); expect(observed).toBe(count); }
// prettier-ignore
async function expectPending(page: Page, count: number) {
  await expect.poll(() => page.evaluate(lock => navigator.locks.query().then(value => (value.pending ?? []).filter(item => item.name === lock).length), LOCK)).toBe(count);
}
// prettier-ignore
type Pair = Readonly<{ first: Page; firstOrganizer: Locator; second: Page; secondOrganizer: Locator }>;
type AuthState = Readonly<{ token: string }>;
// prettier-ignore
async function installPostGrantSeam(page: Page, phase: 1 | 2) { await page.addInitScript(({ lock, phase, ttl }: { lock: string; phase: number; ttl: number }) => { const view = window as BarrierWindow, locks = navigator.locks, realRequest = locks.request.bind(locks), realSet = globalThis.setTimeout, realClear = globalThis.clearTimeout, realNow = Date.now.bind(Date), ownRequest = Object.getOwnPropertyDescriptor(locks, 'request'), sentinel = 2_147_483_646; let armed = false, held = false, owned = false, turn = 0, offset = 0, release = () => undefined; Object.defineProperty(locks, 'request', { configurable: true, value: (name: string, options: LockOptions, callback: LockGrantedCallback<unknown>) => realRequest(name, options, async token => { const target = name === lock; if (target) owned = true; try { return await callback(token); } finally { if (target) owned = false; } }) }); globalThis.setTimeout = ((callback: TimerHandler, delay?: number, ...args: unknown[]) => { if (armed && owned && delay === 0) { turn += 1; if (turn === phase) { armed = false; held = true; release = () => { held = false; realSet(callback, 0, ...args); }; return sentinel; } } return realSet(callback, delay, ...args); }) as typeof setTimeout; globalThis.clearTimeout = ((id?: number) => { if (id !== sentinel) realClear(id); }) as typeof clearTimeout; Date.now = () => realNow() + offset; view.__idaArm = () => { armed = true; held = false; offset = 0; turn = 0; }; view.__idaReleaseTurn = expire => { if (!held) throw new Error('coherence turn is not held'); if (expire) offset = ttl + 1; release(); }; view.__idaSeam = () => ({ held, owned, turn }); view.__idaRestore = () => { globalThis.setTimeout = realSet; globalThis.clearTimeout = realClear; Date.now = realNow; if (ownRequest) Object.defineProperty(locks, 'request', ownRequest); else delete (locks as unknown as { request?: LockManager['request'] }).request; delete view.__idaArm; delete view.__idaReleaseTurn; delete view.__idaRestore; delete view.__idaSeam; }; }, { lock: LOCK, phase, ttl: 30 * 24 * 60 * 60 * 1_000 }); }
// prettier-ignore
async function seededPair(context: BrowserContext, info: TestInfo, summary: string, barrier?: 1 | 2): Promise<Pair> {
  const seed = await context.newPage(); await seed.addInitScript(key => localStorage.removeItem(key), KEY);
  const seedOrganizer = await openOrganizer(seed, info); await enterVehicleDetails(seedOrganizer); await seedOrganizer.getByLabel('Brief summary').fill(summary); await expect.poll(() => seed.evaluate(key => localStorage.getItem(key), KEY)).toContain(summary);
  const first = await context.newPage(); if (barrier) await installPostGrantSeam(first, barrier); const firstOrganizer = await openOrganizer(first, info); const second = await context.newPage(), secondOrganizer = await openOrganizer(second, info); await seed.close();
  await expect(firstOrganizer.getByTestId('free-start-recovery-editor')).toHaveAttribute('inert', ''); await expect(firstOrganizer.getByTestId('free-start-recovery-secure-actions')).toHaveAttribute('inert', ''); await firstOrganizer.getByRole('button', { name: 'Continue with these notes' }).click(); await secondOrganizer.getByRole('button', { name: 'Continue with these notes' }).click(); await expect(firstOrganizer.getByTestId('anonymous-draft-recovery-offer')).toHaveCount(0); await expect(secondOrganizer.getByTestId('anonymous-draft-recovery-offer')).toHaveCount(0);
  await expect(firstOrganizer.getByTestId('anonymous-draft-recovery-status')).toContainText('Saved on this browser'); await expect(secondOrganizer.getByTestId('anonymous-draft-recovery-status')).toContainText('Saved on this browser'); await expectLockIdle(first);
  return { first, firstOrganizer, second, secondOrganizer };
}
// prettier-ignore
async function expectLockIdle(page: Page) { await expect.poll(() => page.evaluate(lock => navigator.locks.query().then(value => ({ held: (value.held ?? []).filter(item => item.name === lock).length, pending: (value.pending ?? []).filter(item => item.name === lock).length })), LOCK)).toEqual({ held: 0, pending: 0 }); }
// prettier-ignore
async function closePair(pair: Pair) { await expectLockIdle(pair.first); await pair.second.close(); await pair.first.close(); }
// prettier-ignore
async function installInvalid(page: Page, kind: 'empty' | 'expired' | 'future' | 'malformed', fixedNow?: number) {
  await page.evaluate(({ key, kind, now, ttl }) => { if (kind === 'empty' || kind === 'malformed') return localStorage.setItem(key, kind === 'empty' ? '' : '{'); const record = JSON.parse(localStorage.getItem(key) ?? '{}') as { expiresAt: string; updatedAt: string }; const updated = kind === 'expired' ? now - ttl - 1 : now + 60_001; record.updatedAt = new Date(updated).toISOString(); record.expiresAt = new Date(updated + ttl).toISOString(); localStorage.setItem(key, JSON.stringify(record)); }, { key: KEY, kind, now: fixedNow ?? Date.now(), ttl: 30 * 24 * 60 * 60 * 1_000 });
}
// prettier-ignore
async function authPost(page: Page, info: TestInfo, path: string, data: unknown) { const origin = new URL(String(info.project.use.baseURL)).origin, authOrigin = process.env.BETTER_AUTH_URL?.trim() || origin, response = await page.request.post(`${origin}/api/auth/${path}`, { data, failOnStatusCode: false, headers: { Origin: authOrigin, Referer: `${origin}${routes.login(info)}`, 'x-tenant-id': 'tenant_ks' }, maxRedirects: 0 }); let body: unknown; try { body = await response.json(); } catch { body = null; } return { body, ok: response.ok(), status: response.status(), statusText: response.statusText() }; }
// prettier-ignore
async function freshLogin(page: Page, info: TestInfo) { const result = await authPost(page, info, 'sign-in/email', { email: E2E_USERS.KS_MEMBER.email, password: E2E_PASSWORD, additionalData: { tenantId: 'tenant_ks' } }), token = (result.body as { token?: unknown } | null)?.token; if (!result.ok || typeof token !== 'string') throw new Error(`fresh login failed: ${result.status} ${result.statusText}`); return { token }; }
// prettier-ignore
async function freshLogout(page: Page, info: TestInfo, state: AuthState) { const result = await authPost(page, info, 'revoke-session', { token: state.token }); if (!result.ok || (result.body as { status?: unknown } | null)?.status !== true) throw new Error(`fresh logout failed: ${result.status} ${result.statusText}`); await page.context().clearCookies(); }
// prettier-ignore
async function deleteSavedDrafts(summaries: string[]) { const owner = await db.query.user.findFirst({ columns: { id: true }, where: eq(user.email, E2E_USERS.KS_MEMBER.email) }); if (!owner) throw new Error('secure draft cleanup owner missing'); const context = { accessTenantId: E2E_USERS.KS_MEMBER.tenantId, actorRole: 'member', ownerUserId: owner.id, tenantId: E2E_USERS.KS_MEMBER.tenantId }, listed = await listFreeStartDrafts(context, { limit: 50 }), targets = listed.items.filter(item => summaries.includes(item.summary)).map(({ id, version }) => ({ id, version })), failures: string[] = []; for (const target of targets) { const result = await deleteFreeStartDraft(context, { expectedVersion: target.version, id: target.id }); if (!result.ok) failures.push(`${target.id}:${result.code}`); } const survivors = await Promise.all(targets.map(target => resumeFreeStartDraft(context, target.id))); expect(failures, 'every exact secure draft cleanup must succeed').toEqual([]); expect(survivors, 'every exact cleaned entity must be absent').toEqual(targets.map(() => ({ ok: false, code: 'notFound' }))); }
// prettier-ignore
async function expectSurvivor(offer: Locator, writer: Locator, summary: string, resume = true) {
  await expect(writer.getByTestId('anonymous-draft-recovery-status')).toContainText('Saved on this browser'); await expect(offer.getByTestId('anonymous-draft-recovery-offer')).toBeVisible(); if (!resume) return; await offer.getByRole('button', { name: 'Continue with these notes' }).click(); await expect(offer.getByLabel('Brief summary')).toHaveValue(summary);
}
test.use({ trace: 'off' });
test.describe('pre-membership Free Start recovery', () => {
  test('discloses device persistence in every locale and keeps no-save as the default', async ({
    browser,
  }, info) => {
    const ida = resolveIdaTarget(info);
    const locales = [
      {
        locale: 'en' as const,
        heading: 'Choose whether this browser remembers your notes',
        skip: 'Continue without device save',
      },
      {
        locale: 'sq' as const,
        heading: 'Zgjidhni nëse ky shfletues duhet t’i mbajë mend shënimet',
        skip: 'Vazhdoni pa ruajtje në pajisje',
      },
      {
        locale: 'mk' as const,
        heading: 'Изберете дали овој прелистувач ќе ги запомни белешките',
        skip: 'Продолжете без зачувување на уредот',
      },
      {
        locale: 'sr' as const,
        heading: 'Izaberite da li ovaj pregledač pamti vaše beleške',
        skip: 'Nastavi bez čuvanja na uređaju',
      },
    ];
    await withPage(browser, ida, async page => {
      for (const entry of locales) {
        const organizer = await openOrganizer(page, ida, true, false, entry.locale);
        const disclosure = organizer.getByTestId('browser-recovery-disclosure');
        await expect(disclosure).toHaveAccessibleName(entry.heading);
        await expect(disclosure).toContainText('30');
        expect(await page.evaluate(key => localStorage.getItem(key), KEY)).toBeNull();

        await organizer.getByTestId('free-start-category-vehicle').click();
        await organizer
          .getByLabel(/Brief summary|Përmbledhje e shkurtër|Кратко резиме|Kratak sažetak/i)
          .fill(`No device save ${entry.locale}.`);
        await expect.poll(() => page.evaluate(key => localStorage.getItem(key), KEY)).toBeNull();
        await organizer.getByRole('button', { name: entry.skip }).click();
        await expect(organizer).toHaveAttribute('data-save-behavior', 'explicit-only');
        await expect(organizer.getByTestId('browser-recovery-disabled')).toBeVisible();
        expect(await page.evaluate(key => localStorage.getItem(key), KEY)).toBeNull();
      }

      await page.evaluate(key => localStorage.removeItem(key), KEY);
      const organizer = await openOrganizer(page, ida, true, false, 'en');
      await enterVehicleDetails(organizer);
      await organizer.getByLabel('Brief summary').fill('Enabled only after disclosure.');
      expect(await page.evaluate(key => localStorage.getItem(key), KEY)).toBeNull();
      await organizer.getByRole('button', { name: 'Use browser recovery' }).click();
      await expect
        .poll(() => page.evaluate(key => localStorage.getItem(key), KEY))
        .toContain('Enabled only after disclosure.');
      await expect(organizer).toHaveAttribute('data-save-behavior', 'device-recovery');

      await page.reload();
      const returned = await openOrganizer(page, ida, true, false, 'en');
      await returned.getByRole('button', { name: 'Discard from this device' }).click();
      await expect(returned.getByTestId('anonymous-draft-recovery-offer')).toHaveCount(0);
      await openSaveArea(returned);
      await expect(returned.getByTestId('browser-recovery-disabled')).toBeVisible();
      await expect(returned).toHaveAttribute('data-save-behavior', 'explicit-only');
      expect(await page.evaluate(key => localStorage.getItem(key), KEY)).toBeNull();

      await returned.getByTestId('browser-recovery-enable-later').click();
      await enterVehicleDetails(returned);
      await returned.getByLabel('Brief summary').fill('Enabled after discarding an offer.');
      await expect
        .poll(() => page.evaluate(key => localStorage.getItem(key), KEY))
        .toContain('Enabled after discarding an offer.');
      await expect(returned).toHaveAttribute('data-save-behavior', 'device-recovery');
    });
  });

  // prettier-ignore
  test('holds both real post-grant turns, times siblings out and rejects an expired holder', async ({ browser }, info) => { test.setTimeout(240_000); const ida = resolveIdaTarget(info); await withPage(browser, ida, async keeper => { for (const phase of [1, 2] as const) await test.step(`turn ${phase}`, async () => { const seed = `Barrier seed ${phase}.`, holder = `Barrier holder ${phase}.`, sibling = `Barrier sibling ${phase}.`, expire = phase === 2, pair = await seededPair(keeper.context(), ida, seed, phase), before = await pair.first.evaluate(key => localStorage.getItem(key), KEY); await pair.first.evaluate(() => (window as BarrierWindow).__idaArm?.()); await pair.firstOrganizer.getByLabel('Brief summary').fill(holder); await expect.poll(() => pair.first.evaluate(() => (window as BarrierWindow).__idaSeam?.())).toEqual({ held: true, owned: true, turn: phase }); await expect.poll(() => pair.first.evaluate(lock => navigator.locks.query().then(value => (value.held ?? []).filter(item => item.name === lock).length), LOCK)).toBe(1); await pair.secondOrganizer.getByLabel('Brief summary').fill(sibling); await expectPending(pair.first, 1); await expect(pair.secondOrganizer.getByTestId('anonymous-draft-recovery-status')).toContainText('Your current edit is not saved. The last eligible browser copy remains', { timeout: 7_000 }); expect(await pair.first.evaluate(key => localStorage.getItem(key), KEY)).toBe(before); await pair.first.evaluate(expire => (window as BarrierWindow).__idaReleaseTurn?.(expire), expire); if (expire) { await expect.poll(() => pair.first.evaluate(key => localStorage.getItem(key), KEY)).toBe(before); await expect(pair.firstOrganizer.getByTestId('anonymous-draft-recovery-status')).not.toContainText('Saved on this browser'); } else await expect.poll(() => pair.first.evaluate(key => localStorage.getItem(key), KEY)).toContain(holder); await expectLockIdle(pair.first); expect(await pair.first.evaluate(() => (window as BarrierWindow).__idaSeam?.())).toEqual({ held: false, owned: false, turn: phase }); await pair.first.evaluate(() => (window as BarrierWindow).__idaRestore?.()); await closePair(pair); }); }); });
  // prettier-ignore
  test('restores every eligible fact after a cold same-browser return', async ({ browser }, info) => {
    const ida = resolveIdaTarget(info);
    await withPage(browser, ida, async first => {
      const organizer = await openOrganizer(first, ida); await enterVehicleDetails(organizer);
      await organizer.getByLabel('What happened?').selectOption('collision'); await organizer.getByLabel('When did it happen?').fill('2026-07-15');
      await organizer.getByLabel('Who are you dealing with?').fill('Northwind Insurance'); await organizer.getByLabel('What do you want to recover?').selectOption('repair'); await organizer.getByLabel('Brief summary').fill('Rear bumper damage after a low-speed collision.');
      await organizer.getByRole('button', { name: 'Review your summary' }).click(); await expect(organizer.getByTestId('anonymous-draft-recovery-status')).toContainText('Saved on this browser'); await expect.poll(() => first.evaluate(key => { try { return (JSON.parse(localStorage.getItem(key) ?? '{}') as { draft?: { resumeStep?: string } }).draft?.resumeStep ?? null; } catch { return null; } }, KEY)).toBe('preview');
      const context = first.context(); await first.close(); const returned = await context.newPage(), next = await openOrganizer(returned, ida);
      await next.getByRole('button', { name: 'Continue with these notes' }).click();
      await expect(next.getByRole('heading', { name: 'Review your Free Start pack shell.' })).toBeVisible();
      await Promise.all(['Vehicle damage', 'Collision damage', '2026-07-15', 'Northwind Insurance', 'Repair or replacement costs', 'Rear bumper damage after a low-speed collision.'].map(value => expect(next).toContainText(value)));
    });
    await withPage(browser, ida, async fresh => { const organizer = await openOrganizer(fresh, ida); await expect(organizer.getByTestId('anonymous-draft-recovery-offer')).toHaveCount(0); expect(await fresh.evaluate(key => localStorage.getItem(key), KEY)).toBeNull(); });
  });
  // prettier-ignore
  test('keeps recovery controls usable at literal 320-430 CSS pixels, 200% presentation and forced accessibility media', async ({ browser }, info) => { const ida = resolveIdaTarget(info); await withPage(browser, ida, async page => { const widths = [320, 360, 390, 430], baseline = new Map<number, { client: number; scroll: number }>(), settle = async (width: number) => { await page.setViewportSize({ width, height: 720 }); await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' }); await page.locator('#ida-a11y-presentation').evaluateAll(nodes => nodes.forEach(node => node.remove())); const tag = await page.addStyleTag({ content: '*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}html{zoom:2}' }); await tag.evaluate(node => { (node as HTMLElement).id = 'ida-a11y-presentation'; }); await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('zoom')), { timeout: 5000 }).toBe('2'); return page.evaluate(async expected => { await document.fonts.ready; await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))); const root = document.documentElement, media = matchMedia(`(max-width: ${expected}px)`).matches && !matchMedia(`(min-width: ${expected + 1}px)`).matches && matchMedia('(forced-colors: active)').matches && matchMedia('(prefers-reduced-motion: reduce)').matches, paragraph = document.querySelector('[data-testid="anonymous-draft-recovery-offer"] p') ?? document.querySelector('p'), style = paragraph ? getComputedStyle(paragraph) : null; if (innerWidth !== expected || !media || getComputedStyle(root).getPropertyValue('zoom') !== '2' || !style || parseFloat(style.lineHeight) <= parseFloat(style.fontSize) || ['normal', '0px'].includes(style.letterSpacing) || ['normal', '0px'].includes(style.wordSpacing) || style.marginBottom === '0px') throw new Error('computed accessibility presentation mismatch ' + JSON.stringify({ phase: document.querySelector('[data-testid="anonymous-draft-recovery-offer"]') ? 'offer' : 'baseline', url: location.href, readyState: document.readyState, expectedWidth: expected, innerWidth, media: { maxWidth: matchMedia(`(max-width: ${expected}px)`).matches, minWidth: matchMedia(`(min-width: ${expected + 1}px)`).matches, forcedColors: matchMedia('(forced-colors: active)').matches, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches }, zoom: getComputedStyle(root).getPropertyValue('zoom'), styleTag: (() => { const tag = document.querySelector<HTMLStyleElement>('#ida-a11y-presentation'); return { connected: Boolean(tag?.isConnected), rules: tag?.sheet ? Array.from(tag.sheet.cssRules, rule => rule.cssText) : null }; })(), paragraph: paragraph ? { tag: paragraph.tagName, text: paragraph.textContent?.slice(0, 100), className: paragraph.className, connected: paragraph.isConnected } : null, computed: style ? { lineHeight: style.lineHeight, fontSize: style.fontSize, letterSpacing: style.letterSpacing, wordSpacing: style.wordSpacing, marginBottom: style.marginBottom } : null })); return { client: root.clientWidth, scroll: root.scrollWidth }; }, width); }; await page.context().addCookies([{ domain: new URL(String(ida.project.use.baseURL)).hostname, name: 'cookie_consent', path: '/', sameSite: 'Lax', value: 'necessary' }]); const organizer = await openOrganizer(page, ida), editor = organizer.getByTestId('free-start-recovery-editor'); await page.evaluate(key => localStorage.removeItem(key), KEY); await page.reload(); await expect.poll(() => page.evaluate(key => localStorage.getItem(key), KEY)).toBeNull(); await expect(organizer.getByTestId('anonymous-draft-recovery-offer')).toHaveCount(0); await openSaveArea(organizer); await openDeviceDetails(organizer); await expect.poll(async () => { const enable = organizer.getByRole('button', { name: 'Use browser recovery' }); if (await enable.isVisible()) await enable.click(); return organizer.getAttribute('data-save-behavior'); }).toBe('device-recovery'); await expect(editor).not.toHaveAttribute('inert', ''); for (const width of widths) baseline.set(width, await settle(width)); await page.locator('#ida-a11y-presentation').evaluateAll(nodes => nodes.forEach(node => node.remove())); await page.emulateMedia({ forcedColors: 'none', reducedMotion: 'no-preference' }); await organizer.getByTestId('free-start-category-injury').click(); await organizer.getByLabel('Brief summary').fill('Fractured my arm at work.'); await organizer.getByRole('button', { name: 'Back to claim type' }).click(); await organizer.getByTestId('free-start-category-vehicle').click(); await expect(organizer.getByLabel('Brief summary')).toHaveValue(''); await organizer.getByLabel('Brief summary').fill('Accessible recovery facts.'); await expect.poll(() => page.evaluate(key => localStorage.getItem(key), KEY)).toContain('Accessible recovery facts.'); await page.reload(); const offer = organizer.getByTestId('anonymous-draft-recovery-offer'), resume = offer.getByRole('button', { name: 'Continue with these notes' }), discard = offer.getByRole('button', { name: 'Discard from this device' }); await expect(organizer).toHaveAttribute('data-save-behavior', 'explicit-only'); await expect(offer).toBeVisible(); await expect(editor).toHaveAttribute('inert', ''); await expect(offer).toHaveAccessibleName('Continue notes from this browser?'); expect(await page.evaluate(() => { const active = document.activeElement; return { defaultTarget: active === document.body || active === document.documentElement, insideOffer: active instanceof Element && Boolean(active.closest('[data-testid="anonymous-draft-recovery-offer"]')) }; })).toEqual({ defaultTarget: true, insideOffer: false }); for (const width of widths) { const current = await settle(width), prior = baseline.get(width); expect(current.client).toBe(prior?.client); expect(current.scroll).toBeLessThanOrEqual(prior?.scroll ?? -1); const geometry = await offer.evaluate(element => { const actions = [...element.querySelectorAll('button')], nodes = [element, ...actions]; return { contained: nodes.every(node => { const box = node.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth; }), internal: nodes.every(node => node.scrollWidth <= node.clientWidth + 1), scrolls: nodes.map(node => ({ client: node.clientWidth, scroll: node.scrollWidth, tag: node.tagName, text: node.textContent?.trim().slice(0, 40) })), targets: actions.map(node => ({ height: node.clientHeight, width: node.clientWidth })) }; }); expect(geometry.contained).toBe(true); expect(geometry.internal, JSON.stringify({ width, geometry })).toBe(true); expect(geometry.targets.every(target => target.width >= 44 && target.height >= 44)).toBe(true); } await resume.focus(); await expect(resume).toBeFocused(); expect(await resume.evaluate(element => { const style = getComputedStyle(element); return style.outlineStyle !== 'none' && style.outlineWidth !== '0px'; })).toBe(true); await page.keyboard.press('Tab'); await expect(discard).toBeFocused(); expect(await discard.evaluate(element => { const style = getComputedStyle(element); return style.outlineStyle !== 'none' && style.outlineWidth !== '0px'; })).toBe(true); await page.keyboard.press('Shift+Tab'); await expect(resume).toBeFocused(); await page.keyboard.press('Enter'); await expect(offer).toHaveCount(0); await expect(organizer).toHaveAttribute('data-save-behavior', 'device-recovery'); }); });
  // prettier-ignore
  test('serializes writes and discard in both page orders and starts a fresh epoch', async ({ browser }, info) => {
    test.setTimeout(300_000); const ida = resolveIdaTarget(info);
    await withPage(browser, ida, async keeper => {
      for (const reverse of [false, true]) { const pair = await seededPair(keeper.context(), ida, `Shared seed ${reverse}.`), now = Date.now(), newest = `Newest ${reverse}.`; await Promise.all([pair.first.evaluate(value => { Date.now = () => value; }, now), pair.second.evaluate(value => { Date.now = () => value; }, now + 10)]); await holdLock(pair.first); const older = () => pair.firstOrganizer.getByLabel('Brief summary').fill(`Older ${reverse}.`), newer = () => pair.secondOrganizer.getByLabel('Brief summary').fill(newest); if (reverse) { await newer(); await expectPending(pair.first, 1); await older(); } else { await older(); await expectPending(pair.first, 1); await newer(); } await releaseLock(pair.first); await expect.poll(() => pair.first.evaluate(key => localStorage.getItem(key), KEY)).toContain(newest); await expectSurvivor(pair.firstOrganizer, pair.secondOrganizer, newest); await closePair(pair); }
      for (const reverse of [false, true]) await test.step(`discard/edit reverse=${reverse}`, async () => { const pair = await seededPair(keeper.context(), ida, `Discard seed ${reverse}.`), survivor = `Edit survives discard ${reverse}.`; await holdLock(pair.first); const discard = () => pair.secondOrganizer.getByRole('button', { name: 'Discard from this device' }).evaluate(button => (button as HTMLButtonElement).click()), edit = () => pair.firstOrganizer.getByLabel('Brief summary').fill(survivor); if (reverse) { await edit(); await expectPending(pair.first, 1); await discard(); } else { await discard(); await expectPending(pair.first, 1); await edit(); } await releaseLock(pair.first); await expect.poll(() => pair.first.evaluate(key => localStorage.getItem(key), KEY)).toContain(survivor); await expectSurvivor(pair.secondOrganizer, pair.firstOrganizer, survivor); await closePair(pair); });
      const pair = await seededPair(keeper.context(), ida, 'Fresh epoch seed.'); await pair.secondOrganizer.getByRole('button', { name: 'Discard from this device' }).click(); await expect(pair.firstOrganizer).toHaveAttribute('data-save-behavior', 'explicit-only'); await pair.firstOrganizer.getByRole('button', { name: 'Start another draft' }).click(); await expect(pair.firstOrganizer.getByLabel('Brief summary')).toHaveCount(0); await enterVehicleDetails(pair.firstOrganizer); await pair.firstOrganizer.getByLabel('Brief summary').fill('Fresh epoch facts.'); await expect.poll(() => pair.first.evaluate(key => localStorage.getItem(key), KEY)).toContain('Fresh epoch facts.'); await pair.first.evaluate(key => localStorage.setItem(key, '{'), KEY); await pair.first.reload(); await openOrganizer(pair.first, ida); await expect.poll(() => pair.first.evaluate(key => localStorage.getItem(key), KEY)).toBeNull(); await closePair(pair);
    });
  });

  // prettier-ignore
  test('conditionally cleans every invalid record without deleting a concurrent valid write', async ({ browser }, info) => {
    test.setTimeout(600_000); const ida = resolveIdaTarget(info);
    await withPage(browser, ida, async keeper => {
      for (const kind of ['malformed', 'empty', 'expired', 'future'] as const) for (const reverse of [false, true]) await test.step(`${kind} reverse=${reverse}`, async () => { const pair = await seededPair(keeper.context(), ida, `${kind} seed ${reverse}.`), fixedNow = kind === 'future' ? Date.now() : undefined, survivor = `${kind} valid edit ${reverse}.`; if (fixedNow) await Promise.all([pair.first.evaluate(now => { Date.now = () => now; }, fixedNow), pair.second.evaluate(now => { Date.now = () => now; }, fixedNow)]); await holdLock(pair.first); const cleanup = () => installInvalid(pair.second, kind, fixedNow), edit = () => pair.secondOrganizer.getByLabel('Brief summary').fill(survivor); if (reverse) { await edit(); await expectPending(pair.first, 1); await cleanup(); } else { await cleanup(); await expectPending(pair.first, 1); await edit(); } if (fixedNow) await expect.poll(() => pair.first.evaluate(key => Date.parse(JSON.parse(localStorage.getItem(key) ?? '{}').updatedAt), KEY)).toBe(fixedNow + 60_001); await releaseLock(pair.first); await expect.poll(() => pair.first.evaluate(key => localStorage.getItem(key), KEY)).toContain(survivor); await expectSurvivor(pair.firstOrganizer, pair.secondOrganizer, survivor); await closePair(pair); });
    });
  });

  // prettier-ignore
  test('keeps later edits across secure promotion and deliberate reset in both orders', async ({ browser }, info) => {
    test.setTimeout(300_000); const ida = resolveIdaTarget(info);
    await withPage(browser, ida, async keeper => {
      for (const reverse of [false, true]) await test.step(`secure/reset reverse=${reverse}`, async () => { await keeper.context().clearCookies(); const runId = `${info.project.name}-${info.workerIndex}-${Date.now()}`, seed = `Secure seed ${reverse}-${runId}.`, pair = await seededPair(keeper.context(), ida, seed), promotion = `Promotion edit ${reverse}-${runId}.`, resetEdit = `Reset edit ${reverse}.`, resetSeed = `Reset seed ${reverse}.`, saved = [seed, promotion]; let auth: AuthState | null = null; try { auth = await freshLogin(pair.first, ida); await openSaveArea(pair.firstOrganizer); await holdLock(pair.first); const save = () => pair.firstOrganizer.getByTestId('free-start-save-open').evaluate(button => (button as HTMLButtonElement).click()), edit = () => pair.secondOrganizer.getByLabel('Brief summary').fill(promotion); if (reverse) { await edit(); await expectPending(pair.first, 1); await save(); } else { await save(); await expectPending(pair.first, 1); await edit(); } await releaseLock(pair.first); await expect.poll(() => pair.first.evaluate(key => localStorage.getItem(key), KEY)).toContain(promotion); await expect(pair.firstOrganizer.getByTestId('free-start-save-status')).toHaveAttribute('data-state', 'saved'); await expectSurvivor(pair.firstOrganizer, pair.secondOrganizer, promotion); await save(); await expect(pair.firstOrganizer.getByTestId('free-start-save-status')).toHaveAttribute('data-state', 'saved'); const fresh = pair.secondOrganizer.getByRole('button', { name: 'Start another draft' }); await expect(fresh).toBeVisible(); await fresh.click(); await expect(pair.secondOrganizer.getByLabel('Brief summary')).toHaveCount(0); await enterVehicleDetails(pair.secondOrganizer); await pair.secondOrganizer.getByLabel('Brief summary').fill(resetSeed); await expect.poll(() => pair.first.evaluate(key => localStorage.getItem(key), KEY)).toContain(resetSeed); await expect(pair.secondOrganizer.getByTestId('anonymous-draft-recovery-status')).toContainText('Saved on this browser'); await expect(pair.firstOrganizer.getByTestId('anonymous-draft-recovery-offer')).toBeVisible(); await holdLock(pair.first); const reset = () => pair.firstOrganizer.getByTestId('free-start-start-another').evaluate(button => (button as HTMLButtonElement).click()), later = () => pair.secondOrganizer.getByLabel('Brief summary').fill(resetEdit); if (reverse) { await later(); await expectPending(pair.first, 1); await reset(); } else { await reset(); await expectPending(pair.first, 1); await later(); } await releaseLock(pair.first); await expect.poll(() => pair.first.evaluate(key => localStorage.getItem(key), KEY)).toContain(resetEdit); await expectPending(pair.first, 0); await expectSurvivor(pair.firstOrganizer, pair.secondOrganizer, resetEdit); } finally { try { await deleteSavedDrafts(saved); } finally { try { if (auth) await freshLogout(pair.first, ida, auth); } finally { await closePair(pair); } } } });
    });
  });

  // prettier-ignore
  test('keeps later retained facts on the same active source through account autosave', async ({ browser }, info) => {
    test.setTimeout(180_000);
    const ida = resolveIdaTarget(info);
    await withPage(browser, ida, async keeper => {
      await keeper.context().clearCookies();
      const runId = `${info.project.name}-${info.workerIndex}-${Date.now()}`, seed = `Active seed ${runId}.`, promotion = `Active promotion ${runId}.`, later = `Active later ${runId}.`, saved = [seed, promotion, later];
      const pair = await seededPair(keeper.context(), ida, seed);
      const owner = await db.query.user.findFirst({ columns: { id: true }, where: eq(user.email, E2E_USERS.KS_MEMBER.email) });
      if (!owner) throw new Error('secure draft owner missing');
      const context = { accessTenantId: E2E_USERS.KS_MEMBER.tenantId, actorRole: 'member', ownerUserId: owner.id, tenantId: E2E_USERS.KS_MEMBER.tenantId };
      const ownSources = async () => (await listFreeStartDrafts(context, { limit: 50 })).items.filter(item => saved.includes(item.summary));
      let auth: AuthState | null = null;
      try {
        await pair.first.evaluate(key => {
          const view = window as BarrierWindow, set = Object.getOwnPropertyDescriptor(Storage.prototype, 'setItem'), remove = Object.getOwnPropertyDescriptor(Storage.prototype, 'removeItem');
          if (!set || !remove) throw new Error('native storage descriptors missing');
          const nativeSet = Storage.prototype.setItem, nativeRemove = Storage.prototype.removeItem, nativeGet = Storage.prototype.getItem; view.__idaStorageTrace = [];
          Object.defineProperty(Storage.prototype, 'setItem', { ...set, value: function(this: Storage, name: string, value: string) { const result = nativeSet.call(this, name, value); if (this === localStorage && name === key) view.__idaStorageTrace!.push(nativeGet.call(this, key)); return result; } });
          Object.defineProperty(Storage.prototype, 'removeItem', { ...remove, value: function(this: Storage, name: string) { const result = nativeRemove.call(this, name); if (this === localStorage && name === key) view.__idaStorageTrace!.push(nativeGet.call(this, key)); return result; } });
          view.__idaRestoreStorage = () => { Object.defineProperty(Storage.prototype, 'setItem', set); Object.defineProperty(Storage.prototype, 'removeItem', remove); delete view.__idaRestoreStorage; };
        }, KEY);
        auth = await freshLogin(pair.first, ida);
        await openSaveArea(pair.firstOrganizer);
        await holdLock(pair.first);
        await pair.firstOrganizer.getByTestId('free-start-save-open').evaluate(button => (button as HTMLButtonElement).click());
        await expectPending(pair.first, 1);
        const initial = await ownSources();
        expect(initial).toHaveLength(1);
        expect(initial[0]!.summary).toBe(seed);
        await pair.firstOrganizer.getByLabel('Brief summary').fill(promotion);
        await releaseLock(pair.first, 1);
        await expect.poll(() => pair.first.evaluate(summary => (window as BarrierWindow).__idaStorageTrace?.some(record => record?.includes(summary)) ?? false, promotion)).toBe(true);
        await expect(pair.firstOrganizer.getByTestId('free-start-save-status')).toHaveAttribute('data-state', 'saved');
        await expect.poll(async () => (await ownSources()).map(item => item.summary)).toEqual([promotion]);
        const promoted = (await ownSources())[0]!;
        expect(promoted.id).toBe(initial[0]!.id);
        expect(promoted.version).toBeGreaterThan(initial[0]!.version);
        await pair.firstOrganizer.getByLabel('Brief summary').fill(later);
        await expect.poll(async () => (await ownSources()).map(item => item.summary)).toEqual([later]);
        await expect(pair.firstOrganizer.getByTestId('free-start-save-status')).toHaveAttribute('data-state', 'saved');
        const latest = (await ownSources())[0]!;
        expect(latest.id).toBe(promoted.id);
        expect(latest.version).toBeGreaterThan(promoted.version);
        expect(await resumeFreeStartDraft(context, latest.id)).toEqual({ ok: true, draft: latest });
        await expect.poll(() => pair.first.evaluate(key => localStorage.getItem(key), KEY)).toBeNull();
        await pair.first.evaluate(() => (window as BarrierWindow).__idaRestoreStorage?.());
        await pair.first.reload();
        const returned = pair.first.getByTestId('premium-free-start-organizer');
        await expect(returned).toHaveAttribute('data-save-behavior', 'account-autosave');
        await expect(returned.getByTestId('account-draft-status')).toHaveAttribute('data-state', /^(idle|saved)$/);
        await openSaveArea(returned);
        await returned.getByTestId('free-start-manage-open').click();
        await returned.getByTestId(`free-start-resume-${latest.id}`).click();
        await expect(returned.getByLabel('Brief summary')).toHaveValue(later);
        expect(await ownSources()).toEqual([latest]);
      } finally {
        try { await pair.first.evaluate(() => (window as BarrierWindow).__idaRestoreStorage?.()); } finally { try { await deleteSavedDrafts(saved); } finally { try { if (auth) await freshLogout(pair.first, ida, auth); } finally { await closePair(pair); } } }
      }
    });
  });
  // prettier-ignore
  test('keeps discard, generic hosts, no-JavaScript and storage denial truthful', async ({ browser }, info) => {
    test.setTimeout(120_000); const ida = resolveIdaTarget(info);
    await withPage(browser, ida, async page => { const organizer = await openOrganizer(page, ida); await enterVehicleDetails(organizer); await expect(organizer.getByTestId('anonymous-draft-recovery-status')).toContainText('Saved on this browser'); await expect.poll(() => page.evaluate(key => { try { const draft = JSON.parse(localStorage.getItem(key) ?? '{}').draft; return draft ? { category: draft.category, resumeStep: draft.resumeStep } : null; } catch { return null; } }, KEY)).toEqual({ category: 'vehicle', resumeStep: 'details' }); await page.reload(); const returned = page.getByTestId('premium-free-start-organizer'); await returned.getByRole('button', { name: 'Discard from this device' }).click(); await expect(returned.getByTestId('anonymous-draft-recovery-offer')).toHaveCount(0); expect(await page.evaluate(key => localStorage.getItem(key), KEY)).toBeNull(); });
    await withPage(browser, info, async page => { const organizer = await openOrganizer(page, info, false); await organizer.getByTestId('free-start-category-injury').click(); await organizer.getByLabel('Brief summary').fill('Keep these generic-host facts.'); await organizer.getByRole('button', { name: 'Back to claim type' }).click(); await organizer.getByTestId('free-start-category-vehicle').click(); await expect(organizer.getByLabel('Brief summary')).toHaveValue('Keep these generic-host facts.'); await expect(organizer).toHaveAttribute('data-save-behavior', 'explicit-only'); expect(await page.evaluate(key => localStorage.getItem(key), KEY)).toBeNull(); });
    const noJs = await browser.newContext({ baseURL: ida.project.use.baseURL, extraHTTPHeaders: ida.project.use.extraHTTPHeaders, ignoreHTTPSErrors: Boolean(ida.project.use.ignoreHTTPSErrors), javaScriptEnabled: false, storageState: undefined });
    try { const page = await noJs.newPage(); await gotoApp(page, routes.home('en'), ida, { marker: 'free-start-intake-shell' }); await expect(page.getByTestId('premium-free-start-organizer')).not.toContainText('can recover here for 30 days'); } finally { await noJs.close(); }
    await withPage(browser, ida, async page => { await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get: () => { throw new DOMException('blocked', 'SecurityError'); } })); const organizer = await openOrganizer(page, ida); await organizer.getByTestId('free-start-category-injury').click(); await organizer.getByLabel('Brief summary').fill('Fractured my arm at work.'); await organizer.getByRole('button', { name: 'Back to claim type' }).click(); await organizer.getByTestId('free-start-category-vehicle').click(); await expect(organizer.getByLabel('Brief summary')).toHaveValue(''); await expect(organizer).toHaveAttribute('data-save-behavior', 'explicit-only'); await expect(organizer.getByTestId('free-start-recovery-secure-actions')).not.toHaveAttribute('inert', ''); await expect(organizer).toContainText('Browser recovery is unavailable'); });
  });
});
