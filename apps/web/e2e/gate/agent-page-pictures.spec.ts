import {
  agentSettings,
  and,
  commercialActionIdempotency,
  dbAdmin,
  eq,
  memberLeads,
  user,
} from '@interdomestik/database';
import { readDisposableTargetClass } from '@interdomestik/database/seed-target-classification';
import type { Locator, Page, Request, TestInfo } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';

import mkAgent from '../../src/messages/mk/agent.json';
import sqAgent from '../../src/messages/sq/agent.json';
import { expect, test } from '../fixtures/auth.fixture';
import { getProjectUrlInfo } from '../fixtures/auth.project';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { signInFixtureAgent, withAgentMessageFixture } from './agent-message-visibility.fixture';
import { captureAgentDates } from './agent-dates-pictures.fixture';
import { capture, captureAgentMoney, MISSING, RAW_KEY, SIZES } from './agent-page-pictures.fixture';
import { countryOf } from './member-upload-steps.fixture';

const OUT = process.env.VIS_OUT;
const seen = (scope: Page | Locator, id: string) => scope.getByTestId(id).filter({ visible: true });

function assertLocal(info: TestInfo) {
  const { origin } = getProjectUrlInfo(info, null);
  const localHost =
    /^(localhost|127\.0\.0\.1|\[::1\]|[-a-z0-9.]+\.(localhost|127\.0\.0\.1\.nip\.io))$/i;
  if (
    readDisposableTargetClass(process.env) !== 'local' ||
    !localHost.test(new URL(origin).hostname)
  ) {
    throw new Error('Agent pictures require a loopback app and a disposable local database.');
  }
}

async function checkClientCards(page: Page, rows: Locator, expectedHref: string, email: string) {
  const snapshot = () =>
    rows.evaluateAll(elements =>
      elements.map(row => ({
        cells: [...row.querySelectorAll('td')].map(cell => cell.textContent),
        links: [...row.querySelectorAll('a[href]')].map(link => link.getAttribute('href')),
      }))
    );
  await page.setViewportSize(SIZES[2]);
  await expect(rows.first()).toHaveCSS('display', 'table-row');
  const desktopRows = await snapshot();
  expect(desktopRows.flatMap(row => row.links)).toContain(expectedHref);

  for (const viewport of SIZES.slice(0, 2)) {
    await page.setViewportSize(viewport);
    await expect(rows.first()).toHaveCSS('display', 'flex');
    expect(await snapshot()).toEqual(desktopRows);
    const emailWraps = await rows
      .getByText(email, { exact: true })
      .filter({ visible: true })
      .evaluate(element => {
        const text = document.createRange();
        text.selectNodeContents(element);
        return text.getClientRects().length > 1 && element.scrollWidth <= element.clientWidth;
      });
    expect(emailWraps).toBe(true);
  }
}

