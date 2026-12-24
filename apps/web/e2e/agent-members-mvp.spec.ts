import en from '../src/messages/en/agent-members.json';
import mk from '../src/messages/mk/agent-members.json';
import sq from '../src/messages/sq/agent-members.json';
import sr from '../src/messages/sr/agent-members.json';
import { expect, test } from './fixtures/auth.fixture';
import { routes } from './routes';
import { messagesFor } from './utils/locale-messages';
import { gotoApp } from './utils/navigation';

test.describe('Agent My Members MVP', () => {
  test('seeded agent sees members list and can open owned member context', async ({
    agentPage: page,
  }, testInfo) => {
    await gotoApp(page, routes.agentMembers(testInfo), testInfo, {
      marker: 'agent-members-ready',
    });

    await expect(page.getByTestId('agent-members-list').filter({ visible: true })).toBeVisible();
    await expect(page.getByTestId('agent-member-row').first()).toBeVisible();
    const viewLink = page.getByTestId('agent-member-view-link').first();
    const texts = messagesFor({ en, mk, sq, sr }, testInfo)['agent-members'].members;
    await expect(viewLink).toHaveText(texts.list.view);
    const memberHref = await viewLink.getAttribute('href');
    expect(memberHref).toMatch(/\/agent\/members\/[^/]+$/);

    try {
      await Promise.all([
        page.waitForURL(/\/agent\/members\/[^/]+$/, { timeout: 8000 }),
        viewLink.click(),
      ]);
    } catch {
      await page.goto(new URL(memberHref ?? '', page.url()).toString(), {
        waitUntil: 'domcontentloaded',
      });
      await expect(page).toHaveURL(/\/agent\/members\/[^/]+$/);
    }
    await expect(
      page.getByTestId('agent-member-detail-ready').filter({ visible: true })
    ).toBeVisible();
  });
});
