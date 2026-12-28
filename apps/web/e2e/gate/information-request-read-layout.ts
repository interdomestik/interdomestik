import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect } from '../fixtures/auth.fixture';
import en from '../../src/messages/en/claims.json';
import mk from '../../src/messages/mk/claims.json';
import sq from '../../src/messages/sq/claims.json';
import sr from '../../src/messages/sr/claims.json';
import type { ReadResultAudience } from './information-request-read-result.fixture';
import { activateRootFontScale } from './staff-case-workspace-presentation';
import { runSequentially } from '../utils/run-sequentially';

type LayoutContext = Readonly<{
  page: Page;
  audience: ReadResultAudience;
  status: Locator;
  retry: Locator;
  recovery: Locator;
  workspace: Locator;
}>;
const CATALOG_LABELS = Object.entries({ en, sq, mk, sr }).map(
  ([locale, messages]) => [locale, messages.claims.informationRequests.retryRead] as const
);
const LAYOUT_SCOPE = 'layout-only catalog label substitution on the rendered retry button';
// Page-side: measures in the same task as an optional swap of the single label text node (React
// keeps the node identity) and restores the original data before returning.
function measureFit(node: Element, label: string | null) {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let next = walker.nextNode(); next; next = walker.nextNode()) {
    if (next instanceof Text && next.data.trim() !== '') texts.push(next);
  }
  const [text] = texts;
  if (texts.length !== 1 || !text) throw new Error('S7 layout measurement expected one label');
  const original = text.data;
  if (label !== null) text.data = label;
  try {
    const { left, right, width } = node.getBoundingClientRect();
    const rootPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    const { scrollWidth, clientWidth } = node;
    return { left, right, width, scrollWidth, clientWidth, rootPx, viewport: window.innerWidth };
  } finally {
    text.data = original;
  }
}

// Doubled root text at 320px: the error, the actual button and all four catalog labels must fit.
export async function expectRecoveryContained(
  ctx: LayoutContext,
  testInfo: TestInfo
): Promise<void> {
  const { page } = ctx;
  const original = page.viewportSize();
  if (!original) throw new Error('Gate project must define a viewport');
  try {
    await page.setViewportSize({ width: 320, height: original.height });
    const rootPx = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    const scaled = await activateRootFontScale(page, await page.evaluate(rootPx));
    await expect(ctx.recovery).toBeVisible();
    await ctx.recovery.scrollIntoViewIfNeeded();
    const panel = await ctx.recovery.boundingBox();
    const workspace = await ctx.workspace.boundingBox();
    if (!panel || !workspace) throw new Error('Expected a visible recovery panel inside the case');
    expect(panel.width).toBeGreaterThan(0);
    expect(panel.x).toBeGreaterThanOrEqual(Math.max(0, workspace.x));
    expect(panel.x + panel.width).toBeLessThanOrEqual(
      Math.min(320, workspace.x + workspace.width) + 1
    );
    expect(panel.y).toBeGreaterThanOrEqual(workspace.y);
    expect(panel.y + panel.height).toBeLessThanOrEqual(workspace.y + workspace.height + 1);
    const rows = [
      { name: 'error', target: ctx.status, label: null },
      { name: 'retry-actual', target: ctx.retry, label: null },
      ...CATALOG_LABELS.map(([locale, label]) => ({ name: locale, target: ctx.retry, label })),
    ];
    const table: ({ name: string } & ReturnType<typeof measureFit>)[] = [];
    await runSequentially(rows, async ({ name, target, label }) => {
      await target.scrollIntoViewIfNeeded();
      table.push({ name, ...(await target.evaluate(measureFit, label)) });
    });
    const body = JSON.stringify({ scope: LAYOUT_SCOPE, rootFontPx: scaled, rows: table });
    const artifact = `information-request-read-recovery-${ctx.audience}-fit`;
    await testInfo.attach(artifact, { body, contentType: 'application/json' });
    for (const fit of table) {
      expect(fit.rootPx, fit.name).toBe(scaled);
      expect(fit.width, fit.name).toBeGreaterThan(0);
      expect(fit.left, fit.name).toBeGreaterThanOrEqual(0);
      expect(fit.right, fit.name).toBeLessThanOrEqual(fit.viewport + 1);
      expect(fit.scrollWidth, fit.name).toBeLessThanOrEqual(fit.clientWidth + 1);
    }
  } finally {
    await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
    await page.setViewportSize(original);
  }
}
