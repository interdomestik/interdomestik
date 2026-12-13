import type { JournalEntry } from './release-migration-journal';

// Candidate catalog readback for K1. Release approval requires the pinned PostgreSQL 17.12 proof.
export const k1Anchor = {
  idx: 126,
  tag: '0126_k1_pilot_role_writer',
  when: 1797158026762,
  hash: '27f03fea3d1caf93e3f6836d017968c1335c90fbb5938924d1af1d525be5858e',
} satisfies JournalEntry;

export const k1PolicyAndPrivilegeShape = {
  policies: '481f5504ce49ea8227b9b8148ec9f506',
  privileges: 'f951e5dfed3aad9a72c5a80f04f36cc2',
} as const;

export const k1Routines = [
  {
    signature: 'public.k1_activate_role_binding()',
    owner: 'migration',
    definition: '4dfb28ec3f81eb926517b2678859c0e5',
    executors: [],
  },
  {
    signature: 'public.k1_delegation_times()',
    owner: 'migration',
    definition: '3cafadbd451547f44759e20b6be9e9fc',
    executors: [],
  },
  {
    signature: 'public.k1_live_role_actor(text, text, text)',
    owner: 'migration',
    definition: '28f1a12f2149e2c429b8b09bf1ad6309',
    executors: ['interdomestik_k1_role_owner'],
  },
  {
    signature:
      'public.k1_pilot_role_mutation(text, text, text, uuid, text, text, text, text, uuid)',
    owner: 'interdomestik_k1_role_owner',
    definition: 'cd015239281697f88c56a6b7f30c0444',
    executors: ['interdomestik_k1_role_call'],
  },
  {
    signature: 'public.k1_pilot_role_receipt(text, text, text, uuid, text, text, text, text, uuid)',
    owner: 'interdomestik_k1_role_owner',
    definition: '0b9df040c563047245432bfc163ce33e',
    executors: ['interdomestik_k1_role_call'],
  },
  {
    signature: 'public.k1_prior_paid_roster_approved(text, text, text, text, text)',
    owner: 'migration',
    definition: 'fbe620ad2d1d4e735ad4aa7676bce8ec',
    executors: ['interdomestik_k1_role_owner'],
  },
  {
    signature: 'public.k1_provision_roster_member(text, text, uuid, text, text, text)',
    owner: 'interdomestik_k1_role_owner',
    definition: '30c86a1d53fdc28c8153db2b69c51c53',
    executors: ['interdomestik_k1_roster_call'],
  },
  {
    signature: 'public.k1_role_allowed(text)',
    owner: 'migration',
    definition: '6e913039b18194f394668985596245b4',
    executors: ['interdomestik_k1_role_owner'],
  },
  {
    signature: 'public.k1_role_needs_branch(text)',
    owner: 'migration',
    definition: '2111f667b1fbc6490e65234511fb86cd',
    executors: ['interdomestik_k1_role_owner'],
  },
  {
    signature: 'public.k1_role_request_digest(text, text, text, text, uuid)',
    owner: 'migration',
    definition: '3dd96d70e47694843fd156df8222fcf2',
    executors: ['interdomestik_k1_role_owner'],
  },
  {
    signature: 'public.k1_role_store_guard()',
    owner: 'interdomestik_k1_role_owner',
    definition: '2163991d7c61f8764d1034f81ed58bcc',
    executors: [],
  },
] as const;

