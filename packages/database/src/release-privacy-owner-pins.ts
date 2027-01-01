import type { JournalEntry } from './release-migration-journal';

export const privacyRequestsAnchor = {
  idx: 130,
  tag: '0130_wp13c_privacy_requests',
  when: 1798318358927,
  hash: '45b766c046b8033a21c846d7c792a2619e99249dcff117c079083b68ae753e70',
} satisfies JournalEntry;
export const privacyReadRightsAnchor = {
  idx: 131,
  tag: '0131_wp13c_privacy_read_rights',
  when: 1798354976482,
  hash: 'e28816772fd7fc84cd364505bd6bffc4516633909189924219288e4267e31a86',
} satisfies JournalEntry;

export const recipientProofAnchor = {
  idx: 132,
  tag: '0132_wp12_recipient_proof',
  when: 1798375596892,
  hash: 'a661b964501f551feb22d429b63f1c13af9289af6a944ca267357121d933b98f',
  gapClassifierDefinition: '4800cb033f2ce5dddb3cf89ebb80acac',
} as const;

// Every right and policy of the privacy roles, measured alike on PostgreSQL 16 and 17, stock and Supabase-shaped, empty and filled.
export const privacyRightsAfter0130 = '5db1806e66dc473a7b30ba3dde3305ff';
export const privacyRightsAfter0131 = '57d6ca0561b39ed629ba60bfb5a81933';

// 0132 keeps the existing routine ACL, removes its temporary schema grant, and adds no
// persistent ACL entries or policies for the four privacy roles.
export const privacyRightsAfter0132 = '57d6ca0561b39ed629ba60bfb5a81933';

export const deliveryOutcomesAnchor = {
  idx: 133,
  tag: '0133_wp11_delivery_outcomes',
  when: 1798471630261,
  hash: 'fbe320fd799f5b500beb07990dce71c402992a4b922eec499cd7c0c17bcd511b',
  gapClassifierDefinition: 'f5f0c7ac2e0aaf0335f15649fa1789c6',
} as const;

// Rights 57d6ca0561b39ed629ba60bfb5a81933 measured alike on PostgreSQL 16 and 17 after 0133.
export const privacyRightsAfter0133 = privacyRightsAfter0132;

export const privacyOwner = 'interdomestik_privacy_owner';
export const privacyLookup = 'interdomestik_privacy_lookup';
export const privacyCapabilityRoles = [
  privacyOwner,
  privacyLookup,
  'interdomestik_privacy_operator',
  'interdomestik_privacy_approver',
] as const;

// Existing 0130 definitions from the SQL-managed object registry. Recheck them with the
// release search path on the target PostgreSQL versions before approving the release.
export const privacyOwnerRoutines = [
  {
    signature: 'public.privacy_entry_failure(text)',
    owner: privacyOwner,
    definition: '828c3de0df8ec8d0e3ae0712f6cb566a',
    executors: [],
  },
  {
    signature: 'public.privacy_file_holders(text)',
    owner: privacyLookup,
    definition: 'd811f60c4a683593d71f9939717d4da8',
    executors: ['interdomestik_privacy_owner'],
  },
  {
    signature: 'public.privacy_foreign_keys()',
    owner: privacyOwner,
    definition: '2f319e66ceffff2d333dac459b1625e2',
    executors: [],
  },
  {
    signature: 'public.privacy_map_gaps()',
    owner: privacyOwner,
    definition: 'ea77da8c71e5a032d52133788054e1c9',
    executors: [],
  },
  {
    signature: 'public.privacy_open(text, text, text, text, text[], text)',
    owner: privacyOwner,
    definition: 'eef7b3c90746882967e001ac608e3812',
    executors: ['interdomestik_privacy_operator'],
  },
  {
    signature: 'public.privacy_policy_runs(text)',
    owner: privacyLookup,
    definition: '992a66a1009694ff3068a5203b5afeac',
    executors: ['interdomestik_privacy_owner'],
  },
  {
    signature: 'public.privacy_record_role_check(text, integer, integer)',
    owner: privacyOwner,
    definition: '2a37139c5b105febf2c6a7b17674a68f',
    executors: ['interdomestik_privacy_approver'],
  },
  {
    signature: 'public.privacy_review(text)',
    owner: privacyOwner,
    definition: '6cf0164223b36fb9a83ae65ce18e9693',
    executors: ['interdomestik_privacy_approver', 'interdomestik_privacy_operator'],
  },
  {
    signature: 'public.privacy_scope(text)',
    owner: privacyOwner,
    definition: '545632dd109b5e5602b491229aad0c50',
    executors: [],
  },
  {
    signature: 'public.privacy_session(text)',
    owner: privacyOwner,
    definition: '812588a327e8c3c48b0efe10fe72ec7f',
    executors: [],
  },
  {
    signature: 'public.privacy_stops(text)',
    owner: privacyOwner,
    definition: '48e38cfd262ddbfaf02c0067c9aa6e9e',
    executors: [],
  },
  {
    signature: 'public.privacy_unassigned(text)',
    owner: privacyLookup,
    definition: '9c7ceac7997cc35b346b2f09685cfaf8',
    executors: ['interdomestik_privacy_owner'],
  },
  {
    signature: 'public.privacy_unproven(text)',
    owner: privacyOwner,
    definition: '259dae17fe22d6d1ed85d8ca3a5d1792',
    executors: [],
  },
  {
    signature: 'public.privacy_use_role_check(text)',
    owner: privacyOwner,
    definition: '6ba5170a720801df79934c59e25bc7d7',
    executors: [],
  },
  {
    signature: 'public.privacy_verification_keys(text)',
    owner: privacyLookup,
    definition: '3cb76da6343dd4c9f12c1b7c54bc69df',
    executors: ['interdomestik_privacy_owner'],
  },
] as const;

