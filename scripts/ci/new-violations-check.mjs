#!/usr/bin/env node
// Refuses NEW findings of the screen contract checks whose old findings on main are not all listed in
// the baseline (WP-05: CHK-15a layers, CHK-15b package exports, CHK-15c database imports). The
// scanner of this checkout judges the base and the head as data; only what the head adds is refused.
// The raw findings are compared, not the baseline: main's old findings stay reported, a repaired one
// cannot come back, and an exception row that the head writes for itself admits nothing. An old import
// in a moved file counts as new.
//
//   node scripts/ci/new-violations-check.mjs --base <sha> --head <sha> [--repo <path>]
//     [--report-dir <path>]
//
// Exit 0 clean, 1 a new finding, a stale baseline line or a baseline change, 2 any scanner or input
// error. Run from the trusted base checkout by the audit job; the scanner comes from the same checkout.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SCANNER = 'scripts/ci/screen-contract-check.mjs';
export const BLOCKING = Object.freeze(['CHK-15a', 'CHK-15b', 'CHK-15c']);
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

// Multiset difference: what `left` has beyond `right`.
export function beyond(left, right) {
  const counts = new Map();
  for (const item of right) counts.set(item, (counts.get(item) ?? 0) + 1);
  return left.filter(item => {
    const n = counts.get(item) ?? 0;
    if (n > 0) counts.set(item, n - 1);
    return n === 0;
  });
}

// True only for a finite count above zero: a missing, NaN or non-numeric count examined nothing.
const examinedSomething = units => {
  const counts = typeof units === 'number' ? [units] : Object.values(units ?? {});
  return counts.every(Number.isFinite) && counts.some(count => count > 0);
};
const isList = value => Array.isArray(value) && value.every(item => typeof item === 'string');

// A report counts only when its scan completed on exactly these revisions and examined something.
export function checkedReport(text, { base, head }) {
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
  for (const id of BLOCKING) {
    const check = report.checks?.[id] ?? {};
    check.found = report.findings?.[id]?.map(finding => finding?.id);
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
  for (const { id, introduced, stale, tamper } of results) {
    const error = text => lines.push(`::error::${escapeData(id)} ${escapeData(text)}`);
    for (const item of introduced) error(`new: ${item}`);
    for (const item of stale) error(`repaired, remove its baseline line: ${item}`);
    for (const item of tamper) error(`baseline: ${item}`);
    lines.push(`${id}: new ${introduced.length}, stale ${stale.length}, baseline ${tamper.length}`);
  }
  return lines;
}

export const refused = results =>
  results.some(r => r.introduced.length + r.stale.length + r.tamper.length > 0);

function scan({ base, head }, repo, file) {
  const argv = [SCANNER, '--repo', repo, '--base', base, '--head', head, '--report', file];
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, argv, { stdio: 'ignore' });
    child.on('error', reject);
    // Exit 1 is a scan that completed with findings; the report itself is checked by the caller.
    child.on('close', code => {
      if (code === 0 || code === 1) resolve(fs.readFileSync(file, 'utf8'));
      else reject(new InputError(`${SCANNER} exit ${code}: ${readErrors(file)}`));
    });
  });
}

function readErrors(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')).errors.join('; ');
  } catch {
    return 'no report';
  }
}

export async function run(argv, scanner = scan) {
  const { base, head, repo, 'report-dir': given } = parseArgs(argv);
  const dir = path.resolve(given ?? fs.mkdtempSync(path.join(os.tmpdir(), 'new-violations-')));
  fs.mkdirSync(dir, { recursive: true });
  const one = async (revisions, name) =>
    checkedReport(await scanner(revisions, repo, path.join(dir, `${name}.json`)), revisions);
  const [before, after] = await Promise.all([
    one({ base, head: base }, 'base'),
    one({ base, head }, 'head'),
  ]);
  return BLOCKING.map(id => judge(id, before[id], after[id]));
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
