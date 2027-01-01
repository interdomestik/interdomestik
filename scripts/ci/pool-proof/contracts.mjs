import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectSelection } from './provenance.mjs';
import { root } from './observer.mjs';
import { overlaps } from './overlaps.mjs';

const read = (base, path) => readFileSync(join(base, path), 'utf8');
export function requiredSelectors(base = root) {
  const files = [];
  for (const name of ['database', 'domain-claims', 'domain-membership-billing', 'domain-users']) {
    const dir = 'packages/' + name;
    const value = JSON.parse(read(base, dir + '/package.json')).scripts['test:rls'];
    for (const part of value.split(' && ')) {
      if (!part.includes('node ../../scripts/ci/pool-proof/run.mjs '))
        throw new Error('pool-proof: missing supervisor ' + name);
      const batch = part.split(' ').filter(path => path.endsWith('.test.ts'));
      if (!batch.length) throw new Error('pool-proof: no selectors ' + name);
      files.push(...batch.map(path => dir + '/' + path));
    }
  }
  const staff = staffFiles(base);
  if (staff.length !== 11) throw new Error('pool-proof: expected eleven staff files');
  files.push(...staff);
  if (new Set(files).size !== files.length) throw new Error('pool-proof: duplicate selection');
  return files;
}

export function staffFiles(base = root) {
  return [
    ...read(base, 'scripts/run-staff-detail-rls.mjs').matchAll(
      /^[ \t]*'(src\/[^'\r\n]+\.test\.tsx?)',[ \t]*$/gmu
    ),
  ].map(m => 'apps/web/' + m[1]);
}

export function checkSources(base = root) {
  const files = requiredSelectors(base);
  const pilot = [
    ...read(base, 'scripts/ci/db-lanes/inventory.mjs').matchAll(
      /'(apps\/web\/src\/[^']+\.contract\.test\.ts)'/gu
    ),
  ].map(m => m[1]);
  files.push(
    ...pilot,
    'packages/database/test/vehicle-transition-evidence-command.test-support.ts'
  );
  const { errors, application, denials, controls } = inspectSelection(files, base);
  for (const required of [
    'k1-role-writer.rls.test.ts',
    'office-registration-boundaries.rls.test.ts',
  ]) {
    if (!files.includes('packages/database/test/' + required))
      errors.push('missing control selector ' + required);
  }
  const ids = new Set();
  for (const [file, [id]] of Object.entries(overlaps)) {
    if (!files.includes(file) || ids.has(id)) errors.push('stale or duplicate overlap ' + file);
    ids.add(id);
  }
  const expected = [
    ['package.json', /REQUIRE_RLS_INTEGRATION=1 REQUIRE_RLS_POOL_OF_ONE=1 REQUIRE_RLS_COVERAGE=1/u],
    [
      '.github/workflows/ci.yml',
      /name: RLS Integration Test[^]*?REQUIRE_RLS_POOL_OF_ONE: '1'\s+REQUIRE_RLS_INTEGRATION: '1'/u,
    ],
    ['scripts/run-staff-detail-rls.mjs', /await execute\([^]*REQUIRE_RLS_POOL_OF_ONE: '1'/u],
    [
      'scripts/e2e-webserver.sh',
      /exec node "\x24\{ROOT_DIR\}\/scripts\/ci\/pool-proof\/server.mjs" "\x24\{STANDALONE_SERVER\}"/u,
    ],
    [
      'scripts/ci/pool-proof/server.mjs',
      /spawn\(process.execPath,\s*\[\.\.\.proof.args,\s*path\],\s*\{\s*env:\s*proof.env,/u,
    ],
    ['scripts/ci/pool-proof/run.mjs', /proof\.accept\(analysis\.application\)/u],
    [
      'scripts/ci/pool-proof/supervisor.mjs',
      /REQUIRE_RLS_POOL_OF_ONE:\s*'1',\s*REQUIRE_RLS_INTEGRATION:\s*'1'/u,
    ],
    ['apps/web/playwright.config.ts', /command: .*restrictedServerPrefix.*WEB_SERVER_SCRIPT/u],
  ];
  for (const [path, pattern] of expected)
    if (!pattern.test(read(base, path))) errors.push('missing proof launch ' + path);
  return { files, application, errors, denials, controls };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { files, application, errors, denials, controls } = checkSources();
  console.log('pool-proof:', controls.length, 'fixture controls without transaction credit');
  for (const denial of denials) console.log('pool-proof: no-context denial only', denial);
  console.log(
    'pool-proof',
    files.length,
    'selectors and explicit targets',
    application.size,
    'application realms'
  );
  if (errors.length) throw new Error(errors.join('\n'));
}
