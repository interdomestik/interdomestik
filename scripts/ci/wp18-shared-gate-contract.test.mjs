import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const WEB_DIR = fileURLToPath(new URL('../../apps/web/', import.meta.url));

test('the shared gate config registers no managed case', () => {
  const cli = path.join(WEB_DIR, 'node_modules/@playwright/test/cli.js');
  const managed = ['staff-member-import', 'admin-member-import-review'];
  const specs = [...managed, 'admin-member-import-preview'];
  const run = spawnSync(
    process.execPath,
    [
      cli,
      'test',
      '--list',
      '--project=gate-ks-sq',
      ...specs.map(name => `e2e/gate/${name}.spec.ts`),
    ],
    {
      cwd: WEB_DIR,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, PW_EXTERNAL_SERVER: '1' },
      encoding: 'utf8',
    }
  );
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /admin-member-import-preview/u);
  for (const name of managed) assert.ok(!run.stdout.includes(name), name);
});
