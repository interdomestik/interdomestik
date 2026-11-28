import type { Page } from '@playwright/test';

export const PRIVATE_CREDENTIAL_FAILURE = 'The private credential browser step did not complete';

export async function withPrivateCredentialStep(page: Page, step: () => Promise<void>) {
  try {
    await step();
  } catch {
    // Remove the sensitive page before Playwright begins failure reporting.
    await page.close().catch(() => undefined);
    throw new Error(PRIVATE_CREDENTIAL_FAILURE);
  }
}

export async function clickPrivateDoorLink(page: Page, origin: string, path: string) {
  if (
    !path.startsWith('/') ||
    new URL(path, origin).origin !== origin ||
    new URL(page.url()).origin !== origin
  ) {
    throw new Error('Expected a credential link on the configured neutral door');
  }
  await page.evaluate(path => {
    const link = document.createElement('a');
    link.href = path;
    document.body.append(link);
    link.click();
  }, path);
}
