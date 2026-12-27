// Opt-in evidence on the isolated seeded browser database.
import {
  and,
  claims,
  db,
  E2E_USERS,
  eq,
  inArray,
  leadPaymentAttempts,
  memberLeads,
  user,
} from '@interdomestik/database';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '../fixtures/auth.fixture';
import { countryOf, withUploadCase } from './member-upload-steps.fixture';

const out = process.env.VIS_OUT!;
test.skip(!out, 'Set VIS_OUT to capture admin home evidence.');
const sizes = [
  { width: 390, height: 844 },
  { width: 320, height: 700 },
  { width: 1440, height: 900 },
];

async function shot(
  page: Page,
  home: Locator,
  locale: string,
  state: string,
  textScale: 100 | 200
) {
  for (const viewport of sizes) {
    await page.setViewportSize(viewport);
    await page.evaluate(async percent => {
      document.documentElement.style.fontSize = `${percent}%`;
      await document.fonts.ready;
      scrollTo(0, 0);
    }, textScale);
    const measured = await home.evaluate(root => {
      const visible = (e: Element) =>
        e.checkVisibility({ visibilityProperty: true }) &&
        !e.closest('.sr-only,script,style') &&
        !(e.closest('details:not([open])') && !e.closest('summary'));
      const controls = [
        ...root.querySelectorAll('a,button,select,input:not([type=hidden]),summary'),
      ].filter(visible);
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let words = 0;
      while (walker.nextNode()) {
        const e = walker.currentNode.parentElement!;
        if (visible(e) && e.getBoundingClientRect().width > 2) {
          words += (
            walker.currentNode.textContent!.match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu) ?? []
          ).length;
        }
      }
      const small = controls.flatMap(e => {
        const { width, height } = e.getBoundingClientRect();
        return width > 2 && (height < 43.5 || width < 43.5)
          ? [
              `${(e.textContent ?? '').trim().slice(0, 24)}:${Math.round(width)}x${Math.round(height)}`,
            ]
          : [];
      });
      return {
        words,
        over: document.documentElement.scrollWidth - innerWidth,
        h1: [...document.querySelectorAll('h1')].filter(visible).length,
        small,
      };
    });
    const width = `${viewport.width}${textScale === 200 ? '-text200' : ''}`;
    const suffix = `${locale}-${width}`;
    await page.screenshot({
      path: path.join(out, `${state}-${suffix}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    const covered = await home.evaluate(async home => {
      scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
      await new Promise(requestAnimationFrame);
      return [...home.querySelectorAll('a,summary')].flatMap(element => {
        if (
          !element.checkVisibility() ||
          (element.closest('details:not([open])') && !element.closest('summary'))
        )
          return [];
        const rect = element.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        if (rect.width <= 2 || rect.top >= innerHeight || rect.bottom <= 0) return [];
        const y = Math.max(1, Math.min(innerHeight - 1, rect.top + rect.height / 2));
        const hit = document.elementFromPoint(x, y);
        // Earlier rows can scroll behind the sticky header when the page is at its end.
        if (hit?.closest('[data-role-shell-header]')) return [];
        return element.contains(hit) ? [] : [(element.textContent ?? '').trim().slice(0, 24)];
      });
    });
    fs.appendFileSync(
      path.join(out, 'measure.txt'),
      `${state} ${locale} ${width} ${JSON.stringify({ ...measured, covered })}\n`
    );
    await page.screenshot({
      path: path.join(out, `${state}-end-${suffix}.png`),
      animations: 'disabled',
    });
    expect(measured.over, `${state} ${suffix} horizontal overflow`).toBe(0);
    expect(measured.h1, `${state} ${suffix} visible h1`).toBe(1);
    expect(measured.small, `${state} ${suffix} targets smaller than 44px`).toEqual([]);
    expect(covered, `${state} ${suffix} controls covered at the bottom`).toEqual([]);
    if (viewport.width === 1440 && textScale === 200) {
      const payments = home.getByTestId('admin-home-payments').locator('summary');
      await payments.evaluate(summary =>
        summary.scrollIntoView({ block: 'center', behavior: 'instant' })
      );
      await payments.click({ trial: true });

      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      await home.getByTestId('admin-home-primary').getByRole('link').focus();
      await page.keyboard.press('Tab');
      await expect(payments).toBeFocused();
      expect(
        await payments.evaluate(summary => {
          const { x, y, width, height } = summary.getBoundingClientRect();
          return summary.contains(document.elementFromPoint(x + width / 2, y + height / 2));
        }),
        `${state} ${suffix} payment control visible with keyboard focus`
      ).toBe(true);
    }
  }
}

async function capture(page: Page, info: TestInfo, withPayments: boolean, claimId: string) {
  const locale = countryOf(info) === 'mk' ? 'mk' : 'sq';
  const state = withPayments ? 'admin-with-payments' : 'admin-without-payments';
  const origin = new URL(String(info.project.use.baseURL)).origin;
  await page.goto(`${origin}/${locale}/admin/overview`);
  const home = page.getByTestId('admin-home-ready').filter({ visible: true }).first();
  await expect(home).toBeVisible({ timeout: 30_000 });
  await expect(home.getByTestId('admin-home-primary').getByRole('link')).toHaveAttribute(
    'href',
    `/${locale}/admin/claims/${encodeURIComponent(claimId)}`
  );
  const panel = home.getByTestId('admin-home-payments');
  if (withPayments) {
    await expect(panel).toHaveAttribute('open', '');
    await expect(panel.getByTestId('admin-home-payment')).toHaveCount(2);
    await expect(panel.getByText(locale === 'mk' ? 'Мимоза Мула' : 'Mimoza Mula')).toBeVisible();
    await expect(panel.getByText(locale === 'mk' ? 'Луан Лимани' : 'Luan Limani')).toBeVisible();
  } else {
    await expect(panel).not.toHaveAttribute('open', '');
    await expect(panel.getByTestId('admin-home-payment')).toHaveCount(0);
  }
  for (const scale of [100, 200] as const) await shot(page, home, locale, state, scale);
  await home.locator('details').evaluateAll(elements => {
    for (const element of elements) (element as HTMLDetailsElement).open = true;
  });
  for (const scale of [100, 200] as const) await shot(page, home, locale, `${state}-open`, scale);
}

test('admin home pictures', async ({ adminPage: page }, info) => {
  test.setTimeout(240_000);
  fs.mkdirSync(out, { recursive: true });
  const country = countryOf(info);
  const mk = country === 'mk';
  const agentFixture = mk ? E2E_USERS.MK_AGENT : E2E_USERS.KS_AGENT;
  const agent = await db.query.user.findFirst({
    where: and(eq(user.tenantId, agentFixture.tenantId), eq(user.email, agentFixture.email)),
  });
  if (!agent?.tenantId || !agent.branchId) throw new Error('Seeded payment agent missing');
  const tenantId = agent.tenantId;
  const prefix = `admin-shot-${randomUUID()}`;
  const names = mk
    ? [
        ['Мимоза', 'Мула'],
        ['Луан', 'Лимани'],
      ]
    : [
        ['Mimoza', 'Mula'],
        ['Luan', 'Limani'],
      ];
  const leadIds = names.map((_, index) => `${prefix}-${index}`);
  const queue = and(
    eq(leadPaymentAttempts.tenantId, tenantId),
    eq(leadPaymentAttempts.method, 'cash'),
    inArray(leadPaymentAttempts.status, ['pending', 'needs_info'])
  );
  const previous = await db
    .select({
      id: leadPaymentAttempts.id,
      status: leadPaymentAttempts.status,
      updatedAt: leadPaymentAttempts.updatedAt,
    })
    .from(leadPaymentAttempts)
    .where(queue);

  await withUploadCase(country, async ({ claimId }) => {
    await db
      .update(claims)
      .set({
        staffId: null,
        createdAt: new Date('2000-01-01T00:00:00Z'),
        title: mk ? 'Скршено ветробранско стакло' : 'Xhami i përparmë i thyer',
      })
      .where(and(eq(claims.tenantId, tenantId), eq(claims.id, claimId)));

    try {
      // Temporarily close only the saved synthetic attempts. The finally restores them.
      if (previous.length > 0) {
        await db
          .update(leadPaymentAttempts)
          .set({ status: 'canceled' })
          .where(
            and(
              queue,
              inArray(
                leadPaymentAttempts.id,
                previous.map(({ id }) => id)
              )
            )
          );
      }
      await capture(page, info, false, claimId);

      await db.insert(memberLeads).values(
        names.map(([firstName, lastName], index) => ({
          id: leadIds[index]!,
          tenantId,
          branchId: agent.branchId!,
          agentId: agent.id,
          firstName: firstName!,
          lastName: lastName!,
          email: `${leadIds[index]}@example.test`,
          phone: '000000000',
          status: 'payment_pending' as const,
          consentNoticeVersion: 'admin-picture-fixture',
          consentCapturedAt: new Date(),
          consentCapturedBy: agent.id,
          captureChannel: 'agent_assisted' as const,
        }))
      );
      await db.insert(leadPaymentAttempts).values(
        leadIds.map((leadId, index) => ({
          id: `${leadId}-attempt`,
          tenantId,
          leadId,
          method: 'cash' as const,
          status: 'pending' as const,
          amount: index === 0 ? 2000 : 3500,
          currency: 'EUR',
        }))
      );
      await capture(page, info, true, claimId);
    } finally {
      await db
        .delete(leadPaymentAttempts)
        .where(
          and(
            eq(leadPaymentAttempts.tenantId, tenantId),
            inArray(leadPaymentAttempts.leadId, leadIds)
          )
        );
      await db
        .delete(memberLeads)
        .where(and(eq(memberLeads.tenantId, tenantId), inArray(memberLeads.id, leadIds)));
      for (const { id, status, updatedAt } of previous) {
        await db
          .update(leadPaymentAttempts)
          .set({ status, updatedAt })
          .where(and(eq(leadPaymentAttempts.tenantId, tenantId), eq(leadPaymentAttempts.id, id)));
      }
    }
  });
  console.log(`EVIDENCE ok admin-home ${country}`);
});
