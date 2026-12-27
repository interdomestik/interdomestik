import type { Locator } from '@playwright/test';
import { expect } from '../fixtures/auth.fixture';

export async function expectGeometricallyUncovered(control: Locator): Promise<void> {
  await control.scrollIntoViewIfNeeded();
  await expect(control).toBeVisible();
  await expect
    .poll(() =>
      control.evaluate(element => {
        const box = element.getBoundingClientRect();
        if (
          box.left < 0 ||
          box.top < 0 ||
          box.right > window.innerWidth ||
          box.bottom > window.innerHeight
        ) {
          return false;
        }
        const shellParts = document.querySelectorAll(
          '[data-role-shell-header], [data-role-shell-bottom-navigation]'
        );
        for (const part of shellParts) {
          const shell = part.getBoundingClientRect();
          if (
            box.left < shell.right &&
            box.right > shell.left &&
            box.top < shell.bottom &&
            box.bottom > shell.top
          ) {
            return false;
          }
        }
        return true;
      })
    )
    .toBe(true);
}
