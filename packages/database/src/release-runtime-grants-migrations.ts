import { readReleaseJournal as readJournal, sha256 } from './release-migration-journal';

// Every migration that replaces and reapplies the complete grant list has its own ACL boundary.
export const runtimeGrantsMigrationTags: readonly string[] = Object.freeze([
  '0116_wp15_runtime_grants',
  '0117_p0001_platform_jwt_exp',
  '0121_office_agent_contact_requests',
  '0122_office_vehicle_transition_evidence',
  '0124_wp14_membership_renewal_notices',
  '0125_wp08_dormant_payment_facts',
  '0126_k1_pilot_role_writer',
  '0127_wp18_import_decisions',
  '0128_member_sign_in_fence',
  '0129_office_registration',
  '0130_wp13c_privacy_requests',
  '0131_wp13c_privacy_read_rights',
  '0132_wp12_recipient_proof',
  '0133_wp11_delivery_outcomes',
  '0134_wp13c_privacy_copy',
  '0136_wp07_lead_payment_sale',
]);

export const unregisteredRuntimeGrantsBoundary = 'RUNTIME_GRANTS_BOUNDARY_UNREGISTERED';

export function assertKnownRuntimeGrantsPins(pins: Readonly<Record<string, unknown>> = {}) {
  if (Object.keys(pins).some(tag => !runtimeGrantsMigrationTags.includes(tag)))
    throw new Error(unregisteredRuntimeGrantsBoundary);
}

export function readReleaseJournal(...args: Parameters<typeof readJournal>) {
  const journal = readJournal(...args);
  return {
    ...journal,
    registrySha256: sha256(
      JSON.stringify({
        contractRegistrySha256: journal.registrySha256,
        runtimeGrantsMigrationTags,
      })
    ),
  };
}
