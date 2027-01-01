export type RuntimeGrantRegistration = {
  kind: 'acl-replacement' | 'reviewed-false-positive';
  sha256: string;
  reason: string;
};

export const runtimeGrantRegistrations: ReadonlyMap<string, RuntimeGrantRegistration> = new Map([
  [
    'packages/database/drizzle/0116_wp15_runtime_grants.sql',
    {
      kind: 'acl-replacement',
      sha256: 'e58525a9b7a66ccb2cae0326fc60e46e72dc0d9634fe45f9b5513605b571365c',
      reason: 'Reviewed historical runtime grant provisioner and reapplication.',
    },
  ],
  [
    'packages/database/drizzle/0117_p0001_platform_jwt_exp.sql',
    {
      kind: 'acl-replacement',
      sha256: 'ce4b8c133d05ed7ea341463586615a8e618c63cc4ec9b1573ba84404953a9efc',
      reason: 'P0001 preserves the complete grant list with one database-local platform default.',
    },
  ],
  [
    'packages/database/drizzle/0118_wp09_import_assignment_capacity.sql',
    {
      kind: 'reviewed-false-positive',
      sha256: '9ad8d76195b82373a95d96c00bc477f7d72e69ecd07261ef3e8d7ec79ffb25a1',
      reason:
        'Invokes triggers and revokes privileges on dormant objects without replacing runtime grants.',
    },
  ],
  [
    'packages/database/drizzle/0119_wp07_dormant_membership_periods.sql',
    {
      kind: 'reviewed-false-positive',
      sha256: 'bd37c5ee3b4330dcdee783938d2d53f72e29921a175a53a88de16235d9abe9db',
      reason:
        'Clears and checks effective privileges only on the new dormant membership periods table.',
    },
  ],
  [
    'packages/database/drizzle/0120_wp07_prior_paid_list_revisions.sql',
    {
      kind: 'reviewed-false-positive',
      sha256: 'cc51116e6e9c72f168911338b1bd580ddbda45cccce78b503daaa7a0d1dde85c',
      reason:
        'Clears and checks effective privileges on the new dormant prior-paid list revision table.',
    },
  ],
  [
    'packages/database/drizzle/0121_office_agent_contact_requests.sql',
    {
      kind: 'acl-replacement',
      sha256: '5ff3d01a42d4c477a369dd5f49c1d707c3ec755092cd408877d5c22f0de13c74',
      reason: 'Replaces and reapplies runtime grants for the tenant-scoped contact request table.',
    },
  ],
  [
    'packages/database/drizzle/0122_office_vehicle_transition_evidence.sql',
    {
      kind: 'acl-replacement',
      sha256: '62091ced864fde6345dbb1bb431111b4536354376beb0c523558914c4559316a',
      reason:
        'Extends the runtime grant provisioner with the guarded vehicle evidence INSERT and revoke columns.',
    },
  ],
  [
    'packages/database/drizzle/0124_wp14_membership_renewal_notices.sql',
    {
      kind: 'acl-replacement',
      sha256: '5e2ef4f71daf96276a756fdc133ea81d136cb1c12b79ba02b8f00ef796778a0c',
      reason:
        'Extends the runtime grant provisioner with the tenant-scoped membership renewal notice table.',
    },
  ],
  [
    'packages/database/drizzle/0125_wp08_dormant_payment_facts.sql',
    {
      kind: 'acl-replacement',
      sha256: '6a72d71d6f2a48d883f4f3bfa3d5290e823eb1a5047c9a5de3450dc3ed3387ad',
      reason:
        'Admits SELECT and INSERT on the six scoped payment relations through the runtime provisioner.',
    },
  ],
  [
    'packages/database/drizzle/0126_k1_pilot_role_writer.sql',
    {
      kind: 'acl-replacement',
      sha256: 'a5d5d72ee3f4e16179935c8c79fdc386c091b6c6149c08fb7db85b7594bae6cf',
      reason:
        'Protects K1 binding and receipt relations during runtime reprovisioning while preserving both predecessor role-store ACLs.',
    },
  ],
  [
    'packages/database/drizzle/0127_wp18_import_decisions.sql',
    {
      kind: 'acl-replacement',
      sha256: '9ec480d4197a76d49ed8e272f345bd5d6749acde91be420860c5988574eb97c7',
      reason:
        'Applies the scoped prior-paid list, receipt and revision grants through the existing provisioner.',
    },
  ],
  [
    'packages/database/drizzle/0128_member_sign_in_fence.sql',
    {
      kind: 'acl-replacement',
      sha256: 'a372e90ee6b88c1abae6b71079c00db9dddf62a9776c4a710eff70bfdde735ad',
      reason: 'Reapplies runtime grants and attests owner-only fence access and the auth guards.',
    },
  ],
  [
    'packages/database/drizzle/0129_office_registration.sql',
    {
      kind: 'acl-replacement',
      sha256: 'd02fb575aabb51f923674ba35c8f7646269c85b86fb834d70362ee2e68dff24a',
      reason: 'Reconciles the two WP18 revision policy role lists after validated runtime grants.',
    },
  ],
  [
    'packages/database/drizzle/0130_wp13c_privacy_requests.sql',
    {
      kind: 'acl-replacement',
      sha256: '45b766c046b8033a21c846d7c792a2619e99249dcff117c079083b68ae753e70',
      reason:
        'Installs the five private privacy relations and their exact ownership and command ACLs.',
    },
  ],
  [
    'packages/database/drizzle/0131_wp13c_privacy_read_rights.sql',
    {
      kind: 'acl-replacement',
      sha256: 'e28816772fd7fc84cd364505bd6bffc4516633909189924219288e4267e31a86',
      reason:
        'Applies the approved column ACLs and SELECT policies to the two dedicated privacy roles.',
    },
  ],
  [
    'packages/database/drizzle/0132_wp12_recipient_proof.sql',
    {
      kind: 'acl-replacement',
      sha256: 'a661b964501f551feb22d429b63f1c13af9289af6a944ca267357121d933b98f',
      reason:
        'Admits assigned-staff proof reads and bounded inserts while triggers own the manifest and state.',
    },
  ],
  [
    'packages/database/drizzle/0133_wp11_delivery_outcomes.sql',
    {
      kind: 'acl-replacement',
      sha256: 'fbe320fd799f5b500beb07990dce71c402992a4b922eec499cd7c0c17bcd511b',
      reason: 'Admits the tenant delivery outcome projection and writes the trigger validates.',
    },
  ],
  [
    'packages/database/drizzle/0134_wp13c_privacy_copy.sql',
    {
      kind: 'acl-replacement',
      sha256: 'f49d6e8a8cc72e9ccad513a41567ba74737a27de12364d32edd4bb9ce67fc7b9',
      reason:
        'Applies the approved copy columns, lock-only columns and command ACLs to the privacy roles.',
    },
  ],
  [
    'packages/database/drizzle/0135_wp11_sponsor_mail_outcomes.sql',
    {
      kind: 'reviewed-false-positive',
      sha256: '9faf27e60b67272f68c8b31ce66eab8dcd246817236b7a23418e65430a37469a',
      reason:
        'The sponsor hold changes rows and CHECKs and drops both temporary owner policies. The sponsor hold RLS proof compares table ownership, ACLs, policies and the runtime provisioner before and after 0135.',
    },
  ],
  [
    'packages/database/drizzle/0136_wp07_lead_payment_sale.sql',
    {
      kind: 'acl-replacement',
      sha256: 'd923015f7fbf6c61b14f528a933d76720d6b56ad5806a0c25c719f23d3ba6fbe',
      reason:
        'Lets the privacy owner read the sale link of a lead payment. The DO block replaces one privacy inventory row and drops its temporary owner policy.',
    },
  ],
]);
