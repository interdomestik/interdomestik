import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const webPath = fileURLToPath(new URL('../..', import.meta.url));

async function assertArtifactsClean(dir, secretValues) {
  let errorContextsChecked = 0;
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    assert.doesNotMatch(entry.name, /\.(?:zip|png|webm)$/u);
    const bytes = await readFile(join(entry.parentPath, entry.name));
    if (entry.name === 'error-context.md') {
      assert.ok(bytes.includes('The private credential browser step did not complete'));
      assert.ok(!bytes.includes('# Page snapshot'), 'failure context contains a browser snapshot');
      errorContextsChecked += 1;
    }
    for (const secret of secretValues) {
      assert.ok(!bytes.includes(secret), 'credential sentinel appeared in a test artifact');
    }
  }
  assert.equal(errorContextsChecked, 2, 'expected real reset and tracking error-context artifacts');
}

test('Playwright failure reports and artifacts omit reset and tracking credentials', async () => {
  const out = await mkdtemp(join(tmpdir(), 'door-7b-credential-artifact-'));
  try {
    const reportPath = join(out, 'report.json');
    const password = `synthetic-password-${randomUUID()}`;
    const token = `synthetic-reset-token-${randomUUID()}`;
    const trackingToken = `synthetic-tracking-token-${randomUUID()}`;
    const sentinels = [password, token, trackingToken];
    const result = spawnSync(
      process.execPath,
      [
        require.resolve('@playwright/test/cli'),
        'test',
        '--config=playwright.door-7b.config.ts',
        '--project=door-7b',
        '--reporter=json',
        `--output=${join(out, 'artifacts')}`,
      ],
      {
        cwd: webPath,
        encoding: 'utf8',
        timeout: 60_000,
        env: {
          ...process.env,
          PLAYWRIGHT_JSON_OUTPUT_FILE: reportPath,
          NEUTRAL_DOOR_HOST: 'interdomestik.localhost:3827',
          PW_DOOR_7B: '1',
          PW_DOOR_7B_ORIGIN: 'http://interdomestik.localhost:3827',
          PW_DOOR_7B_CREDENTIAL_WITNESS: '1',
          PW_DOOR_7B_WITNESS_PASSWORD: password,
          PW_DOOR_7B_WITNESS_TOKEN: token,
          PW_DOOR_7B_WITNESS_TRACKING_TOKEN: trackingToken,
        },
      }
    );
    assert.equal(result.error, undefined);
    assert.equal(result.status, 1, 'expected the deliberate browser failure');
    // Playwright can emit CI Git metadata diagnostics independently of the JSON reporter.
    const reportText = await readFile(reportPath, 'utf8');
    for (const secret of sentinels) {
      assert.ok(!reportText.includes(secret), 'credential sentinel appeared in the report');
      assert.ok(!result.stdout.includes(secret), 'credential sentinel appeared in stdout');
      assert.ok(!result.stderr.includes(secret), 'credential sentinel appeared in runner output');
    }

    const report = JSON.parse(reportText);
    assert.equal(report.stats.unexpected, 2);
    assert.match(reportText, /P2_RESET_CREDENTIAL_CANARIES_PRESENT/u);
    assert.match(reportText, /P2_TRACKING_CREDENTIAL_CANARY_PRESENT/u);
    assert.match(reportText, /The private credential browser step did not complete/u);
    await assertArtifactsClean(out, sentinels);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});
