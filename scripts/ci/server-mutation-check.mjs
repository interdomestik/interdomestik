#!/usr/bin/env node
// Server mutation checks, report phase (WP-02 part 1, design §6–§7): CHK-04, CHK-05, CHK-05b,
// CHK-26 and UNAUTH-TEXT against a shrink-only baseline judged from the trusted base revision.
// Advisory: run by the server-mutation-report workflow, not by the ci workflow, until each flip.
//
//   node scripts/ci/server-mutation-check.mjs --base <sha> [--head <sha>] [--check <id>]
//     [--inventory <sha> --binding-digest <sha256>] [--enforcing] [--report <path>] [--repo <path>]
//
// Exit 0 clean, 1 an enforcing check has new/fixed/tamper findings, 2 any scanner or input error.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  ScanError,
  confinedPath,
  createParser,
  listSourceFiles,
  scanRoots,
} from './server-mutation/ast.mjs';
import {
  BASELINE_PATH,
  BOUND_CHECKS,
  bindingsDigest,
  parseBaseline,
  removalRecorded,
  removedChecks,
} from './server-mutation/baseline.mjs';
import {
  CHECKS,
  bindingSnapshot,
  evaluateCheck,
  evaluateRetired,
  exitCode,
  selectChecks,
  selectRetired,
} from './server-mutation/evaluate.mjs';
import { ensureCommit, extractRevision, headSha, showAt } from './server-mutation/git.mjs';
import { REGISTRY_PATH, loadRegistry, parseRegistry } from './server-mutation/registry.mjs';
import { annotate, writeReport } from './server-mutation/output.mjs';
import { createExportResolver } from './server-mutation/units.mjs';

const SCRIPT_PATH = 'scripts/ci/server-mutation-check.mjs';
const CHECKS_DIR = 'scripts/ci/server-mutation';

const baseRanCheck = (repo, baseSha, check) =>
  check.sources.some(name =>
    (showAt(repo, baseSha, `${CHECKS_DIR}/${name}`) ?? '').includes(`id: '${check.id}'`)
  );
const DEFAULT_REPORT = 'tmp/server-mutation-check/report.json';
const FLAGS = new Set(['--enforcing', '--advisory']);
const OPTIONS = new Set([
  '--base',
  '--head',
  '--check',
  '--report',
  '--repo',
  '--inventory',
  '--binding-digest',
]);

export function parseArgs(argv) {
  const args = { enforcing: false, report: DEFAULT_REPORT };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (FLAGS.has(flag)) args.enforcing = flag === '--enforcing';
    // An option takes a non-empty value: an empty `--check ''` is no scope at all (Astra r5 B21).
    else if (OPTIONS.has(flag) && typeof argv[i + 1] === 'string' && argv[i + 1] !== '') {
      i += 1;
      args[flag.slice(2)] = argv[i];
    } else throw new ScanError(`unknown or incomplete argument ${flag}`);
  }
  if (!args.base) throw new ScanError('--base <sha> is required');
  if (args.check && args.enforcing) throw new ScanError('--check and --enforcing are exclusive');
  if (args.inventory || args['binding-digest']) {
    if (!args.inventory || !/^[a-f0-9]{64}$/u.test(args['binding-digest'] ?? ''))
      throw new ScanError('--inventory requires a trusted --binding-digest <sha256>');
    if (!args.head || args.check)
      throw new ScanError('inventory verification needs a committed --head and a complete scan');
  }
  return args;
}

// The registry of the trusted base, or null when the base has none (before part 1).
function baseRegistryAt(repo, baseSha) {
  const text = showAt(repo, baseSha, REGISTRY_PATH);
  if (text === null) return null;
  try {
    return parseRegistry(text);
  } catch (error) {
    throw new ScanError(`base registry: ${error.message}`);
  }
}

function invocationOf(args) {
  if (args.check) return `check:${args.check}`;
  return args.enforcing ? 'enforcing' : 'advisory';
}

