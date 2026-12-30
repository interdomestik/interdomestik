import type { Page, TestInfo } from '@playwright/test';
import { dropWriteAnswer } from './held-answer.fixture';
import {
  committedEffects,
  expect,
  managedRun,
  syntheticSheet,
  test,
  withRefusedSessionReads,
  type Effects,
} from './wp18-member-import.fixture';

const SCREEN = '/staff/import';
const region = (page: Page) => page.getByRole('main').getByTestId('staff-member-import');

async function check(page: Page, sheet: ReturnType<typeof syntheticSheet>) {
  await region(page).locator('input[type="file"]').setInputFiles(sheet);
  await region(page).getByTestId('staff-import-check').click();
}
async function confirm(page: Page) {
  await region(page).getByRole('checkbox').check();
  await region(page).getByTestId('staff-import-submit').click();
}
const isAction = (request: { method(): string; headers(): Record<string, string> }) =>
  request.method() === 'POST' && 'next-action' in request.headers();

/** Counts the submissions the page sends. The same one twice leaves the database as once. */
function countSubmissions(page: Page) {
  let sent = 0;
  page.on('request', request => {
    // Only a submission carries the confirmation of the person.
    if (isAction(request) && request.postDataBuffer()?.includes('verified"')) sent += 1;
  });
  return () => sent;
}

/** One more list with one company member. */
const oneMore = (before: Effects): Effects => ({
  ...before,
  lists: before.lists + 1,
  rows: before.rows + 1,
  seats: before.seats + 1,
  receipts: before.receipts + 1,
  audits: before.audits + 1,
});

/** Interrupts the next action before the server receives it. */
async function loseUnsentAction(page: Page) {
  let dropped = false;
  await page.route('**/*', route => {
    if (dropped || !isAction(route.request())) return route.fallback();
    dropped = true;
    return route.abort('connectionreset');
  });
}

/**
 * Submits a list and loses the answer. Then nobody's session can be read: the check of the outcome
 * fails, the screen is lost to an error page or to sign-in, and the person comes back to it later,
 * in the same document and session. Returns the committed effects before and after the submission.
 */
async function loseThroughOutage(
  page: Page,
  info: TestInfo,
  row: ReturnType<typeof syntheticSheet>,
  recorded: boolean
) {
  await check(page, row);
  await region(page).getByTestId('staff-import-eligible').waitFor();
  const before = await committedEffects();
  const expectMessage = () =>
    expect(region(page).getByTestId('staff-import-result-unknown')).toBeVisible();
  if (recorded) {
    await dropWriteAnswer(page, info, 'Record the submission and drop its answer', {
      matches: route => isAction(route.request()),
      submit: () => confirm(page),
      expectMessage,
    });
  } else {
    await loseUnsentAction(page);
    await confirm(page);
    await expectMessage();
  }
  const sent = await committedEffects();
  const opened = await page.evaluate(() => performance.timeOrigin);
  const screen = page.getByTestId('staff-member-import-page').filter({ visible: true });
  await withRefusedSessionReads(async () => {
    await region(page).getByTestId('staff-import-check-outcome').click();
    const notice = region(page).getByTestId('staff-import-account-notice');
    await expect
      .poll(async () => !(await screen.isVisible()) || (await notice.isVisible()), {
        timeout: 15_000,
        message: 'The outcome question must end during the session outage',
      })
      .toBe(true);
    // If the question left the page in place, wait for the proxy to stop accepting its cached session.
    const importUrl = page.url();
    await expect
      .poll(async () => {
        if (!(await screen.isVisible())) return true;
        const response = await page.request.get(importUrl, { maxRedirects: 0 });
        try {
          return response.headers()['x-auth-guard'] === 'middleware-redirect';
        } finally {
          await response.dispose();
        }
      })
      .toBe(true);
    if (await screen.isVisible()) await screen.getByRole('link').first().click();
    await expect(screen).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('synthetic.csv', { useInnerText: true });
  });
  const retry = page.getByRole('main').getByRole('alert').getByRole('button');
  if (await retry.isVisible()) await retry.click();
  else await page.goBack();
  await expect(region(page).getByTestId('staff-import-result-unknown')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('synthetic.csv', { useInnerText: true });
  // Not a new document: the request came back from the memory of this tab.
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(opened);
  expect(await committedEffects()).toEqual(sent);
  return { before, sent };
}

// The shared gate config discovers this file too. Only the managed WP-18 run registers its cases.
if (managedRun) {
  test.describe('WP-18: an unconfirmed submission through a session outage', () => {
    test('finds a recorded submission after a session outage, with no second write', async ({
      openAs,
      tenant,
    }, info) => {
      const page = await openAs('staff', SCREEN);
      const submissions = countSubmissions(page);
      const { before, sent } = await loseThroughOutage(page, info, syntheticSheet(tenant, 8), true);
      expect(sent).toEqual(oneMore(before));
      await region(page).getByTestId('staff-import-check-outcome').click();
      await expect(region(page).getByTestId('staff-import-result-recorded')).toBeVisible();
      expect(await committedEffects()).toEqual(sent);
      expect(submissions()).toBe(1);
    });

    test('repeats an unrecorded submission after a session outage only when confirmed again', async ({
      openAs,
      tenant,
    }, info) => {
      const page = await openAs('staff', SCREEN);
      const submissions = countSubmissions(page);
      const { before, sent } = await loseThroughOutage(
        page,
        info,
        syntheticSheet(tenant, 9),
        false
      );
      expect(sent).toEqual(before);
      await expect(region(page).getByTestId('staff-import-renew')).toHaveCount(0);
      await region(page).getByTestId('staff-import-check-outcome').click();
      await expect(region(page).getByTestId('staff-import-result-stillUnknown')).toBeVisible();
      await region(page).getByTestId('staff-import-renew').click();
      await expect(region(page).getByTestId('staff-import-eligible')).toBeVisible();
      await expect(region(page).getByTestId('staff-import-submit')).toBeDisabled();
      expect(await committedEffects()).toEqual(before);
      expect(submissions()).toBe(1);
      await confirm(page);
      await expect(region(page).getByTestId('staff-import-result-recorded')).toBeVisible();
      expect(await committedEffects()).toEqual(oneMore(before));
      expect(submissions()).toBe(2);
    });
  });
}
