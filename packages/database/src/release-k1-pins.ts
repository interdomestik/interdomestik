import type { JournalEntry } from './release-migration-journal';

// Candidate catalog readback for K1. Release approval requires the pinned PostgreSQL 17.12 proof.
export const k1Anchor = {
  idx: 126,
  tag: '0126_k1_pilot_role_writer',
  when: 1797158026762,
  hash: 'a5d5d72ee3f4e16179935c8c79fdc386c091b6c6149c08fb7db85b7594bae6cf',
} satisfies JournalEntry;

export const wp18Anchor = {
  idx: 127,
  tag: '0127_wp18_import_decisions',
  when: 1797800937394,
  hash: '9ec480d4197a76d49ed8e272f345bd5d6749acde91be420860c5988574eb97c7',
} satisfies JournalEntry;

export const fenceAnchor = {
  idx: 128,
  tag: '0128_member_sign_in_fence',
  when: 1797808818155,
  hash: 'a372e90ee6b88c1abae6b71079c00db9dddf62a9776c4a710eff70bfdde735ad',
} satisfies JournalEntry;

export const k1PolicyAndPrivilegeShape = {
  policies: {
    stock: '9be00f68e2524378991aebb087dad6b5',
    supabaseShaped: '3a1c5f5770d4abd2f7ea148b0106c6c4',
  },
  policiesAt0126: {
    stock: '5a68de238999fabd0ad3776d39605e56',
    supabaseShaped: 'cf3a9cbaa0e782752e8970c88ea46e25',
  },
  privileges: 'f951e5dfed3aad9a72c5a80f04f36cc2',
} as const;

function migrationRoutine<
  Signature extends string,
  Definition extends string,
  const Executors extends readonly string[],
>(signature: Signature, definition: Definition, ...executors: readonly [...Executors]) {
  return { signature, owner: 'migration', definition, executors } as const;
}

export const k1Routines = [
  migrationRoutine('public.k1_activate_role_binding()', '4dfb28ec3f81eb926517b2678859c0e5'),
  migrationRoutine('public.k1_delegation_times()', '3cafadbd451547f44759e20b6be9e9fc'),
  migrationRoutine(
    'public.k1_live_role_actor(text, text, text)',
    '28f1a12f2149e2c429b8b09bf1ad6309',
    'interdomestik_k1_role_owner'
  ),
  {
    signature:
      'public.k1_pilot_role_mutation(text, text, text, uuid, text, text, text, text, uuid)',
    owner: 'interdomestik_k1_role_owner',
    definition: '6006ba7ee93d1c12b50db752e19a608f',
    executors: ['interdomestik_k1_role_call'],
  },
  {
    signature: 'public.k1_pilot_role_receipt(text, text, text, uuid, text, text, text, text, uuid)',
    owner: 'interdomestik_k1_role_owner',
    definition: '0b9df040c563047245432bfc163ce33e',
    executors: ['interdomestik_k1_role_call'],
  },
  migrationRoutine(
    'public.k1_prior_paid_roster_approved(text, text, text, text, text)',
    'fbe620ad2d1d4e735ad4aa7676bce8ec',
    'interdomestik_k1_role_owner'
  ),
  {
    signature: 'public.k1_provision_roster_member(text, text, uuid, text, text, text)',
    owner: 'interdomestik_k1_role_owner',
    definition: '30c86a1d53fdc28c8153db2b69c51c53',
    // Replaced by 0129 (thin wrapper over k1_provision_member_core); PG17.12, Z620 BEN #188.
    office_definition: '2674cb28ed5e7583e56157ed43358544',
    executors: ['interdomestik_k1_roster_call'],
  },
  migrationRoutine(
    'public.k1_role_allowed(text)',
    '6e913039b18194f394668985596245b4',
    'interdomestik_k1_role_owner'
  ),
  migrationRoutine(
    'public.k1_role_needs_branch(text)',
    '2111f667b1fbc6490e65234511fb86cd',
    'interdomestik_k1_role_owner'
  ),
  migrationRoutine(
    'public.k1_role_request_digest(text, text, text, text, uuid)',
    '3dd96d70e47694843fd156df8222fcf2',
    'interdomestik_k1_role_owner'
  ),
  {
    signature: 'public.k1_role_store_guard()',
    owner: 'interdomestik_k1_role_owner',
    definition: '2163991d7c61f8764d1034f81ed58bcc',
    executors: [],
  },
] as const;

// Staff-intake PR 3 (0129). PG17.12 readbacks measured on Z620 by Ben (#188); stock and
// Supabase-shaped routine definitions are identical. Every earlier admitted state is unchanged.
export const k1OfficeIdx = 129;
export const k1OfficeSignature =
  'public.k1_provision_office_member(text, text, uuid, text, text, text)';
export const k1OfficeRoutines = [
  {
    signature: 'public.k1_provision_member_core(text, text, uuid, text, text, text, boolean)',
    owner: 'interdomestik_k1_role_owner',
    definition: '02465c4ca21ab9cb573b4a35d430b86a',
    executors: [],
  },
  {
    signature: k1OfficeSignature,
    owner: 'interdomestik_k1_role_owner',
    definition: 'cf914945764efb91c97f3e15bbd148ab',
    executors: ['interdomestik_office_billing_owner'],
  },
] as const;
export const k1PolicyAndPrivilegeShapeAfterOffice = {
  policies: {
    stock: '78f26f190965710f86148c87bc4aeb14',
    supabaseShaped: 'ece42026e66ec85e9bfc428fd044ee8b',
  },
  // Includes the Billing command owner's grants on K1 relations.
  privileges: 'a1bccdef0508c93d9db8b3ac4059cdf3',
} as const;

