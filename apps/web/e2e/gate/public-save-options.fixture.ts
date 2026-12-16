import { expect, type Locator } from '@playwright/test';

/**
 * Wait for the real recovery state instead of the first visible entry. While the browser copy is
 * still being read, or an offer owns the page, the entry sits inside an inert container and no
 * action is allowed. An offer is settled once it stops reporting busy; otherwise the page is
 * settled once the save container is no longer inert.
 */
export async function settleRecovery(flow: Locator): Promise<'offer' | 'ready'> {
  const offer = flow.getByTestId('anonymous-draft-recovery-offer');
  const locked = flow.locator('[data-testid="free-start-recovery-secure-actions"][inert]');
  // One poll over the combined condition, so a visible offer that settles late costs only its delay.
  let settled: 'offer' | 'ready' | null = null;
  await expect
    .poll(async () => {
      if (await offer.isVisible()) {
        settled = (await offer.getAttribute('aria-busy')) === 'false' ? 'offer' : null;
      } else {
        settled = (await locked.count()) === 0 ? 'ready' : null;
      }
      return settled;
    })
    .not.toBeNull();
  return settled as unknown as 'offer' | 'ready';
}

/** A known browser draft locks the editor and save actions until the person chooses. */
export async function expectRecoveryLocked(flow: Locator) {
  await expect(flow.getByTestId('anonymous-draft-recovery-offer')).toBeVisible();
  await expect(flow.getByTestId('free-start-recovery-editor')).toHaveAttribute('inert', '');
  await expect(flow.getByTestId('free-start-recovery-secure-actions')).toHaveAttribute('inert', '');
}

/** Reveal options without consenting to storage or starting a save. Recovery offers own the page. */
export async function openSaveArea(flow: Locator) {
  const offer = flow.getByTestId('anonymous-draft-recovery-offer');
  const opener = flow.getByTestId('free-start-save-entry-open');
  const manager = flow.getByTestId('free-start-save-entry-manage');
  const band = flow.getByTestId('free-start-secure-save-band');
  await expect(offer.or(opener).or(manager).or(band).first()).toBeVisible();
  if ((await settleRecovery(flow)) === 'offer') return;
  // Hydration can replace the entry between attempts. Opening it still has to reveal the band.
  await expect(async () => {
    const entry = (await opener.isVisible()) ? opener : manager;
    if (!(await band.isVisible())) await entry.click();
    await expect(band).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
}

/** Reveal device-specific facts; the separate enable button remains the consent boundary. */
export async function openDeviceDetails(flow: Locator) {
  const opener = flow.getByTestId('browser-recovery-details-open');
  await expect(opener).toBeVisible();
  if ((await opener.getAttribute('aria-expanded')) !== 'true') await opener.click();
  await expect(flow.getByTestId('browser-recovery-enable')).toBeVisible();
}
