import { agentCommissions, and, dbAdmin, eq, memberLeads } from '@interdomestik/database';
import type { SQL } from 'drizzle-orm';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

import mkAgent from '../../src/messages/mk/agent.json';
import sqAgent from '../../src/messages/sq/agent.json';
import { expect } from '../fixtures/auth.fixture';
import { gotoApp } from '../utils/navigation';
import type { AgentMessageFixture } from './agent-message-visibility.fixture';

export const SIZES = [
  { width: 320, height: 700 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
];
export const RAW_KEY = /(?:^|\s)[a-z][\w-]*(?:\.[a-z][\w-]*)+(?=\s|$)/im;
export const MISSING = /MISSING_MESSAGE/i;

export async function capture(
  page: Page,
  root: Locator,
  state: string,
  locale: 'sq' | 'mk',
  directory: string,
  prepare?: () => Promise<void>
) {
  const activeRoot = root.filter({ visible: true });
  for (const scale of [100, 200]) {
    for (const viewport of SIZES) {
      await page.setViewportSize(viewport);
      await page.evaluate(percent => {
        document.documentElement.style.fontSize = `${percent}%`;
        scrollTo(0, 0);
      }, scale);
      const tag = `${state}${scale === 200 ? '-text200' : ''}-${locale}-${viewport.width}`;
      await expect(activeRoot, `${tag} has one visible capture root`).toHaveCount(1);
      await prepare?.();
      await activeRoot.evaluate(element => element.scrollTo(0, 0));
      await expect
        .poll(
          () =>
            page.evaluate(async () => {
              await document.fonts.ready;
              const header = document.querySelector('[data-role-shell-header]');
              if (!header) return false;
              const readLayout = () => {
                const { x, y, width, height } = header.getBoundingClientRect();
                return [document.documentElement.scrollWidth, x, y, width, height];
              };
              const initial = readLayout();
              for (let frame = 0; frame < 3; frame++) {
                await new Promise(requestAnimationFrame);
                if (
                  document.fonts.status !== 'loaded' ||
                  !header.isConnected ||
                  readLayout().some((value, index) => value !== initial[index])
                ) {
                  return false;
                }
              }
              return true;
            }),
          { message: `${tag} document width and header box settle`, timeout: 5_000 }
        )
        .toBe(true);
      const bodyText = await page.locator('body').innerText();
      expect(bodyText, tag).not.toMatch(MISSING);
      expect(bodyText, tag).not.toMatch(RAW_KEY);

      const measures = await activeRoot.evaluate(element => {
        const isRendered = (node: Element) => node.checkVisibility({ visibilityProperty: true });
        const visible = (node: Element) =>
          isRendered(node) &&
          !node.closest('.sr-only, script, style, [aria-hidden="true"]') &&
          (node.closest('details:not([open])') === null || node.closest('summary') !== null);
        const controls = [
          ...element.querySelectorAll(
            'a[href], button, input:not([type=hidden], [type=radio]), label:has(input[type=radio]), select, summary'
          ),
        ];
        const smallTargets = controls.filter(visible).flatMap(control => {
          const { width, height } = control.getBoundingClientRect();
          return width >= 44 && height >= 44
            ? []
            : [`${control.getAttribute('data-testid') ?? control.tagName} ${width}x${height}`];
        });
        const words =
          (element instanceof HTMLElement ? element.innerText : '').match(
            /[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu
          )?.length ?? 0;
        const documentOverflow = document.documentElement.scrollWidth - innerWidth;
        const overflowCandidates =
          documentOverflow > 0
            ? [...document.body.querySelectorAll<HTMLElement>('*')].flatMap(node => {
                if (!isRendered(node)) return [];
                const bounds = node.getBoundingClientRect();
                const overflow = getComputedStyle(node).overflowX;
                const right = Math.max(
                  bounds.right,
                  overflow === 'visible' ? bounds.left + node.scrollWidth : 0
                );
                if (right <= innerWidth + 0.5) return [];
                const region = node.closest(
                  '[data-role-shell-header], [data-role-shell-bottom-navigation], [role="dialog"], main'
                );
                return [
                  {
                    region:
                      region
                        ?.getAttributeNames()
                        .find(name => name.startsWith('data-role-shell-')) ??
                      region?.getAttribute('role') ??
                      region?.localName ??
                      'body',
                    node:
                      node.getAttribute('data-testid') ??
                      node.getAttribute('data-slot') ??
                      node.tagName,
                    right: Math.round(right * 10) / 10,
                    overflow,
                  },
                ];
              })
            : [];
        return {
          words,
          documentOverflow,
          contentOverflow: element.scrollWidth - element.clientWidth,
          overflowCandidates,
          h1: [...document.querySelectorAll('h1')].filter(isRendered).length,
          smallTargets,
        };
      });

      await page.screenshot({
        path: join(directory, `${tag}.png`),
        fullPage: true,
        animations: 'disabled',
      });

      const covered = await activeRoot.evaluate(async element => {
        element.scrollTo({ top: element.scrollHeight, behavior: 'instant' });
        scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
        await new Promise(requestAnimationFrame);
        const docks = [...document.querySelectorAll('[data-role-shell-bottom-navigation]')].filter(
          node => node.checkVisibility({ visibilityProperty: true })
        );
        if (docks.length > 1) throw new Error('Multiple visible role navigation bars');
        const [dock] = docks;
        if (!dock) return [];
        const dockRect = dock.getBoundingClientRect();
        return [...element.querySelectorAll('a[href]')].flatMap(link => {
          if (
            !link.checkVisibility({ visibilityProperty: true }) ||
            link.closest('details:not([open])')
          )
            return [];
          const bounds = link.getBoundingClientRect();
          const left = Math.max(bounds.left, dockRect.left, 0);
          const right = Math.min(bounds.right, dockRect.right, innerWidth);
          const top = Math.max(bounds.top, dockRect.top, 0);
          const bottom = Math.min(bounds.bottom, dockRect.bottom, innerHeight);
          if (right <= left || bottom <= top) return [];
          const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
          return hit?.closest('[data-role-shell-bottom-navigation]')
            ? [link.getAttribute('href')]
            : [];
        });
      });

      await page.screenshot({
        path: join(
          directory,
          `${state}-end${scale === 200 ? '-text200' : ''}-${locale}-${viewport.width}.png`
        ),
        animations: 'disabled',
      });
      appendFileSync(
        join(directory, 'measure.txt'),
        `${tag} ${JSON.stringify({ ...measures, covered })}\n`
      );
      expect
        .soft(
          measures.documentOverflow,
          `${tag} document overflow candidates: ${JSON.stringify(measures.overflowCandidates)}`
        )
        .toBe(0);
      expect.soft(measures.contentOverflow, tag).toBe(0);
      expect.soft(measures.h1, tag).toBe(1);
      expect.soft(measures.smallTargets, tag).toEqual([]);
      expect.soft(covered, tag).toEqual([]);
    }
  }
  await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
}

export async function captureAgentMoney({
  page,
  info,
  locale,
  directory,
  fixture,
  ownLead,
}: {
  page: Page;
  info: TestInfo;
  locale: 'sq' | 'mk';
  directory: string;
  fixture: Pick<AgentMessageFixture, 'tenantId' | 'agentId'>;
  ownLead: SQL | undefined;
}) {
  const home = `/${locale}/agent`;
  const queueUrl = `${home}/leads?status=payment_pending`;
  const commissionsUrl = `${home}/commissions?view=amounts`;
  const copy = (locale === 'mk' ? mkAgent : sqAgent).agent;
  const label = copy.home;
  const commissions = page.getByTestId('agent-commissions-view').filter({ visible: true });
  const summary = commissions.getByTestId('agent-commission-summary').filter({ visible: true });

  await gotoApp(page, commissionsUrl, info, { marker: 'agent-commissions-view' });
  await expect(
    commissions.getByText(copy.commissions.noCommissions, { exact: true })
  ).toBeVisible();
  await capture(page, commissions, 'commissions-empty', locale, directory);
  await gotoApp(page, queueUrl, info, { marker: 'agent-leads-pro' });
  await expect(page.getByText(label.paymentQueueEmpty)).toBeVisible();
  await capture(page, page.getByTestId('agent-leads-pro'), 'pending-empty', locale, directory);

  if (!ownLead) throw new Error('The payment picture requires the scoped registration fixture.');
  const commissionOwner = and(
    eq(agentCommissions.tenantId, fixture.tenantId),
    eq(agentCommissions.agentId, fixture.agentId)
  );
  try {
    await dbAdmin.update(memberLeads).set({ status: 'payment_pending' }).where(ownLead);
    await dbAdmin.insert(agentCommissions).values(
      (
        [
          ['EUR', 'paid', '8123.45', new Date('2026-12-20T10:00:00Z')],
          ['EUR', 'paid', '40.00', null],
          ['EUR', 'approved', '42.00', null],
          ['EUR', 'pending', '17.00', null],
          ['EUR', 'void', '99.00', null],
          ['MKD', 'approved', '200.00', null],
        ] as const
      ).map(([currency, status, amount, paidAt], index) => ({
        ...fixture,
        id: `${fixture.agentId}-money-picture-${index}`,
        type: 'renewal' as const,
        currency,
        status,
        amount,
        paidAt,
      }))
    );

    const response = await gotoApp(page, home, info, { marker: 'agent-home-view' });
    if (!response) throw new Error('The home picture requires the initial HTML response.');
    const initialHtml = await response.text();
    expect(initialHtml).not.toMatch(
      /8123[.,]45|8[.,\s]123[.,]45|"totalEarned"|"totalPaidCommission"/
    );

    const homeView = page.getByTestId('agent-home-view');
    const queue = homeView.getByRole('link', { name: new RegExp(label.waitingForPayment) });
    await expect(queue).toHaveAttribute('href', queueUrl);
    await expect(queue).toContainText('1');
    const showAmounts = homeView.getByRole('link', { name: label.showAmounts });
    await expect(showAmounts).toHaveAttribute('href', commissionsUrl);
    await capture(page, homeView, 'today-amounts-hidden', locale, directory);

    await queue.click();
    await expect(page.getByTestId(/^lead-row-/).filter({ visible: true })).toHaveCount(1);
    await capture(page, page.getByTestId('agent-leads-pro'), 'pending', locale, directory);

    await gotoApp(page, home, info, { marker: 'agent-home-view' });
    await showAmounts.click();
    await expect(summary).toBeVisible();
    await expect(commissions.getByText(copy.commissions.undated)).toBeVisible();
    await capture(page, commissions, 'commissions-mixed-history', locale, directory);
    await page.goBack();
    await expect(page).toHaveURL(url => url.pathname === home);
    await expect(showAmounts.filter({ visible: true })).toHaveCount(1);
    await expect(summary).toHaveCount(0);
  } finally {
    await dbAdmin.delete(agentCommissions).where(commissionOwner);
  }
}