// A scoped replay (`--check <id>`) reads, validates and judges that check's entries only (design
// addendum 3); a live run reads every entry.
function readBaselines(repo, root, baseSha, scope) {
  const only = scope?.id ?? null;
  const baseText = showAt(repo, baseSha, BASELINE_PATH);
  let base = null;
  if (baseText === null) {
    // Bootstrap: accepted only while the base has neither the baseline nor this scanner.
    if (showAt(repo, baseSha, SCRIPT_PATH) !== null)
      throw new ScanError('base has the scanner but no baseline');
  } else base = parseBaseline(baseText, 'base', CHECKS, { trustedBase: true, only });
  const headFile = confinedPath(fs.realpathSync(root), BASELINE_PATH);
  const head = parseBaseline(
    headFile === null ? '' : fs.readFileSync(headFile, 'utf8'),
    'head',
    CHECKS,
    { only }
  );
  // Valid but empty is never a baseline, on either side (a scoped replay judges its one check below).
  if (!scope && base && !Object.keys(base.checks).length)
    throw new ScanError('base baseline names no check');
  if (!scope && !Object.keys(head.checks).length)
    throw new ScanError('head baseline names no check');
  for (const check of scope ? [scope] : CHECKS) assertNamed(repo, baseSha, check, base, head);
  assertRemovalsKept(base, head, only);
  return { base, head, bootstrap: base === null };
}

// Valid but empty is not a baseline. The base names every check its own scanner ran (a check new in
// this head is absent from the base scanner's evaluation) unless the base records the owner's removal
// of it; the head names every check unless the base has it (the removal is then judged as tamper
// against the base) or the base records its removal (Astra r2 B10).
function assertNamed(repo, baseSha, check, base, head) {
  const { id } = check;
  const removed = removalRecorded(base, id);
  if (base && !base.checks[id] && !removed && baseRanCheck(repo, baseSha, check))
    throw new ScanError(`base baseline has no ${id}`);
  if (!head.checks[id] && !base?.checks[id] && !removed)
    throw new ScanError(`head baseline has no ${id}`);
}

// Every removal the base records stays recorded while the check is absent from both sides, whether
// or not this scanner still has the check (Astra r2 B10, r3 B10).
function assertRemovalsKept(base, head, only) {
  for (const id of removedChecks(base))
    if (only !== null && id !== only) continue;
    else if (!base.checks[id] && !head.checks[id] && !removalRecorded(head, id))
      throw new ScanError(`head baseline drops the recorded removal of ${id}`);
}

