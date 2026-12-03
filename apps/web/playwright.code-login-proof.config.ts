import { accessSync, constants } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { defineConfig, type PlaywrightTestConfig } from '@playwright/test';
import { codeLoginProofDirectory } from './playwright-proof-paths';

function checkProofGateState(directory: string, fastGates: string | undefined) {
  if (fastGates !== '1') return;
  for (const tenant of ['ks', 'mk']) {
    const state = path.join(directory, 'state', `${tenant}.json`);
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
  directory: string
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
  if (isContained(relativeState)) proofState = path.join(directory, 'state', relativeState);
  else if (isContained(relativeAuth)) proofState = path.join(directory, 'auth', relativeAuth);
  if (!proofState) throw new Error(`Unsupported storageState in proof project ${project.name}.`);
  return { ...project, use: { ...project.use, storageState: proofState } };
}

const directory = codeLoginProofDirectory();
const mode = process.env.INTERDOMESTIK_CODE_LOGIN_PROOF_MODE;
const setup = process.env.INTERDOMESTIK_CODE_LOGIN_PROOF_SETUP === '1';
const report = path.join(directory ?? '', 'report.json');
const suppliedReport = mode
  ? process.env.INTERDOMESTIK_CODE_LOGIN_PROOF_REPORT
  : process.env.INTERDOMESTIK_CODE_LOGIN_OPEN_REPORT;
if (!directory || (setup ? mode || suppliedReport : suppliedReport !== report)) {
  throw new Error('An isolated code-login proof invocation is required.');
}
if (mode && mode !== 'closed' && mode !== 'absent')
  throw new Error('A closed code-login proof mode is required.');
if (mode === 'closed') process.env.IDENTITY_CODE_LOGIN = 'closed';
if (mode === 'absent') delete process.env.IDENTITY_CODE_LOGIN;

const fastGates = process.env.PW_FAST_GATES;
checkProofGateState(directory, fastGates);
const base = readCanonicalConfig();
if (process.env.PW_EXTERNAL_SERVER === '1' || !base.webServer || Array.isArray(base.webServer)) {
  throw new Error('The code-login proof requires its own serving process.');
}
const projects = base.projects?.map(project => projectWithProofState(project, directory));
const setupDirectory = path.join(directory, 'setup');
const outputDir = path.join(setup ? setupDirectory : directory, 'artifacts');
const proofReporters: PlaywrightTestConfig['reporter'] = setup
  ? [
      ['list'],
      ['junit', { outputFile: path.join(setupDirectory, 'junit.xml') }],
      ['json', { outputFile: path.join(setupDirectory, 'report.json') }],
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
