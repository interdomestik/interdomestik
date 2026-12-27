import { expect, test } from '@playwright/test';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';

test.use({ viewport: { width: 1440, height: 900 } });

test('the public home and the member home load every static file on a desktop', async ({
  page,
}, testInfo) => {
  const failed: string[] = [];
  page.on('requestfailed', request => failed.push(request.url()));
  page.on('response', response => {
    if (response.status() >= 400) failed.push(response.url());
  });

  for (const [name, path, marker] of [
    ['home', routes.home(testInfo), 'public-entry-hero'],
    ['member', routes.member(testInfo), 'member-dashboard-ready'],
  ] as const) {
    await gotoApp(page, path, testInfo, { marker });
    await page.waitForLoadState('load');
    // An unstyled page has the browser's own font.
    const font = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(font, name).not.toMatch(/^"?Times/u);
    await page.screenshot({ path: testInfo.outputPath(`${name}-1440x900.png`) });
  }

  expect(failed.filter(url => url.includes('/_next/static/'))).toEqual([]);
});
