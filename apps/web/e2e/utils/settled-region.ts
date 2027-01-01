import { expect, type Page } from '@playwright/test';

export function visibleInShell(page: Page, testId: string) {
  return page
    .getByTestId('role-shell')
    .filter({ visible: true })
    .getByTestId(testId)
    .filter({ visible: true });
}

export async function settledRegion(page: Page, testId: string) {
  const region = visibleInShell(page, testId);
  await expect(region).toHaveCount(1);
  return region;
}
