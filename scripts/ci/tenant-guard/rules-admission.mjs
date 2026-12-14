// Tenant guard stage: reviewed C1 admissions (see c1-admissions.mjs). An admission activates only
// for its complete, byte-identical bundle, and then names exact top-level units and sink edges.

import { C1_ADMISSIONS } from './c1-admissions.mjs';
import { sha256 } from './rules-digest.mjs';
import { moduleEdges, reachesSeedClosure } from './seed-tls-import-graph.mjs';
import { storageReceiptPrerequisiteProblem } from './storage-receipt-prerequisite.mjs';
import { unitName } from './syntax.mjs';

/** Installs `c1Admitted(fact, unit)` and `c1AdmittedEdge(fact, caller, sinkKey)` on `ctx`. */
export function installAdmission(ctx, admissions = C1_ADMISSIONS) {
  const units = new Set();
  const edges = new Set();
  const active = [];
  for (const admission of admissions) {
    if (!bundleMatches(ctx.graph, admission)) continue;
    const prerequisite = admission.requiresStorageReceiptBase
      ? storageReceiptPrerequisiteProblem(ctx.schemaAdmission)
      : null;
    if (prerequisite) {
      const { file } = admission.files[0];
      ctx.violations.push({
        file,
        line: 1,
        rule: 'C1',
        unit: admission.id,
        detail: `storage reader ${prerequisite}`,
      });
      continue;
    }
    active.push(admission.id);
    for (const { file, units: names } of admission.files) {
      for (const name of names) units.add(`${file}#${name}`);
    }
    for (const { file, unit, sink } of admission.sinkEdges) edges.add(`${file}#${unit}->${sink}`);
  }
  ctx.telemetry.c1Admissions = active.length;

  // The unit must be the file's own top-level declaration of that name, never a nested namesake.
  const admittedName = (fact, unit) => {
    if (!unit || active.length === 0) return null;
    const name = unitName(unit, fact.sourceFile);
    if (!name || fact.declarations.get(name) !== unit) return null;
    return units.has(`${fact.file}#${name}`) ? `${fact.file}#${name}` : null;
  };
  ctx.c1Admitted = (fact, unit) => admittedName(fact, unit) !== null;
  ctx.c1AdmittedEdge = (fact, caller, sinkKey) => {
    const key = admittedName(fact, caller);
    return key !== null && edges.has(`${key}->${sinkKey}`);
  };
}

function bundleMatches(graph, admission) {
  return admission.files.every(({ file, sha256: expected }) => {
    const sourceFile = graph.sourceFileOf(file);
    return sourceFile !== null && sourceFile !== undefined && sha256(sourceFile.text) === expected;
  });
}

// Presence in the merge's first parent prevents a later change from making A1 dormant again.
export function installA1ResetAdmission(ctx, base, admission) {
  const { files, id, seedImport } = admission;
  const basePresent = files.some(({ file }) => base?.has(file));
  if (!basePresent && !files.some(({ file }) => ctx.sources.has(file))) return false;

  for (const { file, sha256: expected } of files) {
    const before = base?.get(file);
    const after = ctx.graph.sourceFileOf(file)?.text;
    const baseMismatch = basePresent && (before === undefined || sha256(before) !== expected);
    if (baseMismatch || after === undefined || sha256(after) !== expected) {
      const side = baseMismatch ? 'base' : 'candidate';
      ctx.violations.push({
        file,
        line: 1,
        rule: 'C1',
        unit: id,
        detail: `A1 reset ${side} does not match the complete reviewed image`,
      });
      return false;
    }
  }

  const graph = ctx.seedTls?.graph ?? ctx.graph;
  const seedEdges = [...moduleEdges(graph, seedImport.file)].filter(([, { targets }]) =>
    targets.some(target => reachesSeedClosure(graph, target, false))
  );
  const [node, edge] = seedEdges[0] ?? [];
  if (
    seedEdges.length !== 1 ||
    edge.specifier !== seedImport.specifier ||
    edge.targets.length !== 1 ||
    edge.targets[0] !== seedImport.target
  ) {
    ctx.violations.push({
      file: seedImport.file,
      line: 1,
      rule: 'R-a',
      unit: id,
      detail: 'A1 reset must have exactly one seed-only import resolving to the disposable client',
    });
    return false;
  }
  ctx.a1ResetSeedNode = node;
  ctx.contracts = [...ctx.contracts, ...admission.contracts];
  return true;
}
