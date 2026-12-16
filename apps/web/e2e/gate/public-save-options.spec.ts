import { expect, test, type Locator } from '@playwright/test';

import { openSaveArea } from './public-save-options.fixture';

test('finds the current disclosure control when the save entry changes', async ({ page }) => {
  await page.setContent(`
    <main data-testid="save-flow">
      <button data-testid="free-start-save-entry-manage">Manage drafts</button>
    </main>
    <script>
      const flow = document.querySelector('main');
      flow.querySelector('button').addEventListener('click', () => {
        flow.innerHTML = '<button data-testid="free-start-save-entry-open">Save</button>';
        flow.querySelector('button').addEventListener('click', () => {
          flow.innerHTML = '<section data-testid="free-start-secure-save-band">Save options</section>';
        });
      });
    </script>
  `);
  const flow = page.getByTestId('save-flow');

  await openSaveArea(flow);

  await expect(flow.getByTestId('free-start-secure-save-band')).toBeVisible();
});

const LOAD_DELAY_MS = 400;

test('waits for a late recovery offer without activating the save entry', async ({ page }) => {
  await page.setContent(`
    <main data-testid="save-flow">
      <div data-testid="free-start-recovery-secure-actions" inert>
        <button data-testid="free-start-save-entry-open">Save</button>
      </div>
    </main>
    <script>
      window.entryClicks = 0;
      document.querySelector('button').addEventListener('click', () => { window.entryClicks += 1; });
      setTimeout(() => {
        const offer = document.createElement('section');
        offer.dataset.testid = 'anonymous-draft-recovery-offer';
        offer.setAttribute('aria-busy', 'true');
        offer.style.cssText = 'display:block;min-height:40px;padding:8px';
        offer.textContent = 'Continue with these notes?';
        document.querySelector('main').append(offer);
        setTimeout(() => offer.setAttribute('aria-busy', 'false'), ${LOAD_DELAY_MS});
      }, ${LOAD_DELAY_MS});
    </script>
  `);
  const flow = page.getByTestId('save-flow');

  await openSaveArea(flow);

  await expect(flow.getByTestId('anonymous-draft-recovery-offer')).toHaveAttribute(
    'aria-busy',
    'false'
  );
  expect(
    await page.evaluate(() => (window as unknown as { entryClicks: number }).entryClicks)
  ).toBe(0);
  await expectRecoveryLockedProbe(flow);
});

test('opens the save entry only after an empty browser copy finishes loading', async ({ page }) => {
  await page.setContent(`
    <main data-testid="save-flow">
      <div data-testid="free-start-recovery-secure-actions" inert>
        <button data-testid="free-start-save-entry-open">Save</button>
      </div>
    </main>
    <script>
      window.clicksWhileLocked = 0;
      const actions = document.querySelector('[data-testid="free-start-recovery-secure-actions"]');
      actions.querySelector('button').addEventListener('click', () => {
        if (actions.hasAttribute('inert')) window.clicksWhileLocked += 1;
        document.querySelector('main').innerHTML = '<section data-testid="free-start-secure-save-band">Save options</section>';
      });
      setTimeout(() => actions.removeAttribute('inert'), ${LOAD_DELAY_MS});
    </script>
  `);
  const flow = page.getByTestId('save-flow');

  await openSaveArea(flow);

  await expect(flow.getByTestId('free-start-secure-save-band')).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as unknown as { clicksWhileLocked: number }).clicksWhileLocked
    )
  ).toBe(0);
});

/** The probe page has no editor; the shared lock check only needs the offer to be visible. */
async function expectRecoveryLockedProbe(flow: Locator) {
  await expect(flow.getByTestId('anonymous-draft-recovery-offer')).toBeVisible();
  await expect(flow.getByTestId('free-start-recovery-secure-actions')).toHaveAttribute('inert', '');
}
