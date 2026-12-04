import { accessSync, constants } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { defineConfig, type PlaywrightTestConfig } from '@playwright/test';
import { codeLoginProofPaths } from '../../scripts/ci/code-login-proof-paths.mjs';

type ProofPaths = NonNullable<ReturnType<typeof codeLoginProofPaths>>;

function checkProofGateState(proof: ProofPaths, fastGates: string | undefined) {
  if (fastGates !== '1') return;
  for (const tenant of ['ks', 'mk']) {
    const state = proof.file('state', `${tenant}.json`);
    try {
      accessSync(state, constants.R_OK);
    } catch {
      throw new Error(`Missing disposable storageState: ${state}`);
    }
  }
}

function readCanonicalConfig() {
  const loadConfig = createRequire(__filename);
  const fastGates = process.env.PW_FAST_GATES;
  // The proof has already verified its own state directory. The canonical guard
  // checks the ordinary directory as a side effect of importing the project settings.
  process.env.PW_FAST_GATES = '0';
  try {
    const loaded = loadConfig('./playwright.config.ts') as { default: PlaywrightTestConfig };
    return loaded.default;
  } finally {
    if (fastGates === undefined) delete process.env.PW_FAST_GATES;
    else process.env.PW_FAST_GATES = fastGates;
  }
}

function projectWithProofState(
  project: NonNullable<PlaywrightTestConfig['projects']>[number],
  proof: ProofPaths
) {
  const state = project.use?.storageState;
  if (typeof state !== 'string') return project;
  const ordinaryState = path.join(__dirname, '.playwright', 'state');
  const ordinaryAuth = path.join(__dirname, 'e2e', '.auth');
  const relativeState = path.relative(ordinaryState, state);
  const relativeAuth = path.relative(ordinaryAuth, state);
  const isContained = (relative: string) =>
    relative !== '' &&
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative);
  let proofState: string | undefined;
  if (isContained(relativeState))
    proofState = proof.file('state', ...relativeState.split(path.sep));
  else if (isContained(relativeAuth))
    proofState = proof.file('auth', ...relativeAuth.split(path.sep));
  if (!proofState) throw new Error(`Unsupported storageState in proof project ${project.name}.`);
  return { ...project, use: { ...project.use, storageState: proofState } };
}

const proof = codeLoginProofPaths();
if (!proof) throw new Error('An isolated code-login proof invocation is required.');
const mode = process.env.INTERDOMESTIK_CODE_LOGIN_PROOF_MODE;
const setup = process.env.INTERDOMESTIK_CODE_LOGIN_PROOF_SETUP === '1';
const report = proof.file('report.json');
const suppliedReport = mode
  ? process.env.INTERDOMESTIK_CODE_LOGIN_PROOF_REPORT
  : process.env.INTERDOMESTIK_CODE_LOGIN_OPEN_REPORT;
if (setup ? mode || suppliedReport : suppliedReport !== report) {
  throw new Error('An isolated code-login proof invocation is required.');
}
if (mode && ((mode !== 'closed' && mode !== 'absent') || mode !== proof.mode))
  throw new Error('A closed code-login proof mode is required.');
if (!setup && !mode && proof.mode !== 'open-regression')
  throw new Error('An open code-login proof mode is required.');
if (mode === 'closed') process.env.IDENTITY_CODE_LOGIN = 'closed';
if (mode === 'absent') delete process.env.IDENTITY_CODE_LOGIN;

const fastGates = process.env.PW_FAST_GATES;
checkProofGateState(proof, fastGates);
const base = readCanonicalConfig();
if (process.env.PW_EXTERNAL_SERVER === '1' || !base.webServer || Array.isArray(base.webServer)) {
  throw new Error('The code-login proof requires its own serving process.');
}
const projects = base.projects?.map(project => projectWithProofState(project, proof));
const outputDir = setup
  ? proof.subdirectory('setup', 'artifacts')
  : proof.subdirectory('artifacts');
const proofReporters: PlaywrightTestConfig['reporter'] = setup
  ? [
      ['list'],
      ['junit', { outputFile: proof.file('setup', 'junit.xml') }],
      ['json', { outputFile: proof.file('setup', 'report.json') }],
    ]
  : [...(Array.isArray(base.reporter) ? base.reporter : []), ['json', { outputFile: report }]];

function closedConfig() {
  accessSync(path.resolve(__dirname, 'src/lib/auth/code-login-admission.ts'), constants.R_OK);
  const project = projects?.find(candidate => candidate.name === 'gate-ks-sq');
  if (!project) throw new Error('The canonical KS gate project is unavailable.');
  const proofSuite = '**/code-login-closed.proof.ts';
  const testMatch =
    mode === 'absent'
      ? [proofSuite]
      : ['**/gate/account-draft-continuity.spec.ts', '**/pricing-otp-security.spec.ts', proofSuite];

  return {
    reporter: [['json', { outputFile: report }]] as PlaywrightTestConfig['reporter'],
    retries: 0,
    workers: 1,
    projects: [
      {
        ...project,
        testMatch,
        use: { ...project.use, trace: 'off', screenshot: 'off', video: 'off' },
      },
    ],
  } satisfies PlaywrightTestConfig;
}

export default defineConfig({
  ...base,
  outputDir,
  projects,
  reporter: proofReporters,
  ...(mode ? closedConfig() : {}),
  webServer: {
    ...base.webServer,
    reuseExistingServer: false,
    ...(mode ? { stdout: 'pipe' } : {}),
    env: {
      ...base.webServer.env,
      PW_EXTERNAL_SERVER: '0',
      PW_REUSE_SERVER: '0',
      ...(mode ? { INTERDOMESTIK_CODE_LOGIN_PROOF_MODE: mode } : {}),
    },
  },
});