test('WP-18 agent home, registration, clients and workspace pictures', async ({ page }, info) => {
  test.setTimeout(360_000);
  test.skip(
    !OUT || !['gate-ks-sq', 'gate-mk-mk'].includes(info.project.name),
    'SQ/MK with VIS_OUT'
  );
  if (!OUT) return;
  const directory = OUT;
  assertLocal(info);
  mkdirSync(directory, { recursive: true });

  const locale = countryOf(info) === 'mk' ? 'mk' : 'sq';
  const copy = (locale === 'mk' ? mkAgent : sqAgent).agent;
  const translationErrors: string[] = [];
  page.on('console', message => {
    const body = message.text();
    if (
      MISSING.test(body) ||
      (/^(error|warning)$/.test(message.type()) && RAW_KEY.test(body)) ||
      (/^[^\s]+$/.test(body.trim()) && RAW_KEY.test(body))
    ) {
      translationErrors.push(body);
    }
  });
  page.on('pageerror', error => {
    if (MISSING.test(error.message) || RAW_KEY.test(error.message))
      translationErrors.push(error.message);
  });

  let firstError: { cause: unknown } | undefined;
  await withAgentMessageFixture(info.project.name, async fixture => {
    const { agentId, tenantId } = fixture;
    const settingsId = `${agentId}-pictures`;
    const clientEmail = `${'anetaresim'.repeat(5)}${fixture.memberId.slice(3, 11)}@example.test`;
    const leadEmail = `wp18-${randomUUID()}@example.test`;
    const member = and(eq(user.id, fixture.memberId), eq(user.tenantId, tenantId));
    const ownLead = and(
      eq(memberLeads.tenantId, tenantId),
      eq(memberLeads.agentId, agentId),
      eq(memberLeads.email, leadEmail)
    );
    const submissions: Request[] = [];
    const trackSubmission = (request: Request) => {
      if (
        request.method() === 'POST' &&
        request.headers()['next-action'] &&
        request.postData()?.includes(leadEmail)
      ) {
        submissions.push(request);
      }
    };
    page.on('request', trackSubmission);
    try {
      await dbAdmin
        .insert(agentSettings)
        .values({ id: settingsId, tenantId, agentId, tier: 'pro' });
      await dbAdmin.update(user).set({ email: clientEmail }).where(member);
      await signInFixtureAgent(page, info, fixture.email, agentId);
      await page.setViewportSize(SIZES[1]);
      await gotoApp(page, `/${locale}/agent`, info, { marker: 'agent-home-view' });
      const decline = seen(page, 'cookie-consent-decline');
      if (await decline.isVisible()) await decline.click();
      await captureAgentDates({ page, info, locale, directory, fixture });
      await gotoApp(page, `/${locale}/agent`, info, { marker: 'agent-home-view' });

      const home = seen(page, 'agent-home-view');
      const registration = seen(home, 'agent-home-add');
      await expect(home, 'one visible agent home').toHaveCount(1);
      await expect(registration.getByRole('heading')).toHaveText(copy.home.registration.title);
      await expect(home.getByRole('heading', { name: copy.home.firstContact })).toHaveCount(0);
      await capture(page, home, 'home', locale, directory);
      await page.setViewportSize(SIZES[1]);
      await registration.getByRole('button', { name: copy.home.registration.start }).click();
      const dialog = page.getByRole('dialog', { includeHidden: true }).filter({ visible: true });
      await expect(dialog, 'one visible registration dialog').toHaveCount(1);
      const form = seen(dialog, 'create-lead-form');
      const details = seen(form, 'lead-form-details');
      const submit = seen(form, 'lead-form-submit');
      await expect(form, 'one visible registration form').toHaveCount(1);
      await expect(details).toHaveJSProperty('open', false);
      await expect(submit).toBeDisabled();
      await capture(page, dialog, 'form-empty', locale, directory);

      await page.setViewportSize(SIZES[1]);
      await seen(form, 'lead-form-firstname').fill('Demo');
      await seen(form, 'lead-form-lastname').fill('WP18');
      await seen(form, 'lead-form-email').fill(leadEmail);
      const phone = seen(form, 'lead-form-phone');
      await phone.fill('1');
      await seen(form, 'lead-form-consent').click();
      const refusal = form.getByRole('alert');
      await submit.click();
      await capture(page, dialog, 'form-error', locale, directory, async () => {
        await expect(refusal).toHaveText(copy.leads_pro.create.errors.generic);
      });
      expect(
        await dbAdmin.select({ id: memberLeads.id }).from(memberLeads).where(ownLead)
      ).toHaveLength(0);

      await page.setViewportSize(SIZES[1]);
      await phone.fill('+38344000001');
      await submit.click();
      await expect(
        dialog.getByRole('heading', { name: copy.home.registration.saved, exact: true })
      ).toHaveCount(1);
      const again = seen(dialog, 'lead-form-again');
      await expect(again).toHaveText(copy.home.registration.again);
      const saved = await dbAdmin
        .select({ status: memberLeads.status })
        .from(memberLeads)
        .where(ownLead);
      expect(saved).toEqual([{ status: 'new' }]);
      await capture(page, dialog, 'form-saved', locale, directory);
      await again.click();
      await expect(seen(form, 'lead-form-firstname')).toBeFocused();

      await gotoApp(page, routes.agentClients(info), info, {
        marker: 'agent-clients-search-region',
      });
      const region = seen(page, 'agent-clients-search-region');
      await expect(region, 'one visible clients search region').toHaveCount(1);
      const search = seen(region, 'agent-clients-search-input');
      await search.blur();
      const clients = region.locator('..');
      const rows = seen(clients, 'agent-client-row');
      await checkClientCards(
        page,
        rows,
        `/${locale}/agent/clients/${fixture.memberId}`,
        clientEmail
      );
      await capture(page, clients, 'clients', locale, directory);
      await search.fill('absent-client-wp18');
      await expect(page).toHaveURL(/search=absent-client-wp18/);
      await expect(region).toHaveAttribute('aria-busy', 'false');
      await expect(rows).toHaveCount(0);
      await search.fill(clientEmail);
      await expect(page).toHaveURL(url => url.searchParams.get('search') === clientEmail);
      await expect(rows).toHaveCount(1);
      await expect(rows.getByText(clientEmail, { exact: true })).toBeVisible();

      await gotoApp(page, routes.agentWorkspace(info), info, { marker: 'agent-pro-shell' });
      const workspace = seen(page, 'agent-pro-shell');
      await expect(workspace, 'one visible agent workspace').toHaveCount(1);
      await expect(seen(workspace, 'agent-switch-lite')).toHaveAttribute(
        'href',
        routes.agentMembers(info)
      );
      await expect(seen(workspace, 'workspace-card-leads').getByRole('link')).toHaveAttribute(
        'href',
        routes.agentWorkspaceLeads(info)
      );
      await capture(page, workspace, 'workspace', locale, directory);
      await captureAgentMoney({
        page,
        info,
        locale,
        directory,
        fixture: { tenantId, agentId },
        ownLead,
      });
      expect(translationErrors).toEqual([]);
    } catch (error) {
      firstError = { cause: error };
      throw error;
    } finally {
      await test
        .step('finish lead submissions and clean up the registration fixture', async () => {
          try {
            await Promise.all(
              submissions.map(async request => {
                const response = await request.response();
                await response?.finished();
              })
            );
          } finally {
            page.off('request', trackSubmission);
          }
          await dbAdmin.transaction(async tx => {
            // The user foreign key covers every lead of this generated agent.
            await tx.delete(memberLeads).where(eq(memberLeads.agentId, agentId));
            await tx
              .delete(commercialActionIdempotency)
              .where(
                and(
                  eq(commercialActionIdempotency.tenantId, tenantId),
                  eq(commercialActionIdempotency.actorUserId, agentId),
                  eq(commercialActionIdempotency.action, 'agent-lead.create')
                )
              );
            await tx
              .delete(agentSettings)
              .where(and(eq(agentSettings.tenantId, tenantId), eq(agentSettings.id, settingsId)));
            await tx.update(user).set({ email: fixture.memberEmail }).where(member);
          });
        })
        .catch((error: unknown) => {
          if (!firstError) {
            firstError = { cause: error };
            throw error;
          }
        });
    }
  }).catch((error: unknown) => {
    // The shared fixture deletes the agent in its own finally block.
    throw firstError ? firstError.cause : error;
  });
});
