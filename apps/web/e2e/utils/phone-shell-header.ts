import { expect, type Page } from '@playwright/test';

export async function expectPhoneShellHeader(page: Page): Promise<void> {
  const header = page.getByTestId('role-shell').locator('[data-role-shell-header]');
  const indicator = header.getByTestId('portal-surface-indicator');
  await expect(indicator).toBeVisible();
  await expect(indicator).toHaveText(/\S/);
  await expect(indicator).toHaveCSS('position', 'static');
  await expect(header.getByTestId('notification-center-trigger')).toBeVisible();
  await expect(header.getByTestId('user-nav')).toBeVisible();
  await expect
    .poll(() =>
      indicator.evaluate(label => {
        const bounds = label.getBoundingClientRect();
        const controls = Array.from(label.parentElement!.querySelectorAll('button'))
          .map(button => button.getBoundingClientRect())
          .filter(button => button.width > 0 && button.height > 0);
        return (
          bounds.width > 24 &&
          bounds.left >= 0 &&
          bounds.right <= window.innerWidth &&
          controls.every(
            button =>
              button.left >= 0 &&
              button.right <= window.innerWidth &&
              button.top <= bounds.top &&
              button.bottom >= bounds.bottom &&
              (button.right <= bounds.left || button.left >= bounds.right)
          )
        );
      })
    )
    .toBe(true);
}

export async function expectPhoneTabBarClearsConsentBanner(page: Page): Promise<void> {
  const banner = page.getByTestId('cookie-consent-banner');
  const firstTab = page.getByTestId('role-shell-bottom-nav').getByRole('link').first();
  await expect(banner).toBeVisible();
  await expect
    .poll(async () => {
      const [tab, consent] = await Promise.all([firstTab.boundingBox(), banner.boundingBox()]);
      return tab !== null && consent !== null && tab.y + tab.height <= consent.y;
    })
    .toBe(true);
  await firstTab.click({ trial: true });
}

export async function expectPhoneTabBarAtBottomAfterDismiss(page: Page): Promise<void> {
  await expect(page.getByTestId('cookie-consent-banner')).toBeHidden();
  await expect(page.getByTestId('role-shell-bottom-nav')).toHaveCSS('bottom', '0px');
}
