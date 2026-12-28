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
import type { Locator, Page, TestInfo } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';

import mkAgent from '../../src/messages/mk/agent.json';
import sqAgent from '../../src/messages/sq/agent.json';
import { expect, test } from '../fixtures/auth.fixture';
import { getProjectUrlInfo } from '../fixtures/auth.project';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { signInFixtureAgent, withAgentMessageFixture } from './agent-message-visibility.fixture';
import { capture, MISSING, RAW_KEY, SIZES } from './agent-page-pictures.fixture';
import { countryOf } from './member-upload-steps.fixture';

const OUT = process.env.VIS_OUT;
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

async function checkClientCards(page: Page, expectedHref: string, email: string) {
  const rows = page.getByTestId('agent-client-row');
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
    const emailWraps = await rows.getByText(email, { exact: true }).evaluate(element => {
      const text = document.createRange();
      text.selectNodeContents(element);
      return text.getClientRects().length > 1 && element.scrollWidth <= element.clientWidth;
    });
    expect(emailWraps).toBe(true);
  }
}

test('WP-18 agent home, registration, clients and workspace pictures', async ({ page }, info) => {
  test.setTimeout(240_000);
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
    try {
      await dbAdmin
        .insert(agentSettings)
        .values({ id: settingsId, tenantId, agentId, tier: 'pro' });
      await dbAdmin.update(user).set({ email: clientEmail }).where(member);
      await signInFixtureAgent(page, info, fixture.email, agentId);
      await page.setViewportSize(SIZES[1]);
      await gotoApp(page, `/${locale}/agent`, info, { marker: 'agent-home-view' });
      const decline = page.getByTestId('cookie-consent-decline');
      if (await decline.isVisible()) await decline.click();

      const home = page.getByTestId('agent-home-view');
      const registration = home.getByTestId('agent-home-add');
      await expect(registration.getByRole('heading')).toHaveText(copy.home.registration.title);
      await capture(page, home, 'home', locale, directory);
      await page.setViewportSize(SIZES[1]);
      await registration.getByRole('button', { name: copy.home.registration.start }).click();
      const dialog = page.getByRole('dialog');
      const form = dialog.getByTestId('create-lead-form');
      const details = form.getByTestId('lead-form-details');
      const submit = form.getByTestId('lead-form-submit');
      await expect(details).not.toHaveAttribute('open', '');
      await expect(submit).toBeDisabled();
      await capture(page, dialog, 'form-empty', locale, directory);

      await page.setViewportSize(SIZES[1]);
      await form.getByTestId('lead-form-firstname').fill('Demo');
      await form.getByTestId('lead-form-lastname').fill('WP18');
      await form.getByTestId('lead-form-email').fill(leadEmail);
      const phone = form.getByTestId('lead-form-phone');
      await phone.fill('1');
      await form.getByTestId('lead-form-consent').click();
      const refusal = page.getByText(copy.leads_pro.create.errors.generic, { exact: true });
      await capture(page, dialog, 'form-error', locale, directory, async () => {
        if (!(await refusal.last().isVisible())) await submit.click();
        await expect(refusal.last()).toBeVisible();
      });
      expect(
        await dbAdmin.select({ id: memberLeads.id }).from(memberLeads).where(ownLead)
      ).toHaveLength(0);

      await page.setViewportSize(SIZES[1]);
      await phone.fill('+38344000001');
      await submit.click();
      await expect(dialog.getByRole('heading')).toHaveText(copy.home.registration.saved);
      await expect(dialog.getByTestId('lead-form-again')).toHaveText(copy.home.registration.again);
      const saved = await dbAdmin
        .select({ status: memberLeads.status })
        .from(memberLeads)
        .where(ownLead);
      expect(saved).toEqual([{ status: 'new' }]);
      await capture(page, dialog, 'form-saved', locale, directory);
      await dialog.getByTestId('lead-form-again').click();
      await expect(form.getByTestId('lead-form-firstname')).toBeFocused();

      await gotoApp(page, routes.agentClients(info), info, {
        marker: 'agent-clients-search-input',
      });
      const search = page.getByTestId('agent-clients-search-input');
      await search.blur();
      await checkClientCards(page, `/${locale}/agent/clients/${fixture.memberId}`, clientEmail);
      const clients = page.getByTestId('agent-clients-search-region').locator('..');
      await capture(page, clients, 'clients', locale, directory);
      await search.fill('absent-client-wp18');
      await expect(page).toHaveURL(/search=absent-client-wp18/);
      await expect(page.getByTestId('agent-client-row')).toHaveCount(0);
      await search.fill(clientEmail);
      await expect(page.getByTestId('agent-client-row')).toHaveCount(1);

      await gotoApp(page, routes.agentWorkspace(info), info, { marker: 'agent-pro-shell' });
      const workspace = page.getByTestId('agent-pro-shell');
      await expect(workspace.getByTestId('agent-switch-lite')).toHaveAttribute(
        'href',
        routes.agentMembers(info)
      );
      await expect(workspace.getByTestId('workspace-card-leads').getByRole('link')).toHaveAttribute(
        'href',
        routes.agentWorkspaceLeads(info)
      );
      await capture(page, workspace, 'workspace', locale, directory);
      expect(translationErrors).toEqual([]);
    } finally {
      await dbAdmin
        .delete(commercialActionIdempotency)
        .where(
          and(
            eq(commercialActionIdempotency.tenantId, tenantId),
            eq(commercialActionIdempotency.actorUserId, agentId),
            eq(commercialActionIdempotency.action, 'agent-lead.create')
          )
        );
      await dbAdmin.delete(memberLeads).where(ownLead);
      await dbAdmin
        .delete(agentSettings)
        .where(and(eq(agentSettings.tenantId, tenantId), eq(agentSettings.id, settingsId)));
      await dbAdmin.update(user).set({ email: fixture.memberEmail }).where(member);
    }
  });
});
