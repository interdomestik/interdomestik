// Restore drill: judges what came back. Pure: no clock, file, process or database access.

/** Approved by the owner on 2026-11-17 (docs/engineering/DB-BASELINE.md, part 9), in seconds. */
export const OBJECTIVES = Object.freeze({
  databasePoint: 15 * 60,
  documentPoint: 24 * 60 * 60,
  recoveryTime: 4 * 60 * 60,
});

const seconds = milliseconds => Math.round(milliseconds) / 1000;

const PAYMENT_FIELDS = ['amountMinor', 'documentKey', 'documentSha256'];
/** A field that is absent on either side is a difference. */
const samePayment = (left, right) =>
  PAYMENT_FIELDS.every(field => left[field] !== undefined && left[field] === right[field]);

/** The references that are not exactly one equal payment on both sides, in the order of the name. */
export function differingPayments(witness, ledger) {
  const names = new Set([...witness, ...ledger].map(payment => payment.reference));
  return [...names]
    .filter(name => {
      const sides = [witness, ledger].map(side => side.filter(row => row.reference === name));
      return sides.some(rows => rows.length !== 1) || !samePayment(sides[0][0], sides[1][0]);
    })
    .sort((left, right) => left.localeCompare(right));
}

/**
 * Compares the payments a person could prove from receipts (`witness`, in order, each with the time
 * its confirmation was acknowledged) with the rows that the restored database holds, one by one.
 */
export function comparePayments(witness, recovered, lostFrom) {
  const known = new Map(witness.map(payment => [payment.reference, payment]));
  const rows = recovered.filter(row => known.has(row.reference));
  const present = new Set(recovered.map(row => row.reference));
  const last = witness.findLastIndex(payment => present.has(payment.reference));
  return {
    confirmed: witness.length,
    recovered: present.size,
    duplicates: recovered.length - present.size,
    unknown: [...present].filter(reference => !known.has(reference)).length,
    changed: rows.filter(row => !samePayment(known.get(row.reference), row)).length,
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
    different: different.toSorted((left, right) => left.localeCompare(right)),
  };
}

/**
 * `copied` maps an object key to the digest that the copy holds. The loss is counted from the oldest
 * document that did not come back whole; a newer one that did says nothing about it.
 */
export function compareDocuments(witness, copied, lostFrom) {
  const present = payment => Object.hasOwn(copied, payment.documentKey);
  const covered = witness.filter(present);
  const lost = witness.filter(payment => copied[payment.documentKey] !== payment.documentSha256);
  const last = witness.findLastIndex(present);
  const oldest = Math.min(lostFrom, ...lost.map(payment => payment.acknowledgedAt));
  return {
    stored: witness.length,
    recovered: covered.length,
    damaged: lost.filter(present).length,
    gaps: witness.slice(0, last + 1).filter(payment => !present(payment)).length,
    lost: lost.length,
    pointSeconds: witness.length === 0 ? null : seconds(lostFrom - oldest),
  };
}

const within = (value, limit) => Number.isFinite(value) && value >= 0 && value <= limit;

/** Every line must hold; a missing measurement is never a pass. */
export function judgeDrill(drill) {
  const { payments, tables, documents, replay, configuration, access, recoverySeconds } = drill;
  const { cleanup } = drill;
  const checks = {
    'database recovery point': within(payments.pointSeconds, OBJECTIVES.databasePoint),
    'document recovery point': within(documents.pointSeconds, OBJECTIVES.documentPoint),
    'recovery time': within(recoverySeconds, OBJECTIVES.recoveryTime),
    'payments came back in order, once': [
      payments.gaps,
      payments.duplicates,
      payments.unknown,
    ].every(count => count === 0),
    'each recovered payment is unchanged': payments.changed === 0,
    'some payment was confirmed and recovered': payments.recovered > 0,
    'lost payments were entered again exactly once':
      replay.first === payments.lost.length &&
      replay.second === 0 &&
      replay.different?.length === 0,
    'every other table is unchanged': tables.tables > 0 && tables.different.length === 0,
    'documents came back undamaged and without a gap':
      documents.recovered > 0 && documents.damaged === 0 && documents.gaps === 0,
    'configuration and keys came back': configuration === true,
    'the tenant login works and sees nothing without a tenant':
      access.withoutTenant === 0 && access.withTenant > 0,
    'everything the drill created was removed': cleanup?.length === 0,
  };
  const failed = Object.keys(checks).filter(name => checks[name] !== true);
  return { passed: failed.length === 0, failed, checks };
}
