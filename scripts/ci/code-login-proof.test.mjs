import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resolveE2eRuntimeUrl } from '../e2e-runtime-role.mjs';
import {
  reserveVerifierCodeLoginPair,
  verifyCodeLoginPair,
} from './code-login-proof-pair-evidence.mjs';
import { parseCodeLoginPair, runCodeLoginPair } from './code-login-proof-pair.mjs';
import { runCodeLoginProof } from './code-login-proof.mjs';

const head = 'a'.repeat(40);
const tree = 'b'.repeat(40);
const origin = 'http://127.0.0.1:4300';
const database = 'postgresql://postgres:synthetic@127.0.0.1:35432/interdomestik_test';
const runtime = resolveE2eRuntimeUrl(database);
const runId = 'fixture';
const appPort = 4300;
const fixtures = {
  open: [
    ['gate/s5-new-account-otp-secure-save.spec.ts', 1],
    ['gate/account-draft-continuity.spec.ts', 11],
  ],
  closed: [
    ['code-login-closed.proof.ts', 2],
    ['gate/account-draft-continuity.spec.ts', 11],
    ['pricing-otp-security.spec.ts', 4],
  ],
  absent: [['code-login-closed.proof.ts', 2]],
};

function setup(t, { policy = true } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'code-login-orchestration-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  if (policy) {
    mkdirSync(path.join(root, 'apps/web/src/lib/auth'), { recursive: true });
    writeFileSync(path.join(root, 'apps/web/src/lib/auth/code-login-admission.ts'), 'synthetic');
  }
  const env = {
    NEXT_PUBLIC_APP_URL: origin,
    BETTER_AUTH_URL: origin,
    DATABASE_URL: database,
    E2E_DATABASE_URL: database,
    DATABASE_URL_RLS: runtime,
    E2E_DATABASE_URL_RLS: runtime,
    E2E_SERVER_DATABASE_URL_RLS: runtime,
    INTERDOMESTIK_CODE_LOGIN_PROOF_RUN: runId,
    E2E_OTP_PROOF_REQUIRED: '1',
    E2E_SMTP_HOST: '127.0.0.1',
    E2E_SMTP_PORT: '31025',
    E2E_MAILPIT_API: 'http://127.0.0.1:38025',
  };
  const lease = {
    run: runId,
    databaseUrl: database,
    appOrigin: origin,
    smtpHost: '127.0.0.1',
    smtpPort: 31025,
    mailpitOrigin: env.E2E_MAILPIT_API,
  };
  const calls = [];
  const options = {
    root,
    env,
    observeLease: () => lease,
    readSource: () => ({ head, tree }),
    assertFree: async port => {
      assert.equal(port, 4300);
    },
    run: async (command, args, options) => {
      const child = options.env;
      calls.push({ command, args, child });
      const report =
        child.INTERDOMESTIK_CODE_LOGIN_OPEN_REPORT ?? child.INTERDOMESTIK_CODE_LOGIN_PROOF_REPORT;
      if (!report) return;
      const mode = child.INTERDOMESTIK_CODE_LOGIN_PROOF_MODE ?? 'open';
      const specs = fixtures[mode].flatMap(([file, count]) =>
        Array.from({ length: count }, (_, id) => ({
          file,
          id: `${file.length}-${id}`,
          tests: [
            {
              projectName: 'gate-ks-sq',
              expectedStatus: 'passed',
              status: 'expected',
              results: [{ status: 'passed' }],
            },
            ...(mode === 'open' && file.includes('account-draft')
              ? [
                  {
                    projectName: 'gate-mk-mk',
                    expectedStatus: 'passed',
                    status: 'expected',
                    results: [{ status: 'passed' }],
                  },
                ]
              : []),
          ],
        }))
      );
      writeFileSync(report, JSON.stringify({ errors: [], suites: [{ specs }] }));
      if (mode !== 'open') {
        writeFileSync(
          path.join(path.dirname(report), 'server.json'),
          JSON.stringify({
            head,
            mode,
            runId: child.INTERDOMESTIK_CODE_LOGIN_PROOF_RUN,
            port: appPort,
            pid: mode === 'closed' ? 101 : 102,
            keyPresent: mode === 'closed',
            ready: true,
            ...(mode === 'closed' ? { keyValue: 'closed' } : { envInputsAbsent: true }),
          })
        );
      }
    },
  };
  return { options, calls };
}

