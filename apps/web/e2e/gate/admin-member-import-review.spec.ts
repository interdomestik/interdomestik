import type { Page, Request } from '@playwright/test';
import { dropWriteAnswer, withHeldAnswer } from './held-answer.fixture';
import {
  committedEffects,
  expect,
  managedRun,
  syntheticSheet,
  test,
  type ManagedActor,
} from './wp18-member-import.fixture';

const SCREEN = '/admin/import/review';
const region = (page: Page) => page.getByRole('main').getByTestId('member-import-review');
const queue = (page: Page) => region(page).getByTestId('import-review-queue-item');
const isAction = (request: { method(): string; headers(): Record<string, string> }) =>
  request.method() === 'POST' && 'next-action' in request.headers();
const isFirstPageRead = (request: Request) =>
  isAction(request) && request.postData() === JSON.stringify([{ pendingPage: 1, historyPage: 1 }]);

/** The broker's own submission through the staff screen. Each case brings the list it decides. */
async function submit(
  openAs: (actor: ManagedActor, pathname: string) => Promise<Page>,
  sheet: ReturnType<typeof syntheticSheet>
) {
  const page = await openAs('broker', '/staff/import');
  const screen = page.getByRole('main').getByTestId('staff-member-import');
  await screen.locator('input[type="file"]').setInputFiles(sheet);
  await screen.getByTestId('staff-import-check').click();
  await screen.getByRole('checkbox').check();
  await screen.getByTestId('staff-import-submit').click();
  await expect(screen.getByTestId('staff-import-result-recorded')).toBeVisible();
  return { page, screen };
}

/** Opens the only list that waits. */
async function openList(page: Page) {
  await expect(queue(page)).toHaveCount(1);
  await queue(page).getByTestId('import-review-open').click();
  const detail = region(page).getByTestId('import-review-detail');
  await expect(detail.getByRole('heading', { level: 1 })).toBeFocused();
  return detail;
}

