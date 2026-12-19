import { expect, test, type Page } from '@playwright/test';
import { clickPrivateDoorLink, withPrivateCredentialStep } from './private-credential.fixture';

const origin = 'http://interdomestik.localhost:3827';
const canaryPath = '/__door_7b_credential_canary';

async function installSyntheticDoor(page: Page) {
  await page.route(
    url => url.origin === origin && url.pathname.startsWith(canaryPath),
    route =>
      route.fulfill({
        contentType: 'text/html',
        body: '<label>Password <input type="password"></label><label>Confirm <input type="text"></label>',
      })
  );
  await page.goto(new URL(canaryPath, origin).href);
}

test('forced credential failure', async ({ page }) => {
  // These generated sentinels are never sent to an app or service.
  const password = process.env.PW_DOOR_7B_WITNESS_PASSWORD;
  const token = process.env.PW_DOOR_7B_WITNESS_TOKEN;
  if (!password || !token) throw new Error('Missing the isolated credential sentinel pair');
  await installSyntheticDoor(page);

  await withPrivateCredentialStep(page, async () => {
    await clickPrivateDoorLink(page, origin, `${canaryPath}/reset?token=${token}`);
    await expect.poll(() => new URL(page.url()).searchParams.get('token') === token).toBe(true);
    await page.getByLabel('Password').fill(password);
    await page.getByLabel('Confirm').fill(password);
    const sentinelsPresent = await page.evaluate(
      ({ password, token }) =>
        new URL(window.location.href).searchParams.get('token') === token &&
        Array.from(document.querySelectorAll('input')).every(input => input.value === password),
      { password, token }
    );
    if (!sentinelsPresent) return;
    process.stdout.write('P2_RESET_CREDENTIAL_CANARIES_PRESENT\n');
    throw new Error('Intentional failure after placing canaries in the location and form');
  });
});

test('forced tracking credential failure', async ({ page }) => {
  const token = process.env.PW_DOOR_7B_WITNESS_TRACKING_TOKEN;
  if (!token) throw new Error('Missing the isolated tracking credential sentinel');
  await installSyntheticDoor(page);

  await withPrivateCredentialStep(page, async () => {
    const path = `${canaryPath}/tracking/${token}`;
    const expectedUrl = new URL(path, origin).href;
    const [reply] = await Promise.all([
      page.waitForResponse(response => response.url() === expectedUrl),
      clickPrivateDoorLink(page, origin, path),
    ]);
    expect(reply.status()).toBe(200);
    await expect.poll(() => page.url() === expectedUrl).toBe(true);
    process.stdout.write('P2_TRACKING_CREDENTIAL_CANARY_PRESENT\n');
    throw new Error('Intentional failure with the tracking canary in the browser location');
  });
});
