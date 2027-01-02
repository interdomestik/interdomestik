import type { Request } from '@playwright/test';
import { staffImportAccessCases } from './staff-member-import-access.cases';
import { SCREEN } from './staff-member-import-check.fixture';
import { staffImportNineCases } from './staff-member-import-nine.cases';
import { staffImportRecoveryCases } from './staff-member-import-recovery.cases';
import { isAction, region } from './staff-member-import-refusal.fixture';
import { staffImportV1Cases } from './staff-member-import-v1.cases';
import {
  committedEffects,
  expect,
  managedRun,
  syntheticSheet,
  test,
  withRefusedSessionReads,
} from './wp18-member-import.fixture';

// The shared gate config discovers this file too. Only the managed WP-18 run registers its cases.
if (managedRun) {
  test.describe.configure({ mode: 'serial' });
  test.describe('WP-18: assigned staff member import', () => {
    staffImportV1Cases();
    staffImportNineCases();
    staffImportRecoveryCases();
    staffImportAccessCases();

    test('refuses visibly while the session read is unavailable', async ({ openAs, tenant }) => {
      const page = await openAs('staff', SCREEN);
      const screen = region(page);
      const sheet = syntheticSheet(tenant, 2);
      const checkButton = screen.getByTestId('staff-import-check');
      const notice = screen.getByTestId('staff-import-account-notice');
      await screen.locator('input[type="file"]').setInputFiles(sheet);
      const before = await committedEffects();
      const requests: Request[] = [];
      page.on('request', request => requests.push(request));
      await withRefusedSessionReads(async () => {
        await checkButton.click();
        await expect(notice).toBeVisible();
        const message = await notice.innerText();
        await expect(page.getByRole('status').filter({ hasText: message })).toHaveCount(1);
        await expect(notice.getByRole('button')).toHaveCount(0);
        await expect(checkButton).toBeEnabled();
        await expect(
          screen.getByTestId('staff-import-chosen-file').filter({ hasText: sheet.name })
        ).toBeVisible();
        await expect(page.getByTestId('staff-import-eligible')).toHaveCount(0);
        expect(await committedEffects()).toEqual(before);
        expect(requests.filter(isAction)).toHaveLength(0);
      });
      await checkButton.click();
      await expect(screen.getByTestId('staff-import-eligible')).toBeVisible();
      await expect(notice).toHaveCount(0);
      expect(await committedEffects()).toEqual(before);
      expect(requests.filter(isAction)).toHaveLength(1);
    });
  });
}
