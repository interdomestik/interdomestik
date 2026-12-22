import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { childProcessText } from './wp18-harness-attestation';

// Run side of the managed WP-18 harness: watching the app that Playwright starts, and deciding
// whether the report covers every case. Both must fail through the awaited run, so cleanup follows.

/**
 * Waits for the runner and reads the environment of the app it starts. A failed reading stops the
 * runner and rejects here, after it has ended; it never escapes as an error of the timer.
 */
export function observeRunner(runner: ChildProcess, pidFile: string, interval = 200) {
  return new Promise<{ code: number; app: string }>((resolve, reject) => {
    let app = '';
    let failure: unknown;
    const watch = setInterval(() => {
      if (app || !pidFile || !existsSync(pidFile)) return;
      try {
        const pid = readFileSync(pidFile, 'utf8').trim();
        // The launcher creates the file before it writes the identifier.
        if (pid) app = childProcessText(pid);
      } catch (error) {
        failure = error;
        clearInterval(watch);
        runner.kill('SIGTERM');
      }
    }, interval);
    runner.once('error', error => {
      clearInterval(watch);
      reject(error);
    });
    runner.once('exit', status => {
      clearInterval(watch);
      if (failure) reject(new Error('the app ended before it was observed', { cause: failure }));
      else resolve({ code: status ?? 1, app });
    });
  });
}

/**
 * Fixes the commit under test once, before anything starts. The build, the launch and the evidence
 * name this commit, and a checkout that moved meanwhile fails the run, also after it succeeded.
 */
export async function withTestedHead<T extends object>(
  read: () => string,
  work: (head: string) => Promise<T>
): Promise<T & { head: string }> {
  const head = read();
  assert.match(head, /^[0-9a-f]{40}$/u, 'the commit under test is unknown');
  const result = await work(head);
  assert.ok(read() === head, 'the checkout moved away from the tested commit during the run');
  return { ...result, head };
}

/** Every case of a complete run. A case that is removed, renamed or filtered out fails the run. */
export const MANAGED_CASES = [
  // admin-member-import-review.spec.ts
  'approves one submitted list, once and without an activation',
  'returns a list with a reason that only the reviewer sees',
  'recovers a lost decision by checking the outcome, with no second decision',
  'review fits phones, landscape and desktop with full-size targets',
  'agent cannot open the review screen',
  'staff cannot open the review screen',
  // staff-member-import.spec.ts
  'previews without a write, then records one self-verified submission',
  'recovers a lost acknowledgement by checking the outcome, with no second write',
  'clears the chosen file itself when another person signs in',
  'forgets one person when another signs in under the open screen',
  'fits 320 px with full-size targets and one focus path',
  'fits 390 px with full-size targets and one focus path',
  'fits 1440 px with full-size targets and one focus path',
  'keeps history and coverage to the exact assignment',
  'agent cannot open the screen',
  'decider cannot open the screen',
  'refuses a multipart body above the transport cap',
  'refuses visibly while the session read is unavailable',
] as const;
const PROJECTS = ['gate-ks-sq', 'gate-mk-mk'];

/** The projects the arguments select, or both. */
export function requestedProjects(args: readonly string[]) {
  const named = args.flatMap((arg, index) => {
    if (arg === '--project') return [args[index + 1] ?? ''];
    return arg.startsWith('--project=') ? [arg.slice('--project='.length)] : [];
  });
  const projects = named.length > 0 ? [...new Set(named)] : PROJECTS;
  assert.ok(
    projects.every(project => PROJECTS.includes(project)),
    'an unknown project was requested'
  );
  return projects;
}

type Suite = {
  suites?: Suite[];
  specs?: {
    title: string;
    tests: {
      projectName: string;
      expectedStatus: string;
      status: string;
      results: { status: string }[];
    }[];
  }[];
};

/** Each required case passed exactly once in each requested project, and nothing else ran. */
export function assertCompleteRun(
  report: { suites: Suite[]; errors?: unknown[] },
  projects: readonly string[]
) {
  const cases = (suite: Suite): string[] => [
    ...(suite.specs ?? []).flatMap(({ title, tests }) =>
      tests.map(({ projectName, expectedStatus, status, results }) => {
        const passed =
          status === 'expected' &&
          expectedStatus === 'passed' &&
          results.length === 1 &&
          results[0].status === 'passed';
        assert.ok(passed, `${projectName}: "${title}" did not pass on its only attempt`);
        return `${projectName}: ${title}`;
      })
    ),
    ...(suite.suites ?? []).flatMap(cases),
  ];
  assert.ok(projects.length > 0, 'the managed run had no project');
  assert.deepEqual(report.errors ?? [], [], 'the managed run reported errors outside its cases');
  const ran = report.suites.flatMap(cases);
  const required = projects.flatMap(project => MANAGED_CASES.map(title => `${project}: ${title}`));
  for (const name of required)
    assert.equal(ran.filter(item => item === name).length, 1, `missing or repeated case ${name}`);
  assert.equal(ran.length, required.length, 'the managed run had cases outside its inventory');
  return { projects, cases: ran.length };
}