test('open opt-in targets only the approved gate child and binds its actual report', async t => {
  const { options, calls } = setup(t);
  options.env.IDENTITY_CODE_LOGIN = 'open';
  const result = await runCodeLoginProof(['--open-regression', '--', 'pnpm', 'e2e:gate'], options);
  t.after(() => rmSync(result.directory, { recursive: true, force: true }));
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args, ['e2e:gate']);
  assert.equal(calls[0].child.IDENTITY_CODE_LOGIN, 'open');
  assert.equal(calls[0].child.E2E_DATABASE_URL, database);
  assert.equal(calls[0].child.PW_REUSE_SERVER, '0');
  assert.equal(calls[0].child.INTERDOMESTIK_CODE_LOGIN_DISPOSABLE_ONLY, '1');
  assert.equal(calls[0].child.INTERDOMESTIK_TASK_OWNS_PORT, '0');
  assert.equal(result.proofs[0].s5Owner.project, 'gate-ks-sq');
});

test('the direct nightly gate prepares private state and shares one ephemeral auth secret', async t => {
  const { options, calls } = setup(t);
  options.env.IDENTITY_CODE_LOGIN = 'open';
  const args = [
    '--open-regression',
    '--',
    'pnpm',
    '--filter',
    '@interdomestik/web',
    'run',
    'e2e:gate',
  ];
  const result = await runCodeLoginProof(args, options);
  t.after(() => rmSync(result.directory, { recursive: true, force: true }));
  assert.equal(calls.length, 3);
  const [prepare, state, gate] = calls;
  assert.deepEqual(prepare.args, ['scripts/m4-gatekeeper.sh']);
  assert.deepEqual(state.args, ['scripts/run-e2e-lane.mjs', 'state']);
  assert.equal(gate.args.at(-1), '--config=playwright.code-login-proof.config.ts');
  assert.equal(state.child.INTERDOMESTIK_CODE_LOGIN_PROOF_SETUP, '1');
  assert.equal(state.child.INTERDOMESTIK_CODE_LOGIN_OPEN_REPORT, undefined);
  assert.equal(
    state.child.INTERDOMESTIK_CODE_LOGIN_PROOF_DIRECTORY,
    gate.child.INTERDOMESTIK_CODE_LOGIN_PROOF_DIRECTORY
  );
  assert.match(state.child.BETTER_AUTH_SECRET, /^[a-zA-Z0-9_-]{43}$/u);
  assert.equal(state.child.BETTER_AUTH_SECRET, gate.child.BETTER_AUTH_SECRET);
  assert.equal(Object.hasOwn(options.env, 'BETTER_AUTH_SECRET'), false);
});

test('closed and absent own separate invocations, files and final process attestations', async t => {
  const { options, calls } = setup(t);
  const result = await runCodeLoginProof(['--closed-proof'], options);
  t.after(() => rmSync(result.directory, { recursive: true, force: true }));
  const proofs = calls.filter(item => item.child.INTERDOMESTIK_CODE_LOGIN_PROOF_REPORT);
  assert.equal(proofs.length, 2);
  assert.equal(proofs[0].child.IDENTITY_CODE_LOGIN, 'closed');
  assert.equal(Object.hasOwn(proofs[1].child, 'IDENTITY_CODE_LOGIN'), false);
  assert.notEqual(
    proofs[0].child.INTERDOMESTIK_CODE_LOGIN_PROOF_REPORT,
    proofs[1].child.INTERDOMESTIK_CODE_LOGIN_PROOF_REPORT
  );
  assert.equal(result.proofs[0].servingProcess.pid, 101);
  assert.equal(result.proofs[1].servingProcess.pid, 102);
  assert.equal(Object.hasOwn(options.env, 'IDENTITY_CODE_LOGIN'), false);
});

