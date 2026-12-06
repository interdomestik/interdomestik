import { expect, test } from '@playwright/test';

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
