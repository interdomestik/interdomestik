import type { Page } from '@playwright/test';
import { region } from './staff-member-import-refusal.fixture';
import { syntheticSheet } from './wp18-member-import.fixture';

export const SCREEN = '/staff/import';

export async function check(page: Page, sheet: ReturnType<typeof syntheticSheet>) {
  await region(page).locator('input[type="file"]').setInputFiles(sheet);
  await region(page).getByTestId('staff-import-check').click();
}

export async function confirm(page: Page) {
  await region(page).getByRole('checkbox').check();
  await region(page).getByTestId('staff-import-submit').click();
}
