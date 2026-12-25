#!/usr/bin/env node
// Refuses NEW findings of the checks whose old findings on main are not all listed in a baseline
// (WP-05: CHK-15a layers, CHK-15b package exports, CHK-15c database imports; WP-02: CHK-04 wrapper and
// CHK-05 written request data, see new-violations-mutation.mjs). The scanners of this checkout judge
// the base and the head as data; only what the head adds is refused. The raw findings are compared,
// not the baseline: main's old findings stay reported, a repaired one cannot come back, and an
// exception row that the head writes for itself admits nothing. An old import in a moved file counts
// as new.
//
//   node scripts/ci/new-violations-check.mjs --base <sha> --head <sha> [--repo <path>]
//     [--report-dir <path>]
//
// Exit 0 clean, 1 a new finding, a stale baseline line or a baseline change, 2 any scanner or input
// error. Run from the trusted base checkout by the audit job; the scanner comes from the same checkout.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  MUTATION_CHECKS,
  REGISTRY,
  beyond,
  judgeMutations,
  registryOf,
} from './new-violations-mutation.mjs';

const SCANNERS = Object.freeze({
  screen: 'scripts/ci/screen-contract-check.mjs',
  mutation: 'scripts/ci/server-mutation-check.mjs',
});
export const BLOCKING = Object.freeze(['CHK-15a', 'CHK-15b', 'CHK-15c']);
// CHK-26 stays a report of its own; here it proves the guards of the registered machine routes.
const READ = Object.freeze({ screen: BLOCKING, mutation: [...MUTATION_CHECKS, 'CHK-26'] });
const OPTIONS = new Set(['--base', '--head', '--repo', '--report-dir']);
const SHA = /^[0-9a-f]{40}$/u;
const SHA256 = /^[0-9a-f]{64}$/u;

export class InputError extends Error {}

export function parseArgs(argv) {
  const args = { repo: '.' };
  for (let i = 0; i < argv.length; i += 2) {
    if (!OPTIONS.has(argv[i]) || !argv[i + 1])
      throw new InputError(`unknown or incomplete argument ${argv[i]}`);
    args[argv[i].slice(2)] = argv[i + 1];
  }
  for (const name of ['base', 'head'])
    if (!SHA.test(args[name] ?? '')) throw new InputError(`--${name} needs a full commit sha`);
  return args;
}

// True only for a finite count above zero: a missing, NaN or non-numeric count examined nothing.
const examinedSomething = units => {
  const counts = typeof units === 'number' ? [units] : Object.values(units ?? {});
  return counts.every(Number.isFinite) && counts.some(count => count > 0);
};
const isList = value => Array.isArray(value) && value.every(item => typeof item === 'string');

// A report counts only when its scan completed on exactly these revisions and examined something.
export function checkedReport(text, { base, head }, ids = BLOCKING) {
  let report;
  try {
    report = JSON.parse(text);
  } catch {
    throw new InputError('a scanner report is missing or not JSON');
  }
  if (report?.status !== 'ok' || !Array.isArray(report.errors) || report.errors.length)
    throw new InputError(`scan not completed: ${(report?.errors ?? ['no status']).join('; ')}`);
  if (report.base !== base || report.head !== head || report.bootstrap !== false)
    throw new InputError('a scanner report names other revisions');
  for (const id of ids) {
    const check = report.checks?.[id] ?? {};
    check.findings = report.findings?.[id];
    check.found = check.findings?.map(finding => finding?.id);
    if (!['found', 'fixed', 'tamper'].every(key => isList(check[key])))
      throw new InputError(`a scanner report has no complete result of ${id}`);
    if (check.findingCount !== check.found.length)
      throw new InputError(`${id}: the report lists other findings than it counted`);
    if (!SHA256.test(check.digest ?? '') || !examinedSomething(check.units))
      throw new InputError(`${id} examined nothing`);
  }
  return report.checks;
}

