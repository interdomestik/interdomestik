import { accessSync, constants } from 'node:fs';
import path from 'node:path';
import { defineConfig } from '@playwright/test';
import base from './playwright.config';
import { codeLoginProofDirectory } from './playwright-proof-paths';

const mode = process.env.INTERDOMESTIK_CODE_LOGIN_PROOF_MODE;
const report = process.env.INTERDOMESTIK_CODE_LOGIN_PROOF_REPORT;
if (mode !== 'closed' && mode !== 'absent')
  throw new Error('A closed code-login proof mode is required.');
const directory = codeLoginProofDirectory();
if (!report || !directory || report !== path.join(directory, 'report.json'))
  throw new Error('A code-login proof report path is required.');
if (process.env.PW_EXTERNAL_SERVER === '1' || !base.webServer || Array.isArray(base.webServer)) {
  throw new Error('The closed code-login proof requires its own serving process.');
}
accessSync(path.resolve(__dirname, 'src/lib/auth/code-login-admission.ts'), constants.R_OK);

const project = base.projects?.find(candidate => candidate.name === 'gate-ks-sq');
if (!project) throw new Error('The canonical KS gate project is unavailable.');
if (mode === 'closed') process.env.IDENTITY_CODE_LOGIN = 'closed';
else delete process.env.IDENTITY_CODE_LOGIN;

const proofSuite = '**/code-login-closed.proof.ts';
const testMatch =
  mode === 'absent'
    ? [proofSuite]
    : ['**/gate/account-draft-continuity.spec.ts', '**/pricing-otp-security.spec.ts', proofSuite];

export default defineConfig({
  ...base,
  reporter: [['json', { outputFile: report }]],
  outputDir: path.join(directory, 'artifacts'),
  retries: 0,
  workers: 1,
  projects: [
    {
      ...project,
      testMatch,
      use: { ...project.use, trace: 'off', screenshot: 'off', video: 'off' },
    },
  ],
  webServer: {
    ...base.webServer,
    reuseExistingServer: false,
    stdout: 'pipe',
    env: {
      ...base.webServer.env,
      PW_EXTERNAL_SERVER: '0',
      PW_REUSE_SERVER: '0',
      INTERDOMESTIK_CODE_LOGIN_PROOF_MODE: mode,
    },
  },
});
