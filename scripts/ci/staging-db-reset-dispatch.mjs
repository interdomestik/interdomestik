import { execFileSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { claimReset } from './staging-db-reset-control.mjs';
import { orderedLedgerDigest } from './runtime-attestation/a1-staging-authority.mjs';
import { requireReset, resetApproval, resetDispatchIdentity, stagingResetAdmission } from './staging-db-reset.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const requireDatabase = createRequire(new URL('../../packages/database/package.json', import.meta.url));
const sha256 = value => createHash('sha256').update(value).digest('hex');

export function exactCheckout() {
  return execFileSync('/usr/bin/git', ['rev-parse', '--verify', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
}

export async function preparedReset(options) {
  const head = exactCheckout();
  resetDispatchIdentity(options.env, head, options.mode);
  const { require: loadTs } = await import('tsx/cjs/api');
  const { readReleaseJournal } = loadTs('../../packages/database/src/release-migration-journal.ts', import.meta.url);
  const { validatePg17FreshJournal } = loadTs('../../packages/database/src/staging-pg17-fresh-release.ts', import.meta.url);
  const folder = resolve(root, 'packages/database/drizzle');
  const journal = readReleaseJournal(folder, resolve(folder, 'contract-phases.json'), {
    candidateRoot: folder, policyRoot: folder,
  });
  validatePg17FreshJournal(journal);
  const prepared = {
    ...options, head, target: structuredClone(options.target),
    journal: { journalSha256: journal.journalSha256, ledgerSha256: orderedLedgerDigest(journal.entries),
      sqlSha256: sha256(JSON.stringify(journal.migrations.map(migration => migration.hash))) },
    releaseJournal: journal,
    evidence: structuredClone(options.evidence),
  };
  const { packet } = resetApproval({ ...prepared, now: prepared.now ?? Date.now });
  const evidence = Object.fromEntries(
    ['tables', 'catalog', 'closure', 'authority', 'preserved', 'data', 'ledger'].map(
      key => [key, prepared.evidence?.[key]]
    )
  );
  requireReset(!Object.keys(process.env).some(key => key.startsWith('PG')) &&
    Object.values(evidence).every(value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value)) &&
    evidence.preserved === packet.preservationSha256 &&
    sha256(JSON.stringify(evidence)) === packet.preStateSha256);
  const ca = new X509Certificate(prepared.target.caPem);
  requireReset(ca.ca && sha256(ca.raw) === prepared.target.caFingerprint &&
    Date.parse(ca.validFrom) <= Date.now() && Date.now() < Date.parse(ca.validTo));
  return { ...prepared, evidence };
}

export async function withResetBackend(prepared, admission, mode, postgres, work) {
  const { lease, packet, target } = admission;
  const { require: loadTs } = await import('tsx/cjs/api');
  const { withProtectedResetSession } = loadTs('../../packages/database/src/staging-pg17-reset/session.ts', import.meta.url);
  requireReset(Date.now() < lease.expiresAt);
  return withProtectedResetSession({
    host: target.host, port: target.port, database: target.database, ca: target.caPem,
    username: target[mode].name, password: lease.password,
  }, postgres, async session => {
    const provenanceKey = Buffer.from(lease.provenanceKeyHex, 'hex');
    try {
      return await work(session, { target, evidence: prepared.evidence, journal: prepared.releaseJournal,
        ledgerCount: packet.ledgerCount, grantDefinitionSha256: packet.grantDefinitionSha256,
        markerState: packet.markerState, markerSha256: packet.markerSha256,
        deadline: lease.expiresAt, provenanceKey, signal: prepared.signal });
    } finally {
      provenanceKey.fill(0);
    }
  });
}

/** Internal implementation. The checked-in CLI deliberately has no route to it. */
export async function executeApprovedReset(options) {
  try {
    const prepared = await preparedReset({ ...options, mode: 'executor' });
    const { require: loadTs } = await import('tsx/cjs/api');
    const { runProtectedReset } = loadTs('../../packages/database/src/staging-pg17-reset/protected.ts', import.meta.url);
    const admission = await claimReset(prepared);
    try {
      return await withResetBackend(prepared, admission, 'executor', requireDatabase('postgres'),
        (sql, request) => runProtectedReset(sql, request, admission.controller));
    } finally {
      await admission.finish();
    }
  } catch {
    return { state: 'HOLD', code: 'RESET_EXECUTION_REFUSED' };
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let disposition = 'RESET_DISPATCH_REFUSED';
  try {
    resetDispatchIdentity(process.env, exactCheckout(), 'executor');
    disposition = stagingResetAdmission(process.env);
  } catch {
    // The checked-in command can report only refusal or HOLD.
  }
  console.error(disposition);
  process.exitCode = 1;
}