// The shared gate config discovers this file too. Only the managed WP-18 run registers its cases.
if (managedRun) {
  test.describe.configure({ mode: 'serial' });
  test.describe('WP-18: delegated review of member imports', () => {
    test('approves one submitted list, once and without an activation', async ({
      openAs,
      tenant,
    }) => {
      const { page: staff, screen } = await submit(openAs, syntheticSheet(tenant, 3));
      const page = await openAs('decider', SCREEN);
      await expect(page.getByTestId('member-import-review-page')).toHaveCount(1);
      const emptyHistory = region(page).getByTestId('import-review-history-empty');
      const pendingHistory = region(page).getByTestId('import-review-history-pending');
      await expect(emptyHistory).toBeVisible();
      const before = await committedEffects();
      const detail = await openList(page);
      await detail.getByTestId('import-review-evidence').locator('summary').click();
      await expect(detail.getByRole('row')).toHaveCount(2);
      await expect(page.locator('body')).not.toContainText('example.test');
      await detail.getByTestId('import-review-approve').click();
      const dialog = page.getByTestId('import-review-dialog');
      await expect(dialog.getByTestId('import-review-cancel')).toBeFocused();
      expect(await committedEffects()).toEqual(before);

      const result = region(page).getByTestId('import-review-result-recorded');
      await withHeldAnswer(
        page,
        '**/*',
        route =>
          isFirstPageRead(route.request())
            ? route.fetch().then(response => ({ response, intercept: 'return' as const }))
            : undefined,
        async ({ release, finished }) => {
          await Promise.all([
            page.waitForRequest(isFirstPageRead),
            dialog.getByTestId('import-review-confirm').click(),
          ]);
          await expect(result).toBeVisible();
          await expect(result).toHaveAttribute('data-tone', 'success');
          await expect(pendingHistory).toBeVisible();
          await expect(emptyHistory).toHaveCount(0);
          release();
          await finished;
        }
      );
      await expect(region(page).getByTestId('import-review-history-row')).toHaveCount(1);
      await expect(pendingHistory).toHaveCount(0);
      // The approval writes its one journal event. No membership period, mail or notification follows.
      expect(await committedEffects()).toEqual({
        ...before,
        receipts: before.receipts + 1,
        audits: before.audits + 1,
        revisions: before.revisions + 1,
      });
      await page.reload();
      await expect(region(page).getByTestId('import-review-queue-empty')).toBeVisible();
      await staff.reload();
      await expect(screen.getByTestId('staff-import-history-row')).toHaveCount(1);
      await expect(screen.getByTestId('staff-import-correct')).toHaveCount(0);
    });

    test('returns a list with a reason that only the reviewer sees', async ({ openAs, tenant }) => {
      const { page: staff, screen } = await submit(openAs, syntheticSheet(tenant, 4));
      const page = await openAs('decider', SCREEN);
      const detail = await openList(page);
      await detail.getByTestId('import-review-return').click();
      const dialog = page.getByTestId('import-review-dialog');
      await expect(dialog.getByTestId('import-review-confirm')).toBeDisabled();
      const choice = dialog.locator('label').filter({ has: page.locator('[value="duplicate"]') });
      const reason = (await choice.innerText()).trim();
      expect(reason).not.toBe('');
      await choice.click();
      await dialog.getByTestId('import-review-confirm').click();
      const result = region(page).getByTestId('import-review-result-recorded');
      await expect(result).toHaveAttribute('data-tone', 'warning');
      await expect(result).toContainText(reason);

      await staff.reload();
      await expect(screen.getByTestId('staff-import-correct')).toHaveCount(1);
      await expect(staff.locator('body')).not.toContainText(reason);
      await screen
        .getByTestId('staff-import-history-row')
        .filter({ has: staff.getByTestId('staff-import-correct') })
        .locator('summary')
        .click();
      await screen.getByTestId('staff-import-correct').click();
      await expect(screen.getByTestId('staff-import-cancel-correction')).toBeVisible();
    });

    test('recovers a lost decision by checking the outcome, with no second decision', async ({
      openAs,
      tenant,
    }, info) => {
      await submit(openAs, syntheticSheet(tenant, 5));
      const page = await openAs('decider', SCREEN);
      const detail = await openList(page);
      await detail.getByTestId('import-review-approve').click();
      const dialog = page.getByTestId('import-review-dialog');
      const before = await committedEffects();
      const unknown = region(page).getByTestId('import-review-unknown');
      // Confirming asks for a proof first and then decides: the lost answer is the one that commits.
      await dropWriteAnswer(page, info, 'Record the decision and drop its answer', {
        matches: route => isAction(route.request()),
        committed: async () => (await committedEffects()).receipts !== before.receipts,
        submit: () => dialog.getByTestId('import-review-confirm').click(),
        expectMessage: () => expect(unknown).toBeVisible(),
      });
      const committed = await committedEffects();
      expect(committed).toEqual({
        ...before,
        receipts: before.receipts + 1,
        audits: before.audits + 1,
        revisions: before.revisions + 1,
      });
      await unknown.getByTestId('import-review-check-outcome').click();
      await expect(region(page).getByTestId('import-review-result-recorded')).toBeVisible();
      expect(await committedEffects()).toEqual(committed);
    });

    test('review fits phones, landscape and desktop with full-size targets', async ({
      openAs,
      tenant,
    }) => {
      await submit(openAs, syntheticSheet(tenant, 7));
      const page = await openAs('decider', SCREEN);
      const fits = async (controls = region(page)) => {
        const overflow = await page.evaluate(() => {
          const { scrollWidth, clientWidth } = document.documentElement;
          return scrollWidth - clientWidth;
        });
        expect(overflow).toBeLessThanOrEqual(0);
        for (const control of await controls.getByRole('button').all()) {
          const box = await control.boundingBox();
          expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
          expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
        }
      };
      const sizes = [
        [320, 844],
        [390, 844],
        [844, 390],
        [1440, 900],
      ] as const;
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await expect(queue(page)).toHaveCount(1);
        await fits();
        const detail = await openList(page);
        await fits();
        await detail.getByTestId('import-review-return').click();
        const dialog = page.getByTestId('import-review-dialog');
        await expect(dialog).toBeVisible();
        // It opens with a scale. Its targets have their size once that has ended.
        await dialog.evaluate(node =>
          Promise.all(node.getAnimations({ subtree: true }).map(({ finished }) => finished))
        );
        await fits(dialog);
        await dialog.getByTestId('import-review-cancel').click();
        await expect(detail.getByTestId('import-review-return')).toBeFocused();
        await detail.getByTestId('import-review-back').click();
      }
    });

    for (const actor of ['agent', 'staff'] as const) {
      test(`${actor} cannot open the review screen`, async ({ openAs }) => {
        const page = await openAs(actor, SCREEN);
        // The refusal must not be a bounce to sign-in without a session.
        await expect(page.getByTestId('not-found-page').filter({ visible: true })).toHaveCount(1);
        expect(new URL(page.url()).pathname).toMatch(/\/admin\/import\/review$/u);
        await expect(page.getByTestId('member-import-review-page')).toHaveCount(0);
      });
    }
  });
}