test('missing policy, unsafe targets and occupied application ports never spawn children', async t => {
  const unavailable = setup(t, { policy: false });
  await assert.rejects(
    runCodeLoginProof(['--closed-proof'], unavailable.options),
    /implementation is unavailable/
  );
  assert.equal(unavailable.calls.length, 0);

  const unsafe = setup(t);
  unsafe.options.env.E2E_DATABASE_URL = 'postgresql://elsewhere.invalid/remote';
  await assert.rejects(
    runCodeLoginProof(['--closed-proof'], unsafe.options),
    /database destination/
  );
  assert.equal(unsafe.calls.length, 0);

  const occupied = setup(t);
  occupied.options.assertFree = async () => {
    throw new Error('occupied');
  };
  await assert.rejects(runCodeLoginProof(['--closed-proof'], occupied.options), /occupied/);
  assert.equal(occupied.calls.length, 0);
});

test('activated hosted verifier requires the full pair without touching machine stamp records', async t => {
  const { options, calls } = setup(t);
  const directories = [];
  const result = await runCodeLoginPair(['--verifier'], {
    root: options.root,
    hosted: true,
    verifier: () => assert.fail('hosted runs do not own a machine stamp'),
    provision: callback => callback(options.env, { run: runId, appPort }),
    runProof: async (args, input) => {
      const result = await runCodeLoginProof(args, { ...options, ...input });
      t.after(() => rmSync(result.directory, { recursive: true, force: true }));
      directories.push(...result.proofModes.map(mode => path.join(result.directory, mode)));
      return result;
    },
  });
  assert.deepEqual(result.proofModes, ['open-regression', 'closed', 'absent']);
  assert.equal(result.gateInvocation, 'pr-verify');
  assert.equal(result.proofs[0].s5Owner.passed, true);
  assert.equal(calls[0].child.IDENTITY_CODE_LOGIN, 'open');
  assert.equal(Object.hasOwn(calls.at(-1).child, 'IDENTITY_CODE_LOGIN'), false);
  assert.equal(result.appPort, appPort);
  assert.deepEqual(result.target, { class: 'local', id: runId });
  assert.deepEqual(
    JSON.parse(readFileSync(path.join(directories[1], 'pair-manifest.json'), 'utf8')),
    result
  );
  assert.ok(result.proofs.every(proof => proof.selectedFiles.length > 0));

  const { parentRunId, openProjects, command } = result;
  const evidence = { receipt: result, directories, parentRunId, openProjects, command };
  const expected = {
    requiredModes: result.proofModes,
    gateInvocation: result.gateInvocation,
    head,
    tree,
    runId,
    appPort,
    parentRunId,
    openProjects,
    command,
    directories,
    requireS5Owner: true,
  };
  assert.deepEqual(verifyCodeLoginPair(evidence, expected), result);
  assert.throws(
    () => verifyCodeLoginPair(evidence, { ...expected, runId: 'other-run' }),
    /refused/
  );
  assert.throws(() => verifyCodeLoginPair(evidence, { ...expected, appPort: 4301 }), /refused/);
  assert.throws(
    () =>
      verifyCodeLoginPair(evidence, {
        ...expected,
        directories: [directories[0], ...directories.slice(1).reverse()],
      }),
    /refused/
  );
  const openBinding = path.join(directories[0], 'binding.json');
  const stale = JSON.parse(readFileSync(openBinding, 'utf8'));
  writeFileSync(openBinding, JSON.stringify({ ...stale, runId: 'previous-lease' }));
  assert.throws(() => verifyCodeLoginPair(evidence, expected), /refused/);
  assert.throws(
    () =>
      reserveVerifierCodeLoginPair(
        { directory: options.root, record: { runId: 'other-parent' }, expected },
        { lease: { run: runId, appPort }, directories }
      ),
    /refused/
  );
});

test('activated verifier refuses missing open evidence and unsupported commands', async t => {
  assert.throws(() => parseCodeLoginPair(['--', 'sh', '-c', 'true']), /approved E2E gate command/);
  assert.throws(() => parseCodeLoginPair(['--verifier', '--closed-only']), /selection/);
  const { options } = setup(t);
  await assert.rejects(
    () =>
      runCodeLoginPair(['--verifier'], {
        root: options.root,
        hosted: true,
        provision: callback => callback(options.env, { run: runId, appPort }),
        runProof: async (args, input) => {
          const result = await runCodeLoginProof(args, { ...options, ...input });
          t.after(() => rmSync(result.directory, { recursive: true, force: true }));
          if (args[0] === '--open-regression') result.proofs[0].reportSha256 = '0'.repeat(64);
          return result;
        },
      }),
    /CODE_LOGIN_RECEIPT_REPORT/
  );
});
