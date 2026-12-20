import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

const script = new URL('./current-program-contract-audit.mjs', import.meta.url).pathname;

function write(root, repoPath, value) {
  const target = join(root, repoPath);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, value);
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'current-program-contract-'));
  const program = readFileSync(
    new URL('../docs/plans/current-program.md', import.meta.url),
    'utf8'
  );
  const tracker = readFileSync(
    new URL('../docs/plans/current-tracker.md', import.meta.url),
    'utf8'
  );
  const agents = readFileSync(new URL('../AGENTS.md', import.meta.url), 'utf8');
  const programHistory = readFileSync(
    new URL('../docs/plans/history/2026-09-22-current-program-ledger.md', import.meta.url),
    'utf8'
  );
  const trackerHistory = readFileSync(
    new URL('../docs/plans/history/2026-09-22-current-tracker-ledger.md', import.meta.url),
    'utf8'
  );
  const packageJson = {
    scripts: {
      'plan:audit':
        'node scripts/plan-audit.mjs && node scripts/current-program-contract-audit.mjs',
      'plan:audit:legacy': 'node scripts/current-authority-format-audit.mjs',
      'test:delivery-safety': 'node --test scripts/slice-rehearse-review-parity.test.mjs',
      'test:ci:contracts': 'node --test scripts/ci/*.test.mjs',
      'legacy:validate':
        'pnpm plan:audit:legacy && node --test scripts/ci/lean-current-authority-contracts.legacy.mjs && pnpm test:harness-v2',
    },
  };
  write(root, 'AGENTS.md', agents);
  write(root, 'docs/plans/current-program.md', program);
  write(root, 'docs/plans/current-tracker.md', tracker);
  write(root, 'docs/plans/history/2026-09-22-current-program-ledger.md', programHistory);
  write(root, 'docs/plans/history/2026-09-22-current-tracker-ledger.md', trackerHistory);
  write(root, 'package.json', `${JSON.stringify(packageJson, null, 2)}\n`);
  return root;
}

function run(root) {
  return spawnSync(process.execPath, [script, '--root', root], { encoding: 'utf8' });
}

test('accepts concise current authority and archived historical ledgers', () => {
  const result = run(fixture());
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /current program contract audit passed/u);
});

test('rejects a retired Lean block in active authority', () => {
  const root = fixture();
  const programPath = join(root, 'docs/plans/current-program.md');
  writeFileSync(
    programPath,
    `${readFileSync(programPath, 'utf8')}\n\`\`\`json lean-authority\n{}\n\`\`\`\n`
  );
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /embeds retired Lean authority/u);
});

test('rejects a hard-coded framework version in either active authority file', () => {
  const root = fixture();
  const programPath = join(root, 'docs/plans/current-program.md');
  writeFileSync(programPath, `${readFileSync(programPath, 'utf8')}\nReact 19.4 runtime\n`);
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /hard-coded framework version/u);
});

test('rejects a weakened boundary even when the other authority file remains correct', () => {
  const root = fixture();
  const agentsPath = join(root, 'AGENTS.md');
  writeFileSync(
    agentsPath,
    readFileSync(agentsPath, 'utf8').replace(
      'change it only with owner approval',
      'change it when needed'
    )
  );
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /AGENTS\.md: missing read-only proxy authority/u);
});

test('rejects the retired Paddle-only billing boundary in the program', () => {
  const root = fixture();
  const file = join(root, 'docs/plans/current-program.md');
  const port = 'Payments only through the provider-neutral payment port';
  writeFileSync(file, readFileSync(file, 'utf8').replace(port, 'Paddle is the only provider'));
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /current-program\.md: missing provider-neutral payment boundary/u);
});

test('rejects removal of owner-only governance document changes', () => {
  const root = fixture();
  const programPath = join(root, 'docs/plans/current-program.md');
  const program = readFileSync(programPath, 'utf8');
  const withoutGovernanceBoundary = program.replace(
    /^- `README\.md`, `AGENTS\.md` and architecture documents[^\n]*\n(?:[ \t]+[^\n]*\n)*/mu,
    ''
  );
  assert.notEqual(withoutGovernanceBoundary, program, 'governance boundary paragraph not removed');
  writeFileSync(programPath, withoutGovernanceBoundary);
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /missing owner-only governance document changes/u);
});

test('rejects ordinary plan audit coupled to legacy authority reconstruction', () => {
  const root = fixture();
  const packagePath = join(root, 'package.json');
  const packageJson = JSON.parse(readFileSync(packagePath, 'utf8'));
  packageJson.scripts['plan:audit'] += ' && node scripts/current-authority-format-audit.mjs';
  writeFileSync(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /ordinary plan:audit invokes the legacy authority audit/u);
});

test('rejects an incomplete explicit legacy validation lane', () => {
  const root = fixture();
  const packagePath = join(root, 'package.json');
  const packageJson = JSON.parse(readFileSync(packagePath, 'utf8'));
  packageJson.scripts['legacy:validate'] = 'pnpm test:harness-v2';
  writeFileSync(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /explicit legacy validation is incomplete/u);
});

