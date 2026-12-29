import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { childProcessText } from './wp18-harness-attestation';

// Run side of the managed WP-18 harness: watching the app that Playwright starts, and deciding
// whether the report covers every case. Both must fail through the awaited run, so cleanup follows.

/** What one look at the process showed. Which markers were there, never a value. */
export type Sighting = Readonly<{
  at: 'first' | 'ready';
  ms: number;
  available: boolean;
  markers: readonly boolean[];
}>;
type Watch = Readonly<{
  /** The texts that only the real environment of this run holds. A reading counts with all of them. */
  markers?: readonly string[];
  /** Resolves once the server answers. The process is then looked at once more, for the record. */
  ready?: (signal: AbortSignal) => Promise<unknown>;
  interval?: number;
}>;

/**
 * Waits for the runner and reads the environment of the app it starts. Next renames its process when
 * the server starts, and macOS then shows no environment any more. So the look is frequent, and only
 * a reading with every marker counts; without one `app` stays empty and the caller fails. A process
 * that is already gone stops the runner and rejects here, after the runner has ended; it never
 * escapes as an error of the timer.
 */
export function observeRunner(
  runner: ChildProcess,
  pidFile: string,
  { markers = [], ready, interval = 10 }: Watch = {}
) {
  type Observed = { code: number; app: string; sightings: Sighting[] };
  return new Promise<Observed>((resolve, reject) => {
    const over = new AbortController();
    const sightings: Sighting[] = [];
    let app = '';
    let failure: unknown;
    let started = 0;
    const pidOf = () => (existsSync(pidFile) ? readFileSync(pidFile, 'utf8') : '');
    const look = (pid: string, at: Sighting['at'] | null) => {
      const text = childProcessText(pid);
      const found = markers.map(marker => text.includes(marker));
      if (at) sightings.push({ at, ms: Date.now() - started, available: true, markers: found });
      if (!app && found.every(Boolean)) app = text;
    };
    const watch = setInterval(() => {
      if (!pidFile) return;
      try {
        // The launcher creates the file before it writes the identifier.
        const pid = pidOf();
        if (!pid) return;
        started ||= Date.now();
        look(pid, sightings.length === 0 ? 'first' : null);
        if (app) clearInterval(watch);
      } catch (error) {
        clearInterval(watch);
        // It was seen before, so the missing markers are the finding, not its end.
        if (sightings.length > 0) return;
        failure = error;
        runner.kill('SIGTERM');
      }
    }, interval);
    const record = async () => {
      await ready?.(over.signal);
      if (!ready || over.signal.aborted || !started) return;
      clearInterval(watch);
      try {
        look(pidOf(), 'ready');
      } catch {
        const none = markers.map(() => false);
        sightings.push({ at: 'ready', ms: Date.now() - started, available: false, markers: none });
      }
    };
    // Only for the record: what it cannot say fails nothing, and it proves nothing.
    record().catch(() => undefined);
    const end = () => {
      clearInterval(watch);
      over.abort();
    };
    runner.once('error', error => {
      end();
      reject(error);
    });
    runner.once('exit', status => {
      end();
      if (failure) reject(new Error('the app ended before it was observed', { cause: failure }));
      else resolve({ code: status ?? 1, app, sightings });
    });
  });
}

/** The sightings as words, without a value. */
export function describeSightings(sightings: readonly Sighting[]): string {
  const told = sightings.map(({ at, ms, available, markers }) => {
    const found = markers.map(marker => (marker ? 'yes' : 'no')).join(' ');
    return `${at} after ${ms} ms: ${available ? 'read' : 'not readable'}, markers ${found}`;
  });
  return told.join('; ') || 'the process was never seen';
}

function readinessAddress(value: string): string {
  const invalid = 'invalid harness readiness URL';
  // A bare user-info delimiter disappears from a parsed URL, so check the original authority too.
  assert.match(value, /^http:\/\/[^/?#@\\\s]+(?:[/?#]|$)/iu, invalid);
  const { protocol, hostname, port, username, password, pathname, search } = new URL(value);
  const loopback =
    hostname === '127.0.0.1' || hostname === 'localhost' || hostname.endsWith('.localhost');
  const portNumber = Number(port || '80');
  assert.ok(protocol === 'http:' && loopback && !username && !password, invalid);
  assert.ok(Number.isInteger(portNumber) && portNumber > 0 && portNumber <= 65535, invalid);
  return `http://${hostname}:${portNumber}${pathname}${search}`;
}

/** Resolves when the server answers, or when the run is over. */
export async function serverReady(url: string, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return;
  const address = readinessAddress(url);
  while (!signal.aborted) {
    const answered = await fetch(address, { signal, redirect: 'manual' })
      .then(
        ({ ok }) => ok,
        () => false
      )
      .then(ok => ok || sleep(100, false));
    if (answered) return;
  }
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
  'recognizes the same sheet when it is uploaded again, and writes nothing',
  'reports a person of an earlier list before anything is written',
  'shows each faulty row by its line and offers no submission',
  'recovers a lost acknowledgement by checking the outcome, with no second write',
  'leaves no chosen file visible when another person signs in',
  'forgets one person when another signs in under the open screen',
  'refuses the first check after an account change without a tab signal',
  'fits 320 px with full-size targets and one focus path',
  'fits 390 px with full-size targets and one focus path',
  'fits 1440 px with full-size targets and one focus path',
  'keeps history and coverage to the exact assignment',
  'agent cannot open the screen',
  'decider cannot open the screen',
  'refuses a multipart body above the transport cap',
  'refuses visibly while the session read is unavailable',
  // wp18-session-outage.spec.ts
  'finds a recorded submission after a session outage, with no second write',
  'repeats an unrecorded submission after a session outage only when confirmed again',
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
