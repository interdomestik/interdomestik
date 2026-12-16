import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const web = new URL('../../apps/web/', import.meta.url);
function load(name) {
  const { require: loadTs } = createRequire(import.meta.url)('tsx/cjs/api');
  return loadTs(fileURLToPath(new URL('e2e/door-7b-hosted/' + name + '.ts', web)), import.meta.url);
}

function ready() {
  const { hosted, requireProof } = load('hosted-origin');
  const { plan } = hosted();
  const root = new URL('../../', import.meta.url);
  const changes = execFileSync(
    'git',
    [
      'status',
      '--porcelain',
      '--untracked-files=all',
      '--',
      'apps/web/e2e/door-7b-hosted',
      'apps/web/playwright.door-7b-hosted.config.ts',
      'scripts/ci/door-7b-hosted.mjs',
    ],
    { cwd: root }
  );
  requireProof(changes.length === 0);
  requireProof(!existsSync(join(process.env.PW_7B_RELEASE_DIR, 'browser.json')));
  for (const actor of Object.keys(plan.accounts))
    requireProof(process.env[`PW_7B_${actor}_PASSWORD`]);
}

try {
  const mode = process.argv[2];
  if (process.argv.length !== 3 || !['run', 'verify'].includes(mode)) throw new Error();
  // Stay dormant before even loading the TypeScript runner.
  if (
    process.env.PW_DOOR_7B_HOSTED !== '1' ||
    process.env.PW_EXTERNAL_SERVER !== '1' ||
    !process.env.PW_7B_APPROVAL_SHA256
  )
    throw new Error();
  if (mode === 'verify') {
    const { verifyOwnerEvidence } = load('correlate');
    verifyOwnerEvidence();
    console.log(
      'Hosted document evidence correlated. Other journeys and owner release remain separate.'
    );
  } else {
    ready();
    const cli = createRequire(web).resolve('@playwright/test/cli');
    const result = spawnSync(
      process.execPath,
      [cli, 'test', '--config=playwright.door-7b-hosted.config.ts'],
      { cwd: fileURLToPath(web), stdio: 'ignore' }
    );
    if (result.status !== 0) throw new Error();
    console.log('Hosted document browser checks complete. Owner evidence pending.');
  }
} catch {
  console.error('Hosted 7b refused or incomplete');
  process.exitCode = 1;
}