function triggerPinFor<Relation extends string>(relation: Relation) {
  return <Trigger extends string, Definition extends string>(
    trigger: Trigger,
    definition: Definition
  ) => ({ relation, trigger, definition }) as const;
}

const userTrigger = triggerPinFor('user');
const tenantSettingsTrigger = triggerPinFor('tenant_settings');
const branchTrigger = triggerPinFor('branches');
const userRolesTrigger = triggerPinFor('user_roles');
const roleBindingTrigger = triggerPinFor('pilot_role_binding');
const roleDelegationTrigger = triggerPinFor('pilot_role_delegations');

export const k1Triggers = [
  userTrigger(
    'k1_user_legacy_close',
    'CREATE TRIGGER k1_user_legacy_close BEFORE INSERT OR DELETE OR UPDATE OF id, tenant_id, role, branch_id, tenant_classification_pending ON public."user" FOR EACH ROW WHEN ((CURRENT_USER <> \'interdomestik_k1_role_owner\'::name)) EXECUTE FUNCTION k1_role_store_guard() enabled=A'
  ),
  userTrigger(
    'k1_user_no_truncate',
    'CREATE TRIGGER k1_user_no_truncate BEFORE TRUNCATE ON public."user" FOR EACH STATEMENT EXECUTE FUNCTION k1_role_store_guard() enabled=A'
  ),
  userTrigger(
    'k1_user_owner_guard',
    "CREATE TRIGGER k1_user_owner_guard BEFORE INSERT OR DELETE OR UPDATE OF id, tenant_id, role, branch_id, tenant_classification_pending ON public.\"user\" FOR EACH ROW WHEN ((CURRENT_USER = 'interdomestik_k1_role_owner'::name)) EXECUTE FUNCTION k1_role_store_guard('owner') enabled=A"
  ),
  tenantSettingsTrigger(
    'k1_multi_branch_close',
    'CREATE TRIGGER k1_multi_branch_close BEFORE INSERT OR DELETE OR UPDATE ON public.tenant_settings FOR EACH ROW EXECUTE FUNCTION k1_role_store_guard() enabled=A'
  ),
  tenantSettingsTrigger(
    'k1_settings_no_truncate',
    'CREATE TRIGGER k1_settings_no_truncate BEFORE TRUNCATE ON public.tenant_settings FOR EACH STATEMENT EXECUTE FUNCTION k1_role_store_guard() enabled=A'
  ),
  branchTrigger(
    'k1_branch_no_truncate',
    'CREATE TRIGGER k1_branch_no_truncate BEFORE TRUNCATE ON public.branches FOR EACH STATEMENT EXECUTE FUNCTION k1_role_store_guard() enabled=A'
  ),
  branchTrigger(
    'k1_branch_topology_close',
    'CREATE TRIGGER k1_branch_topology_close BEFORE INSERT OR DELETE OR UPDATE OF id, tenant_id, is_active ON public.branches FOR EACH ROW EXECUTE FUNCTION k1_role_store_guard() enabled=A'
  ),
  userRolesTrigger(
    'k1_grants_legacy_close',
    "CREATE TRIGGER k1_grants_legacy_close BEFORE INSERT OR DELETE OR UPDATE ON public.user_roles FOR EACH ROW WHEN ((CURRENT_USER <> 'interdomestik_k1_role_owner'::name)) EXECUTE FUNCTION k1_role_store_guard() enabled=A"
  ),
  userRolesTrigger(
    'k1_grants_no_truncate',
    'CREATE TRIGGER k1_grants_no_truncate BEFORE TRUNCATE ON public.user_roles FOR EACH STATEMENT EXECUTE FUNCTION k1_role_store_guard() enabled=A'
  ),
  userRolesTrigger(
    'k1_grants_owner_guard',
    "CREATE TRIGGER k1_grants_owner_guard BEFORE INSERT OR DELETE OR UPDATE ON public.user_roles FOR EACH ROW WHEN ((CURRENT_USER = 'interdomestik_k1_role_owner'::name)) EXECUTE FUNCTION k1_role_store_guard('owner') enabled=A"
  ),
  roleBindingTrigger(
    'k1_binding_activate',
    'CREATE TRIGGER k1_binding_activate BEFORE INSERT OR DELETE OR UPDATE ON public.pilot_role_binding FOR EACH ROW EXECUTE FUNCTION k1_activate_role_binding() enabled=A'
  ),
  roleBindingTrigger(
    'k1_binding_no_truncate',
    'CREATE TRIGGER k1_binding_no_truncate BEFORE TRUNCATE ON public.pilot_role_binding FOR EACH STATEMENT EXECUTE FUNCTION k1_activate_role_binding() enabled=A'
  ),
  roleDelegationTrigger(
    'k1_delegation_times',
    'CREATE TRIGGER k1_delegation_times BEFORE INSERT OR UPDATE ON public.pilot_role_delegations FOR EACH ROW EXECUTE FUNCTION k1_delegation_times() enabled=A'
  ),
] as const;
