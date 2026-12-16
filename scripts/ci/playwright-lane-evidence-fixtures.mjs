import { createHash } from 'node:crypto';

export const HEAD = 'a'.repeat(40);
export const SPEC = 'e2e/gate/public-header-overflow.spec.ts';
export const PROJECTS = ['gate-ks-sq', 'gate-mk-contract', 'gate-mk-mk'];

export function passingTest(projectName) {
  return {
    expectedStatus: 'passed',
    projectId: projectName,
    projectName,
    results: [{ retry: 0, status: 'passed' }],
    status: 'expected',
  };
}

function cleanAttempt(title, project) {
  return { file: SPEC, title, project, outcome: 'expected', attempts: ['passed'] };
}

export function makeReport() {
  return {
    config: { projects: PROJECTS.map(name => ({ id: name, name })) },
    suites: [
      {
        file: 'gate/public-header-overflow.spec.ts',
        specs: [
          {
            file: 'gate/public-header-overflow.spec.ts',
            id: 'spec-a',
            tags: [],
            title: 'header fits',
            tests: PROJECTS.map(passingTest),
          },
          {
            file: 'gate/public-header-overflow.spec.ts',
            id: 'spec-b',
            tags: [],
            title: 'header wraps',
            tests: [passingTest('gate-ks-sq')],
          },
        ],
      },
    ],
  };
}

export function encode(report = makeReport()) {
  return Buffer.from(JSON.stringify(report));
}

export function expectedSummary(reportBytes = encode()) {
  return {
    schemaVersion: 2,
    headSha: HEAD,
    lane: 'pr-gate',
    status: 'pass',
    projects: PROJECTS,
    specs: [SPEC],
    total: 4,
    retryRecovered: [],
    quarantined: [],
    attempts: [
      ...PROJECTS.map(project => cleanAttempt('header fits', project)),
      cleanAttempt('header wraps', 'gate-ks-sq'),
    ],
    flaky: [],
    retryFailed: [],
    attemptAnomalies: [],
    attemptGate: { clean: true, fullM4Required: false, reasons: [] },
    reportSha256: createHash('sha256').update(reportBytes).digest('hex'),
  };
}