export const k1Triggers = [
  {
    relation: 'user',
    trigger: 'k1_user_legacy_close',
    definition:
      'CREATE TRIGGER k1_user_legacy_close BEFORE INSERT OR DELETE OR UPDATE OF id, tenant_id, role, branch_id, tenant_classification_pending ON public."user" FOR EACH ROW WHEN ((CURRENT_USER <> \'interdomestik_k1_role_owner\'::name)) EXECUTE FUNCTION k1_role_store_guard() enabled=A',
  },
  {
    relation: 'user',
    trigger: 'k1_user_no_truncate',
    definition:
      'CREATE TRIGGER k1_user_no_truncate BEFORE TRUNCATE ON public."user" FOR EACH STATEMENT EXECUTE FUNCTION k1_role_store_guard() enabled=A',
  },
  {
    relation: 'user',
    trigger: 'k1_user_owner_guard',
    definition:
      "CREATE TRIGGER k1_user_owner_guard BEFORE INSERT OR DELETE OR UPDATE OF id, tenant_id, role, branch_id, tenant_classification_pending ON public.\"user\" FOR EACH ROW WHEN ((CURRENT_USER = 'interdomestik_k1_role_owner'::name)) EXECUTE FUNCTION k1_role_store_guard('owner') enabled=A",
  },
  {
    relation: 'tenant_settings',
    trigger: 'k1_multi_branch_close',
    definition:
      'CREATE TRIGGER k1_multi_branch_close BEFORE INSERT OR DELETE OR UPDATE ON public.tenant_settings FOR EACH ROW EXECUTE FUNCTION k1_role_store_guard() enabled=A',
  },
  {
    relation: 'tenant_settings',
    trigger: 'k1_settings_no_truncate',
    definition:
      'CREATE TRIGGER k1_settings_no_truncate BEFORE TRUNCATE ON public.tenant_settings FOR EACH STATEMENT EXECUTE FUNCTION k1_role_store_guard() enabled=A',
  },
  {
    relation: 'branches',
    trigger: 'k1_branch_no_truncate',
    definition:
      'CREATE TRIGGER k1_branch_no_truncate BEFORE TRUNCATE ON public.branches FOR EACH STATEMENT EXECUTE FUNCTION k1_role_store_guard() enabled=A',
  },
  {
    relation: 'branches',
    trigger: 'k1_branch_topology_close',
    definition:
      'CREATE TRIGGER k1_branch_topology_close BEFORE INSERT OR DELETE OR UPDATE OF id, tenant_id, is_active ON public.branches FOR EACH ROW EXECUTE FUNCTION k1_role_store_guard() enabled=A',
  },
  {
    relation: 'user_roles',
    trigger: 'k1_grants_legacy_close',
    definition:
      "CREATE TRIGGER k1_grants_legacy_close BEFORE INSERT OR DELETE OR UPDATE ON public.user_roles FOR EACH ROW WHEN ((CURRENT_USER <> 'interdomestik_k1_role_owner'::name)) EXECUTE FUNCTION k1_role_store_guard() enabled=A",
  },
  {
    relation: 'user_roles',
    trigger: 'k1_grants_no_truncate',
    definition:
      'CREATE TRIGGER k1_grants_no_truncate BEFORE TRUNCATE ON public.user_roles FOR EACH STATEMENT EXECUTE FUNCTION k1_role_store_guard() enabled=A',
  },
  {
    relation: 'user_roles',
    trigger: 'k1_grants_owner_guard',
    definition:
      "CREATE TRIGGER k1_grants_owner_guard BEFORE INSERT OR DELETE OR UPDATE ON public.user_roles FOR EACH ROW WHEN ((CURRENT_USER = 'interdomestik_k1_role_owner'::name)) EXECUTE FUNCTION k1_role_store_guard('owner') enabled=A",
  },
  {
    relation: 'pilot_role_binding',
    trigger: 'k1_binding_activate',
    definition:
      'CREATE TRIGGER k1_binding_activate BEFORE INSERT OR DELETE OR UPDATE ON public.pilot_role_binding FOR EACH ROW EXECUTE FUNCTION k1_activate_role_binding() enabled=A',
  },
  {
    relation: 'pilot_role_binding',
    trigger: 'k1_binding_no_truncate',
    definition:
      'CREATE TRIGGER k1_binding_no_truncate BEFORE TRUNCATE ON public.pilot_role_binding FOR EACH STATEMENT EXECUTE FUNCTION k1_activate_role_binding() enabled=A',
  },
  {
    relation: 'pilot_role_delegations',
    trigger: 'k1_delegation_times',
    definition:
      'CREATE TRIGGER k1_delegation_times BEFORE INSERT OR UPDATE ON public.pilot_role_delegations FOR EACH ROW EXECUTE FUNCTION k1_delegation_times() enabled=A',
  },
] as const;
