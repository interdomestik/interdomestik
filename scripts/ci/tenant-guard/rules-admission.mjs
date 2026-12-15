// Tenant guard stage: reviewed C1 admissions (see c1-admissions.mjs). An admission activates only
// for its complete, byte-identical bundle, and then names exact top-level units and sink edges.

import { A1_RESET_PREFIX } from './a1-reset-admission.mjs';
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

function resetDigests(
  sources = new Map(),
  inventory = sources,
  textOf = file => sources.get(file)
) {
  const digests = new Map();
  // The tree inventory catches extra tracked entries, including non-source files. The source
  // scan also sees unexpected checkout sources that aren't in that inventory.
  for (const entries of new Set([sources, inventory])) {
    for (const file of entries.keys()) {
      if (!file.startsWith(A1_RESET_PREFIX) || digests.has(file)) continue;
      const text = textOf(file);
      digests.set(file, text === undefined ? null : sha256(text));
    }
  }
  return digests;
}

function resetMismatch(digests, { files }) {
  const changed = files.find(({ file, sha256: expected }) => digests.get(file) !== expected);
  if (changed) return changed.file;
  if (digests.size === files.length) return null;
  return [...digests.keys()].find(file => !files.some(entry => entry.file === file));
}

function resetImage(digests, predecessor, successor) {
  if (digests.size === 0) return {};
  const mismatch = resetMismatch(digests, predecessor);
  if (!mismatch) return { admission: predecessor };
  if (!resetMismatch(digests, successor)) return { admission: successor };
  return { mismatch };
}

// Only the reviewed predecessor can land on a dormant base. Once the exact successor lands,
// no later merge can remove it or restore the predecessor.
export function installA1ResetAdmission(ctx, schema, [predecessor, successor]) {
  const reject = (file, detail) => {
    ctx.violations.push({ file, line: 1, rule: 'C1', unit: predecessor.id, detail });
    return null;
  };
  const base = resetImage(
    resetDigests(schema?.base?.sources, schema?.base?.files),
    predecessor,
    successor
  );
  if (base.mismatch)
    return reject(base.mismatch, 'A1 reset base does not match the complete reviewed image');
  const candidate = resetImage(
    resetDigests(ctx.sources, schema?.candidate?.files, file => ctx.graph.sourceFileOf(file)?.text),
    predecessor,
    successor
  );
  if (candidate.mismatch)
    return reject(
      candidate.mismatch,
      'A1 reset candidate does not match the complete reviewed image'
    );

  const admission = candidate.admission;
  const { file } = predecessor.seedImport;
  if (!admission && base.admission)
    return reject(file, 'A1 reset candidate does not match the complete reviewed image');
  if (!admission) return null;
  if (!base.admission && admission === successor)
    return reject(file, 'A1 reset candidate requires the reviewed predecessor on the base');
  if (base.admission === successor && admission === predecessor)
    return reject(file, 'A1 reset candidate cannot restore the reviewed predecessor');

  const { id, seedImport } = admission;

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
    return null;
  }
  ctx.a1ResetSeedNode = node;
  ctx.contracts = [...ctx.contracts, ...admission.contracts];
  return admission;
}
