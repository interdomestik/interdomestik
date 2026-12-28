import { openPublicHomeRow } from '../fixtures/public-home-rows';
import { expect, test } from '@playwright/test';

import { PUBLIC_FACTS_COPY } from '../fixtures/public-intake-arrival';
import { routes } from '../routes';
import { withAnonymousPage } from '../utils/anonymous-context';
import { gotoApp } from '../utils/navigation';

for (const category of ['vehicle', 'property'] as const) {
  test(`repeated ${category} entry keeps the exact Free Start fragment`, async ({
    browser,
  }, info) => {
    await withAnonymousPage(browser, info, async page => {
      const home = routes.home('sq');
      const expectedUrl = new URL(`${home}#free-start-intake`, info.project.use.baseURL).href;
      await gotoApp(page, `${home}/#free-start-intake`, info, { marker: 'public-entry-hero' });
      await expect(page).toHaveURL(expectedUrl);

      await openPublicHomeRow(page, 'public-entry-after-shortcut');
      const action = page.getByTestId(`public-entry-${category}`);
      const organizer = page.getByTestId('premium-free-start-organizer');
      const heading = organizer.getByRole('heading', {
        name: PUBLIC_FACTS_COPY.sq.narrative,
        exact: true,
      });
      await expect(action).toHaveAttribute('data-public-entry-ready', 'true');

      await action.click();
      await expect(organizer.getByTestId('free-start-urgent-advice')).toHaveAttribute(
        'data-category',
        category
      );
      await expect(heading).toBeFocused();
      expect(page.url()).toBe(expectedUrl);

      await action.press('Enter');
      await expect(heading).toBeFocused();
      expect(page.url()).toBe(expectedUrl);
    });
  });
}