function revisionObject(repo, rev) {
  try {
    return execFileSync('/usr/bin/git', ['-C', repo, 'rev-parse', '--verify', rev], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    throw new ScanError(`cannot resolve Git object ${rev}`);
  }
}

function sourceContext(root, registry = null) {
  const parse = createParser(root);
  return {
    root,
    parse,
    registry,
    resolver: createExportResolver(root, parse),
    get files() {
      this.sourceFiles ??= listSourceFiles(root, scanRoots(root));
      return this.sourceFiles;
    },
  };
}

function inventoryBaseline(repo, sha, only = null) {
  const baseline = parseBaseline(showAt(repo, sha, BASELINE_PATH), 'inventory', CHECKS, {
    trustedBase: true,
    only,
  });
  for (const id of only ? [only] : BOUND_CHECKS)
    if (!baseline.checks[id]) throw new ScanError(`inventory baseline has no ${id}`);
  return baseline;
}

function trustedInputs(args, repo, base, report, selected, openRevision) {
  if (!selected.some(check => BOUND_CHECKS.includes(check.id))) return {};
  if (!base) {
    if (args.inventory) throw new ScanError('inventory verification refuses a bootstrap base');
    return {};
  }
  const inventory = args.inventory ? ensureCommit(repo, args.inventory, 'inventory') : report.base;
  if (args.inventory && revisionObject(repo, `${report.head}^1`) !== report.base)
    throw new ScanError('base must be the first parent of the committed head');
  const needsRegistry = selected.some(check => check.id === 'CHK-04');
  const context = sha =>
    sourceContext(openRevision(sha), needsRegistry && baseRegistryAt(repo, sha));
  const trusted = context(inventory);
  const inventorySettings = inventoryBaseline(repo, inventory, args.check);
  const bound = bindingSnapshot(selected, { ...trusted, trusted }, inventorySettings);
  const digest = bindingsDigest(bound);
  report.inventory = {
    commit: inventory,
    tree: revisionObject(repo, `${inventory}^{tree}`),
    bindingDigest: digest,
  };
  if (args.inventory && args['binding-digest'] !== digest)
    throw new ScanError('inventory binding digest differs from the trusted pin');
  const parent =
    inventory === report.base
      ? bound
      : bindingSnapshot(selected, { ...context(report.base), trusted }, base);
  return {
    trusted,
    inventorySettings,
    bindings: { inventory: bound, ...(inventory !== report.base && { parent }) },
  };
}

export function run(argv, cwd = process.cwd()) {
  const report = {
    version: 1,
    status: 'ok',
    invocation: 'advisory',
    bootstrap: false,
    base: null,
    head: null,
    // Keyed by check id: own keys only (Astra r4 B15).
    checks: Object.create(null),
    errors: [],
  };
  let args = { report: DEFAULT_REPORT };
  const extracted = new Map();
  const results = [];
  try {
    args = parseArgs(argv);
    report.invocation = invocationOf(args);
    const repo = path.resolve(cwd, args.repo ?? '.');
    report.base = ensureCommit(repo, args.base, 'base');
    report.head = args.head ? ensureCommit(repo, args.head, 'head') : headSha(repo);
    const openRevision = sha => {
      if (!extracted.has(sha)) extracted.set(sha, extractRevision(repo, sha));
      return extracted.get(sha);
    };
    const root = args.head ? openRevision(report.head) : repo;
    // The scope is validated before any baseline is read.
    const scope = args.check ? selectChecks(args, null, null)[0] : null;
    const { base, head, bootstrap } = readBaselines(repo, root, report.base, scope);
    report.bootstrap = bootstrap;
    const selected = selectChecks(args, base, head);
    const ctx = sourceContext(root);
    if (selected.some(check => check.needsRegistry)) {
      ctx.registry = loadRegistry(root);
      ctx.baseRegistry = baseRegistryAt(repo, report.base);
    }
    const {
      trusted,
      inventorySettings,
      bindings = {},
    } = trustedInputs(args, repo, base, report, selected, openRevision);
    ctx.trusted = trusted;
    const shas = { base: report.base, head: report.head };
    for (const check of selected)
      results.push(evaluateCheck(check, ctx, base, head, shas, bindings, inventorySettings));
    for (const id of selectRetired(args, base)) results.push(evaluateRetired(id, base, head, shas));
  } catch (error) {
    report.errors.push(
      error instanceof ScanError ? error.message : `scanner failure: ${error?.stack ?? error}`
    );
  } finally {
    for (const root of extracted.values()) fs.rmSync(root, { recursive: true, force: true });
  }
  const code = exitCode(results, report.errors);
  report.status = report.errors.length ? 'error' : 'ok';
  report.exit = code;
  for (const result of results) {
    const { findings, ...summary } = result;
    report.checks[result.id] = { ...summary, findingCount: findings.length };
  }
  try {
    writeReport(path.resolve(cwd, args.report ?? DEFAULT_REPORT), report, results);
    annotate(report, results);
  } catch (error) {
    // A scan whose report cannot be written is not a completed scan.
    process.stderr.write(`server-mutation: report not written: ${error?.message ?? error}\n`);
    return 2;
  }
  return code;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  process.exitCode = run(process.argv.slice(2));
