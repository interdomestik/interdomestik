import type { JournalEntry } from './release-migration-journal';

// Staff-intake PR 3 (0129): Billing's office registration routines. The anchor hash is the
// SHA-256 of the migration file as committed; the routine definitions are the PG17.12
// md5(pg_get_functiondef) readback measured on Z620 by Ben (#188), identical in the stock and
// Supabase-shaped profiles.

export const officeOwnerAnchor = {
  idx: 129,
  tag: '0129_office_registration',
  when: 1797816569463,
  hash: 'c6dbfec456c0cc348e72d980a3b63253ba857c7edbd4d93ed3ff7f5a3b1260f6',
} satisfies JournalEntry;

export const officeOwnerRole = 'interdomestik_office_billing_owner';
// Migration-owned routines whose names share the prefix: the 0129 mailbox helper and the 0121
// office contact-request guard. They are excluded by exact name, never by weakening the prefix.
export const officeMigrationOwnedRoutines = [
  'office_mailbox_commitment',
  'office_agent_contact_guard',
];

export const officeCapabilityRoles = [
  'interdomestik_office_billing_owner',
  'interdomestik_office_call',
  'interdomestik_office_scope_issuer',
] as const;

const call = 'interdomestik_office_call';
const issuer = 'interdomestik_office_scope_issuer';

function routine(signature: string, definition: string, ...executors: readonly string[]) {
  return {
    signature,
    definition,
    executors: [...executors].sort((left, right) => left.localeCompare(right)),
  };
}

export const officeOwnerRoutines = [
  routine('public.office_role_version_capture()', 'e3c4b88de66bb4e4c7a5f31d132c172c'),
  routine(
    'public.office_journal_list_is_office(text, text, text)',
    '2ed06a5906e795885cd73dd5aec378b5',
    'MIGRATION'
  ),
  routine('public.office_lock_scope(uuid, text)', 'ae9d24daa24bfa98461ce6bc7ed36bca'),
  routine(
    'public.office_lock_operator(public.office_registration_scopes, text, text, text)',
    '962bdc220633c7547a05d12a883d9e4c'
  ),
  routine(
    'public.office_operator_live(uuid, text, text, text, text[])',
    '1c79c5772785b82389d2a82e8df6b8d5'
  ),
  routine(
    'public.office_check_provenance(public.office_registration_scopes, boolean)',
    '2d328ed978c9a49dc3dbb747673e6fbe'
  ),
  routine(
    'public.office_normalized_submission(public.office_registration_scopes, jsonb)',
    '8eeb277a980af22760c006aef16bb07b'
  ),
  routine('public.office_decision_day()', 'e4b5f27df9d7bec676e977aa673aa841'),
  routine(
    'public.office_registration_execute(text, text, text, uuid, text, jsonb)',
    '19d132f9d7f603d4c231d1ed7c98f891',
    call
  ),
  routine(
    'public.office_registration_preview(text, text, text, jsonb)',
    'e6210330ecc94e3aa2bcae95693f433c',
    call
  ),
  routine(
    'public.office_registration_receipt(text, text, text, uuid, text, jsonb)',
    'eec740fc9bf904efa7379febe3382bfb',
    call
  ),
  routine(
    'public.office_registration_binding(text, text, text, uuid)',
    '5b57640e759157a52da22f989008646c',
    call
  ),
  routine(
    'public.office_scope_issue(uuid, uuid, uuid, text, text, text, text, text, text, text, text, text, text, timestamp with time zone)',
    '62966e43958bfcfc1014f1d6ca697861',
    issuer
  ),
  routine(
    'public.office_scope_revoke(uuid, text, text)',
    '52bcc6fcae2a7f0170c1684d5527f600',
    issuer
  ),
  routine(
    'public.office_operator_baseline(text, text, text)',
    '75d0b063b7dd9bbbe2f69651d0d4b530',
    issuer
  ),
] as const;
