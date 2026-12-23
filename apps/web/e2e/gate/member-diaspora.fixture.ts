import { expect, type Page } from '@playwright/test';

// React can keep a hidden server copy of the form for a moment. Choose in the reachable form at once,
// then require that the copy goes away and the choice survives.
export async function chooseCorridor(page: Page) {
  const origin = page.getByRole('combobox', { name: 'Origin', exact: true });
  const destination = page.getByRole('combobox', { name: 'Destination', exact: true });
  await origin.selectOption('DE');
  await destination.selectOption('IT');
  await expect(page.getByLabel('Origin', { exact: true })).toHaveCount(1);
  await expect(page.getByLabel('Destination', { exact: true })).toHaveCount(1);
  await expect(origin).toHaveValue('DE');
  await expect(destination).toHaveValue('IT');
}
