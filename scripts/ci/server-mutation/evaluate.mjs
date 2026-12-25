// Evaluation of one invocation (design §7): which checks run, the ratchet per check, the
// predicate digest (r9 B22) and the one exit rule.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ScanError, byCodeUnit, sha256 } from './ast.mjs';
import {
  BOUND_CHECKS,
  bindingFindings,
  boundOccurrences,
  coverageShortfall,
  coverageWasLowered,
  ratchet,
  tamperFindings,
} from './baseline.mjs';
import { CHK04 } from './chk04.mjs';
import { CHK05 } from './chk05.mjs';
import { CHK05B } from './chk05b.mjs';
import { CHK26 } from './chk26.mjs';
import { UNAUTH_TEXT } from './unauth-text.mjs';

export const CHECKS = Object.freeze([CHK04, CHK05, CHK05B, CHK26, UNAUTH_TEXT]);
const HERE = path.dirname(fileURLToPath(import.meta.url));

// Files every check's result passes through: evaluation, ratchet, git access, output and the CLI.
export const SHARED_SOURCES = Object.freeze([
  'ast-bindings.mjs',
  'evaluate.mjs',
  'baseline.mjs',
  'git.mjs',
  'output.mjs',
  '../server-mutation-check.mjs',
]);

// Equal settings hash equally whatever the member order of a per-kind coverage map (Astra r2 B11).
const canonicalCoverage = value =>
  value !== null && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => byCodeUnit(a, b)))
    : value;

// sha256 over the check's predicate sources, the shared evaluation (this scanner's own files) and
// the check's baseline settings.
export function predicateDigest(check, settings, dir = HERE) {
  const names = [...new Set([...check.sources, ...SHARED_SOURCES])];
  const parts = names.map(name => `${name}\n${fs.readFileSync(path.join(dir, name), 'utf8')}`);
  const config = JSON.stringify({
    unit: settings.unit,
    predicate: settings.predicate,
    coverageMin: canonicalCoverage(settings.coverageMin),
  });
  return sha256(`${parts.join('\n\u0000\n')}\n\u0000\n${config}`);
}

const isFail = (baseline, id) => baseline?.checks?.[id]?.mode === 'fail';

// The checks this invocation evaluates: one (`--check`), the enforcing ones, or all.
export function selectChecks({ check, enforcing }, base, head) {
  if (check) {
    const hit = CHECKS.find(candidate => candidate.id === check);
    if (!hit) throw new ScanError(`unknown check ${check}`);
    return [hit];
  }
  if (enforcing)
    return CHECKS.filter(
      candidate =>
        BOUND_CHECKS.includes(candidate.id) ||
        isFail(base, candidate.id) ||
        isFail(head, candidate.id)
    );
  return [...CHECKS];
}

// Checks the trusted base names but this scanner no longer has: evaluated unless one check is
// selected, and in the enforcing invocation only when the base enforces them.
export function selectRetired({ check, enforcing }, base) {
  if (check || !base) return [];
  return Object.keys(base.checks)
    .filter(id => !CHECKS.some(candidate => candidate.id === id))
    .filter(id => !enforcing || isFail(base, id));
}

// A retired check can only be removed: the head cannot name it, so the removal is judged against the
// base and needs the owner's fresh `#check` exception like any other removal.
export function evaluateRetired(id, base, head, shas) {
  return {
    id,
    ...shas,
    digest: null,
    retired: true,
    mode: { base: base.checks[id].mode, head: null },
    enforcing: isFail(base, id),
    units: 0,
    total: 0,
    new: [],
    fixed: [],
    tamper: tamperFindings(id, base, head),
    findings: [],
  };
}

export function bindingSnapshot(selected, ctx, baseline) {
  return Object.fromEntries(
    selected
      .filter(check => BOUND_CHECKS.includes(check.id))
      .map(check => {
        const settings = baseline?.checks[check.id];
        return [check.id, settings ? boundOccurrences(settings, check.run(ctx)) : []];
      })
  );
}

export function evaluateCheck(check, ctx, base, head, shas, trustedBindings, inventoryBaseline) {
  const settings = head.checks[check.id];
  const enforcing = isFail(base, check.id) || isFail(head, check.id);
  const tamper = tamperFindings(check.id, base, head);
  const integrity = BOUND_CHECKS.includes(check.id);
  const inventoryFloor = inventoryBaseline?.checks[check.id]?.coverageMin;
  const lowered = `${check.id}#lowered-coverageMin`;
  if (
    integrity &&
    settings &&
    inventoryFloor !== undefined &&
    !tamper.includes(lowered) &&
    coverageWasLowered(inventoryFloor, settings.coverageMin)
  )
    tamper.push(lowered);
  if (!settings) {
    return {
      id: check.id,
      ...shas,
      digest: null,
      enforcing,
      integrity,
      units: 0,
      total: 0,
      new: [],
      fixed: [],
      tamper,
      findings: [],
    };
  }
  const result = check.run(ctx);
  if (integrity) {
    const occurrences = boundOccurrences(settings, result);
    for (const [name, snapshot] of Object.entries(trustedBindings))
      tamper.push(...bindingFindings(check.id, occurrences, snapshot[check.id], name));
  }
  const shortfall = coverageShortfall(result.units, settings.coverageMin);
  if (shortfall.length)
    throw new ScanError(`${check.id} coverage below minimum (${shortfall.join(', ')})`);
  const plain = result.findings.filter(f => !f.ambiguous).map(f => f.id);
  const ambiguous = result.findings.filter(f => f.ambiguous).map(f => f.id);
  const { new: added, fixed } = ratchet(plain, settings.items);
  return {
    id: check.id,
    ...shas,
    digest: predicateDigest(check, settings),
    mode: { base: base?.checks?.[check.id]?.mode ?? null, head: settings.mode },
    enforcing,
    integrity,
    units: result.units,
    total: result.findings.length,
    new: [...added, ...ambiguous],
    fixed,
    tamper,
    reportOnly: result.reportOnly ?? [],
    // The implementation behind each finding, listed or not, so that two scans can tell it changed.
    findings: integrity
      ? result.findings.map((finding, i) => ({ ...finding, binding: result.bindings[i] }))
      : result.findings,
  };
}

// Integrity violations block in report mode as well. Modes select predicate findings only.
export function exitCode(results, errors) {
  if (errors.length) return 2;
  const blocking = results.some(
    r =>
      (r.integrity && r.tamper.length) ||
      (r.enforcing && (r.new.length || r.fixed.length || r.tamper.length))
  );
  return blocking ? 1 : 0;
}