test('rejects ordinary CI contracts coupled to the legacy wrapper', () => {
  const root = fixture();
  const packagePath = join(root, 'package.json');
  const packageJson = JSON.parse(readFileSync(packagePath, 'utf8'));
  packageJson.scripts['test:ci:contracts'] +=
    ' scripts/ci/lean-current-authority-contracts.legacy.mjs';
  writeFileSync(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /ordinary CI contracts invoke the legacy authority wrapper/u);
});

test('rejects two concurrent in-progress objectives', () => {
  const root = fixture();
  const trackerPath = join(root, 'docs/plans/current-tracker.md');
  const tracker = readFileSync(trackerPath, 'utf8');
  const extra = '| `SECOND` | `in_progress` | Codex | second objective | second acceptance |';
  writeFileSync(
    trackerPath,
    tracker.replace('\n\n### Current acceptance', `\n${extra}\n\n### Current acceptance`)
  );
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /more than one item is in progress/u);
});

const identityMutations = [
  [
    'a different owner',
    text => text.replace('Better Auth is the sole identity', 'Supabase Auth is the sole identity'),
  ],
  ['non-exclusive ownership', text => text.replace('the sole identity', 'an identity')],
  [
    'identity without session ownership',
    text => text.replace(/identity(?: and |\/)session/u, 'identity'),
  ],
  [
    'a missing shared-auth boundary',
    text => text.replace('@interdomestik/shared-auth', '@interdomestik/legacy-auth'),
  ],
  [
    'unenforced provider separation',
    text =>
      text.replace(
        'enforced provider-agnostic application boundary',
        'not enforced provider-agnostic application boundary'
      ),
  ],
  [
    'provider-specific coupling',
    text =>
      text.replace(
        'provider-agnostic application boundary',
        'provider-specific application boundary'
      ),
  ],
];

// AGENTS.md states the identity boundary in the words of its rule R-30; the program document keeps its own.
const agentsIdentityMutations = [
  ['a different owner', text => text.replace('Better Auth only', 'Supabase Auth only')],
  ['non-exclusive ownership', text => text.replace('Better Auth only,', 'Better Auth,')],
  [
    'identity without session ownership',
    text => text.replace('Identity and sessions:', 'Identity:'),
  ],
  [
    'a missing shared-auth boundary',
    text => text.replace('@interdomestik/shared-auth', '@interdomestik/legacy-auth'),
  ],
  [
    'unenforced provider separation',
    text =>
      text.replace(
        'provider clients and types stay in adapters',
        'provider clients and types should stay in adapters'
      ),
  ],
  [
    'provider-specific coupling',
    text =>
      text.replace(
        'provider clients and types stay in adapters',
        'provider clients and types are used where needed'
      ),
  ],
];
const authBypassMutations = {
  'AGENTS.md': text => text.replace('Never bypass authentication', 'Bypass authentication'),
  'docs/plans/current-program.md': text => text.replace('never be bypassed', 'be bypassed'),
};

for (const [repoPath, mutations] of [
  ['AGENTS.md', agentsIdentityMutations],
  ['docs/plans/current-program.md', identityMutations],
]) {
  for (const [label, mutate] of mutations) {
    test(`rejects ${label} in ${repoPath} independently`, () => {
      const root = fixture();
      const target = join(root, repoPath);
      const original = readFileSync(target, 'utf8');
      const altered = mutate(original);
      assert.notEqual(altered, original, 'fixture mutation must change the authority');
      writeFileSync(target, altered);
      const result = run(root);
      assert.equal(result.status, 1);
      assert.ok(
        result.stderr.includes(`${repoPath}: missing identity ownership and provider boundary`)
      );
    });
  }

  test(`rejects authentication bypass in ${repoPath} independently`, () => {
    const root = fixture();
    const target = join(root, repoPath);
    const original = readFileSync(target, 'utf8');
    const altered = authBypassMutations[repoPath](original);
    assert.notEqual(altered, original, 'fixture mutation must change the authority');
    writeFileSync(target, altered);
    const result = run(root);
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(`${repoPath}: missing no auth bypass`));
  });
}

// The two boundaries of the old AGENTS.md that have no mutation above: row-level security among the mandatory
// protections (R-35) and README.md among the files that need the owner's approval (R-04, tier T6).
for (const [label, from, to, boundary] of [
  [
    'mandatory row-level security',
    'a tenant, row-level-security (RLS), document',
    'a document',
    'mandatory tenant/RLS boundary',
  ],
  [
    'README.md under owner approval',
    'rulesets, `README.md`, instruction',
    'rulesets, instruction',
    'owner-only governance document changes',
  ],
]) {
  test(`rejects AGENTS.md without ${label}`, () => {
    const root = fixture();
    const target = join(root, 'AGENTS.md');
    const original = readFileSync(target, 'utf8');
    const altered = original.replace(from, to);
    assert.notEqual(altered, original, 'fixture mutation must change the authority');
    writeFileSync(target, altered);
    const result = run(root);
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(`AGENTS.md: missing ${boundary}`));
  });
}
