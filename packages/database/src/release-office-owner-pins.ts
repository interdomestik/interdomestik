import type { JournalEntry } from './release-migration-journal';

// Staff-intake PR 3 (0129): Billing's office registration routines. The anchor hash is the
// SHA-256 of the migration file as committed; the routine definitions are the PG17.12
// md5(pg_get_functiondef) readback measured on Z620 by Ben (#188), identical in the stock and
// Supabase-shaped profiles.

export const officeOwnerAnchor = {
  idx: 129,
  tag: '0129_office_registration',
  when: 1797816569463,
  hash: 'f571d87c2e1ea81167e97adde8b50a00d4a58284980033966effe7ca0f60cd17',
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
  routine('public.office_role_version_capture()', '4eaf2927a2b0fd41cbcfd54773668ef7'),
  routine(
    'public.office_journal_list_is_office(text, text, text)',
    'd614df8b2b4485393f0b9365e0ef0f98',
    'MIGRATION'
  ),
  routine('public.office_lock_scope(uuid, text)', '2ade21be0ac75397c236d3a27727ecfe'),
  routine(
    'public.office_lock_operator(public.office_registration_scopes, text, text, text)',
    '403b187653cd9bb30895f1148a038d72'
  ),
  routine(
    'public.office_operator_live(uuid, text, text, text, text[])',
    'a914e1997b9e75f07cd13f867fcba647'
  ),
  routine(
    'public.office_check_provenance(public.office_registration_scopes, boolean)',
    '9be644417768f2c00d3cb82060567581'
  ),
  routine(
    'public.office_normalized_submission(public.office_registration_scopes, jsonb)',
    '9292bce1e0cd53c69fa8e940692a11ec'
  ),
  routine('public.office_decision_day()', '525b1ca06e2ebe94f8fd1bd4616ef968'),
  routine(
    'public.office_registration_execute(text, text, text, uuid, text, jsonb)',
    'd867f03184bb996fd4f335b770896cfc',
    call
  ),
  routine(
    'public.office_registration_preview(text, text, text, jsonb)',
    '6a2120adb30d4411789a78e43ce1952b',
    call
  ),
  routine(
    'public.office_registration_receipt(text, text, text, uuid, text, jsonb)',
    '7d1a8d1a63f7d604c70a2cecf69f9613',
    call
  ),
  routine(
    'public.office_registration_binding(text, text, text, uuid)',
    '1438c52be57bdd623ac60f0e1213de38',
    call
  ),
  routine(
    'public.office_scope_issue(uuid, uuid, uuid, text, text, text, text, text, text, text, text, text, text, timestamp with time zone)',
    'cd634e60ae433db10264839634af02e3',
    issuer
  ),
  routine(
    'public.office_scope_revoke(uuid, text, text)',
    '7c2809656627fdaeb6a4d794bd65746a',
    issuer
  ),
  routine(
    'public.office_operator_baseline(text, text, text)',
    '5382b16a68a64673f027940321565a81',
    issuer
  ),
] as const;
