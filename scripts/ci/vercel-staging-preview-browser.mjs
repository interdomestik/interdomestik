import { createRequire } from 'node:module';
import { assertPreviewAttestation } from './vercel-staging-preview-bootstrap.mjs';
import { identifyPreview } from './vercel-staging-preview-provider.mjs';

const ATTESTATION = '/.well-known/interdomestik-release-attestation.json';
const HEALTH = '/api/health';
const require = createRequire(new URL('../../apps/web/package.json', import.meta.url));

async function previewBrowser(candidate, env) {
  const { id, host } = await identifyPreview(candidate, env);
  const { chromium } = require('@playwright/test');
  const browser = await chromium.launch();
  try {
    const origin = `https://${host}`;
    const context = await browser.newContext({ serviceWorkers: 'block' });
    await context.route('**/*', async route => {
      const request = route.request();
      if (
        request.method() !== 'GET' ||
        ![origin + HEALTH, origin + ATTESTATION].includes(request.url())
      ) {
        await route.abort();
        return;
      }
      // Playwright continue headers also apply to redirects. A no-redirect fetch keeps the secret on this URL.
      const response = await route.fetch({
        headers: { 'x-vercel-protection-bypass': env.VERCEL_AUTOMATION_BYPASS_SECRET },
        maxRedirects: 0,
      });
      if (response.status() !== 200) {
        await route.abort();
        return;
      }
      await route.fulfill({ response });
    });
    const page = await context.newPage();
    const health = await page.goto(origin + HEALTH);
    if (health?.status() !== 200 || page.url() !== origin + HEALTH)
      throw new Error('staging-preview-browser-health-response-refused');
    const healthData = await health.json();
    if (healthData?.status !== 'healthy' || healthData.build?.commitSha !== env.GITHUB_SHA)
      throw new Error('staging-preview-browser-health-identity-refused');
    const attestation = await page.goto(origin + ATTESTATION);
    if (attestation?.status() !== 200 || page.url() !== origin + ATTESTATION)
      throw new Error('staging-preview-browser-attestation-response-refused');
    assertPreviewAttestation(await attestation.json(), env);
    console.log(
      JSON.stringify({
        stagingPreviewE2E: 'passed',
        ordinaryStagingP0: 'not-run',
        deploymentId: id,
        sha: env.GITHUB_SHA,
      })
    );
  } finally {
    await browser.close();
  }
}

await previewBrowser(process.argv[2], process.env).catch(() => {
  console.error('staging-preview-browser-failed');
  process.exitCode = 1;
});
