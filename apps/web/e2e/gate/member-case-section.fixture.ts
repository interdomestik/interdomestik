import { expect, type Locator, type Page } from '@playwright/test';

export async function openMemberCaseSection(page: Page, selector: string): Promise<void> {
  const content = page.getByTestId('member-claim-detail-page').filter({ visible: true });
  const section = content.locator('details').filter({ has: page.locator(selector) });
  await expect(section).toHaveCount(1);
  if ((await section.getAttribute('open')) === null) {
    await section.locator(':scope > summary').click();
  }
  await expect(section).toHaveAttribute('open', '');
}

export async function visibleMemberCaseWords(
  region: Locator,
  firstScreen = false
): Promise<number> {
  return region.evaluate((element, firstScreen) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let count = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (
        !parent ||
        parent.closest('.sr-only') ||
        !parent.checkVisibility({ visibilityProperty: true })
      )
        continue;
      if (parent.closest('details:not([open])') && !parent.closest('summary')) continue;
      for (const word of node.textContent?.matchAll(/[\p{L}\p{N}][^\s]*/gu) ?? []) {
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        const box = range.getBoundingClientRect();
        if (box.width > 1 && (!firstScreen || (box.top >= 0 && box.bottom <= window.innerHeight)))
          count++;
      }
    }
    return count;
  }, firstScreen);
}
