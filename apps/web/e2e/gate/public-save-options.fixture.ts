import { expect, type Locator } from '@playwright/test';

/** Reveal options without consenting to storage or starting a save. Recovery offers own the page. */
export async function openSaveArea(flow: Locator) {
  const offer = flow.getByTestId('anonymous-draft-recovery-offer');
  const opener = flow.getByTestId('free-start-save-entry-open');
  const manager = flow.getByTestId('free-start-save-entry-manage');
  const band = flow.getByTestId('free-start-secure-save-band');
  const entry = opener.or(manager).filter({ visible: true }).first();
  const revealed = offer.or(band).filter({ visible: true }).first();
  await expect(entry.or(revealed).first()).toBeVisible();
  // Hydration can replace the disclosure control while the band is still closed.
  await expect(async () => {
    if (!(await revealed.isVisible())) await entry.click();
    await expect(revealed).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
}

/** Reveal device-specific facts; the separate enable button remains the consent boundary. */
export async function openDeviceDetails(flow: Locator) {
  const opener = flow.getByTestId('browser-recovery-details-open');
  await expect(opener).toBeVisible();
  if ((await opener.getAttribute('aria-expanded')) !== 'true') await opener.click();
  await expect(flow.getByTestId('browser-recovery-enable')).toBeVisible();
}
