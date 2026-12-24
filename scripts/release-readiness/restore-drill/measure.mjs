// Restore drill: judges what came back. Pure: no clock, file, process or database access.

/** Approved by the owner on 2026-11-17 (docs/engineering/DB-BASELINE.md, part 9), in seconds. */
export const OBJECTIVES = Object.freeze({
  databasePoint: 15 * 60,
  documentPoint: 24 * 60 * 60,
  recoveryTime: 4 * 60 * 60,
});

const seconds = milliseconds => Math.round(milliseconds) / 1000;

/**
 * Compares the payments a person could prove from receipts (`witness`, in order, each with the time
 * its confirmation was acknowledged) with the references that the restored database holds.
 */
export function comparePayments(witness, recovered, lostFrom) {
  const known = new Map(witness.map((payment, index) => [payment.reference, index]));
  const present = new Set(recovered);
  const last = witness.findLastIndex(payment => present.has(payment.reference));
  return {
    confirmed: witness.length,
    recovered: present.size,
    duplicates: recovered.length - present.size,
    unknown: [...present].filter(reference => !known.has(reference)).length,
    // A gap is a missing payment that is older than a recovered one: never acceptable.
    gaps: witness.slice(0, last + 1).filter(payment => !present.has(payment.reference)).length,
    lost: witness.slice(last + 1).map(payment => payment.reference),
    pointSeconds: last < 0 ? null : seconds(lostFrom - witness[last].acknowledgedAt),
  };
}

/** Both arguments map a table name to its row count and content digest. */
export function compareTables(before, after) {
  const names = new Set([...Object.keys(before), ...Object.keys(after)]);
  const different = [...names].filter(
    name => before[name]?.rows !== after[name]?.rows || before[name]?.digest !== after[name]?.digest
  );
  return {
    tables: Object.keys(before).length,
    rows: Object.values(before).reduce((sum, table) => sum + table.rows, 0),
    different: different.sort((left, right) => left.localeCompare(right)),
  };
}

/** `copied` maps an object key to the digest that the copy holds. */
export function compareDocuments(witness, copied, lostFrom) {
  const covered = witness.filter(payment => Object.hasOwn(copied, payment.documentKey));
  const damaged = covered.filter(payment => copied[payment.documentKey] !== payment.documentSha256);
  const newest = Math.max(...covered.map(payment => payment.acknowledgedAt));
  return {
    stored: witness.length,
    recovered: covered.length,
    damaged: damaged.length,
    pointSeconds: covered.length === 0 ? null : seconds(lostFrom - newest),
  };
}

const within = (value, limit) => Number.isFinite(value) && value >= 0 && value <= limit;

/** Every line must hold; a missing measurement is never a pass. */
export function judgeDrill(drill) {
  const { payments, tables, documents, replay, configuration, access, recoverySeconds } = drill;
  const checks = {
    'database recovery point': within(payments.pointSeconds, OBJECTIVES.databasePoint),
    'document recovery point': within(documents.pointSeconds, OBJECTIVES.documentPoint),
    'recovery time': within(recoverySeconds, OBJECTIVES.recoveryTime),
    'payments came back in order, once': [
      payments.gaps,
      payments.duplicates,
      payments.unknown,
    ].every(count => count === 0),
    'some payment was confirmed and recovered': payments.recovered > 0,
    'lost payments were entered again exactly once':
      replay.first === payments.lost.length && replay.second === 0 && replay.totalMatches === true,
    'every other table is unchanged': tables.tables > 0 && tables.different.length === 0,
    'documents came back undamaged': documents.recovered > 0 && documents.damaged === 0,
    'configuration and keys came back': configuration === true,
    'the tenant login works and sees nothing without a tenant':
      access.withoutTenant === 0 && access.withTenant > 0,
  };
  const failed = Object.keys(checks).filter(name => checks[name] !== true);
  return { passed: failed.length === 0, failed, checks };
}