// Unmeasured values deliberately fail release admission until the PostgreSQL catalog proof.
export const privacyCopyAnchor = {
  idx: 134,
  tag: '0134_wp13c_privacy_copy',
  when: 1798581600000,
  hash: 'f49d6e8a8cc72e9ccad513a41567ba74737a27de12364d32edd4bb9ce67fc7b9',
  gapClassifierDefinition: '5a033cd61f6b66791aa425b151d4b229',
} as const;
export const privacyRightsAfter0134 = '1b1dca6b58dbf85fe6f715dc585c99f2';

export const sponsorMailOutcomesAnchor = {
  idx: 135,
  tag: '0135_wp11_sponsor_mail_outcomes',
  when: 1798715703706,
  hash: '9faf27e60b67272f68c8b31ce66eab8dcd246817236b7a23418e65430a37469a',
} as const;

// 0136 lets the privacy owner read one more column. Its rights still hold the value measured after
// 0134, which refuses release admission until the PostgreSQL catalog proof measures them.
export const leadPaymentSaleAnchor = {
  idx: 136,
  tag: '0136_wp07_lead_payment_sale',
  when: 1798784725427,
  hash: 'd923015f7fbf6c61b14f528a933d76720d6b56ad5806a0c25c719f23d3ba6fbe',
} as const;
export const privacyRightsAfter0136 = '1b1dca6b58dbf85fe6f715dc585c99f2';

const privacyCopyReplacements = [
  {
    signature: 'public.privacy_entry_failure(text)',
    executors: [],
    definition: '387ea8b89ae81dfd65445f7b98578df3',
  },
  {
    signature: 'public.privacy_scope(text)',
    executors: [],
    definition: '36f7ff093ec34e855b5a2b6d896ce7c6',
  },
  {
    signature: 'public.privacy_review(text)',
    executors: ['interdomestik_privacy_approver', 'interdomestik_privacy_operator'],
    definition: 'ff08daecd5f567dd380584ed07815876',
  },
  {
    signature: 'public.privacy_record_role_check(text, integer, integer)',
    executors: ['interdomestik_privacy_approver'],
    definition: 'ef20001cddf0e3a2ce0812577163fffa',
  },
  {
    signature: 'public.privacy_use_role_check(text, integer, text)',
    executors: [],
    definition: 'a9f8ee767360d54fa3aae60417e4c2bf',
  },
  {
    signature: 'public.privacy_record_role_check(text, integer, integer, text, uuid)',
    executors: ['interdomestik_privacy_approver'],
    definition: 'f8bdaa9b1c139f57e127f996f75c0c18',
  },
  {
    signature: 'public.privacy_approve(text, text, text, text[])',
    executors: ['interdomestik_privacy_approver'],
    definition: '9408cbda0a110c2e525d36ddef37d9b2',
  },
  {
    signature: 'public.privacy_export(text)',
    executors: ['interdomestik_privacy_operator'],
    definition: '3d1f5117d2ea94a24f49fa62db98f37b',
  },
] as const;

const privacyCopyHolder = {
  signature: 'public.privacy_file_holders(text)',
  owner: privacyLookup,
  definition: '5bf6922d21585b7652540e1c5af44d25',
  executors: ['interdomestik_privacy_owner'],
} as const;

export const privacyOwnerRoutinesAfter0134 = [
  ...privacyOwnerRoutines.filter(
    ({ signature }) =>
      signature !== 'public.privacy_use_role_check(text)' &&
      signature !== privacyCopyHolder.signature &&
      !privacyCopyReplacements.some(replacement => replacement.signature === signature)
  ),
  privacyCopyHolder,
  ...privacyCopyReplacements.map(spec => ({
    ...spec,
    owner: privacyOwner,
  })),
];