// The scanner counts a CHK-15a edge once per file, and the other two per occurrence.
const countable = (id, found) => (id === 'CHK-15a' ? [...new Set(found)] : found);

// `before` is the base judged by itself, `after` the head judged against the base.
export const judge = (id, before, after) => ({
  id,
  introduced: beyond(countable(id, after.found), countable(id, before.found)),
  stale: beyond(after.fixed, before.fixed),
  tamper: beyond(after.tamper, before.tamper),
});

const escapeData = text =>
  String(text).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');

export function render(results) {
  const lines = [];
  for (const { id, introduced, stale, tamper, changed = [] } of results) {
    const error = text => lines.push(`::error::${escapeData(id)} ${escapeData(text)}`);
    for (const item of introduced) error(`new: ${item}`);
    for (const item of stale) error(`repaired, remove its baseline line: ${item}`);
    for (const item of tamper) error(`baseline: ${item}`);
    const notice = text => lines.push(`::notice::${escapeData(text)}`);
    for (const item of changed) notice(`${id} changed behind an old entry, review it: ${item}`);
    lines.push(`${id}: new ${introduced.length}, stale ${stale.length}, baseline ${tamper.length}`);
  }
  return lines;
}

export const refused = results =>
  results.some(r => r.introduced.length + r.stale.length + r.tamper.length > 0);

export function scan(kind, { base, head }, repo, file) {
  const scanner = SCANNERS[kind];
  const argv = [scanner, '--repo', repo, '--base', base, '--head', head, '--report', file];
  // Only this run may supply the report: an earlier one under the same name goes first.
  fs.rmSync(file, { force: true });
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, argv, { stdio: 'ignore' });
    child.on('error', reject);
    // Exit 1 is a scan that completed with findings, or a scanner that never started. The report tells
    // them apart: it has to be there and to name the same exit.
    child.on('close', code => {
      if ((code === 0 || code === 1) && reportedExit(file) === code)
        resolve(fs.readFileSync(file, 'utf8'));
      else reject(new InputError(`${scanner} exit ${code}: ${readErrors(file)}`));
    });
  });
}

function reportedExit(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')).exit;
  } catch {
    return null;
  }
}

function readErrors(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')).errors.join('; ');
  } catch {
    return 'no report';
  }
}

const gitText = (repo, ...args) =>
  execFileSync('/usr/bin/git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });

const registryAt = (repo, sha) => ({
  routes: registryOf(gitText(repo, 'show', `${sha}:${REGISTRY}`)),
  exists: file => gitText(repo, 'ls-tree', '--name-only', sha, '--', `:(literal)${file}`) !== '',
});

export async function run(argv, scanner = scan, registry = registryAt) {
  const { base, head, repo, 'report-dir': given } = parseArgs(argv);
  const dir = path.resolve(given ?? fs.mkdtempSync(path.join(os.tmpdir(), 'new-violations-')));
  fs.mkdirSync(dir, { recursive: true });
  const one = async (kind, revisions, name) => {
    const text = await scanner(kind, revisions, repo, path.join(dir, `${kind}-${name}.json`));
    return checkedReport(text, revisions, READ[kind]);
  };
  const [screenBefore, screenAfter, before, after, change] = await Promise.all([
    one('screen', { base, head: base }, 'base'),
    one('screen', { base, head }, 'change'),
    one('mutation', { base, head: base }, 'base'),
    one('mutation', { base: head, head }, 'head'),
    one('mutation', { base, head }, 'change'),
  ]);
  return [
    ...judgeMutations(
      { before, after, change },
      { base: registry(repo, base), head: registry(repo, head) }
    ),
    ...BLOCKING.map(id => judge(id, screenBefore[id], screenAfter[id])),
  ];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const results = await run(process.argv.slice(2));
    process.stdout.write(`${render(results).join('\n')}\n`);
    process.exitCode = refused(results) ? 1 : 0;
  } catch (error) {
    process.stderr.write(`::error::new-violations: ${escapeData(error?.message ?? error)}\n`);
    process.exitCode = 2;
  }
}
