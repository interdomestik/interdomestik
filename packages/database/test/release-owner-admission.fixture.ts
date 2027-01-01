import type { MigrationExecutionSql } from '../src/migration-execution-contracts';
import {
  k1OfficeRoutines,
  k1PolicyAndPrivilegeShapeAfterOffice,
  k1PolicyAndPrivilegeShapeAfterPrivacyRights,
  k1Routines,
} from '../src/release-k1-pins';
import { readReleaseJournal as readStagingJournal } from '../src/release-migration-journal';
import { officeOwnerRoutines } from '../src/release-office-owner-pins';
import { verifyPrivacyOwnerRights } from '../src/release-privacy-owner-admission';
import { privacyOwnerRoutinesAfter0134 } from '../src/release-privacy-owner-pins';
import { readReleaseJournal } from '../src/release-runtime-grants-migrations';
import { wp08OwnerRoutines } from '../src/release-wp08-owner-pins';
import { folder, policy } from './pg/release-migration-journal.fixture';

export const inconsistent = /PUBLIC_FOREIGN_OWNER_LEDGER_INCONSISTENT/u;
export const unadmitted = { message: 'PUBLIC_FOREIGN_OWNER_UNADMITTED' };

export function verifyPrivacyRights(ledger: number, role_count: number, rights = 'e'.repeat(32)) {
  const sql = (() => Promise.resolve([{ role_count, rights }])) as unknown as MigrationExecutionSql;
  return verifyPrivacyOwnerRights(sql, ledger);
}

export const releaseOwnerIdentities = {
  wp12: 7,
  wp08: wp08OwnerRoutines.length,
  k1: k1Routines.length + k1OfficeRoutines.length,
  office: officeOwnerRoutines.length,
  privacy: privacyOwnerRoutinesAfter0134.length,
  privacyMapRevision: 134,
};

export function readOwnerAdmissionJournal() {
  return readReleaseJournal(folder, policy, { candidateRoot: folder, policyRoot: folder });
}

export function readFreshAdmissionJournal() {
  return readStagingJournal(folder, policy, { candidateRoot: folder, policyRoot: folder });
}

export function withDivergentAnchorTimestamp(
  entries: ReturnType<typeof readOwnerAdmissionJournal>['entries'],
  anchorIdx: number
) {
  return entries.map(entry =>
    entry.idx === anchorIdx ? { ...entry, when: entry.when + 1 } : entry
  );
}

export const k1Environments = ['stock', 'supabaseShaped'] as const;

export function k1OfficeCatalog(environment: (typeof k1Environments)[number]) {
  return {
    environment,
    office: true,
    policies: k1PolicyAndPrivilegeShapeAfterOffice.policies[environment],
    privileges: k1PolicyAndPrivilegeShapeAfterOffice.privileges,
  };
}

export function afterPrivacyRightsCatalog(catalog: ReturnType<typeof k1OfficeCatalog>) {
  return {
    ...catalog,
    policies: k1PolicyAndPrivilegeShapeAfterPrivacyRights.policies[catalog.environment],
    privileges: k1PolicyAndPrivilegeShapeAfterPrivacyRights.privileges,
  };
}
