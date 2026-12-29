import { sponsorRuntimeRole, type ReleaseSql } from './release-sponsor-checkpoint';

const guardRoutines = [
  'public.guard_notification_delivery_outcome()',
  'public.member_sign_in_closed(text)',
  'public.member_sign_in_guard()',
  'public.sponsor_reject_update_fn()',
  'public.exchange_rate_reject_mutation_fn()',
  'public.vehicle_transition_evidence_runtime_guard_fn()',
  'public.claim_document_upload_time()',
  'public.claim_document_upload_time_guard()',
  'public.claim_dispatch_proof_reserve()',
  'public.claim_dispatch_proof_complete()',
  'public.claim_recipient_observation_prepare()',
  'public.claim_recipient_observation_audit()',
  'public.claim_recipient_proof_immutable()',
  'public.claim_recipient_reference_key(text)',
];

const routines = [
  'public.membership_individual_sale_hash(text, text, text, text, text, bigint, text)',
  'public.membership_try_insert_individual_sale(jsonb)',
  'public.membership_sale_rate_at(text, text, timestamptz)',
  'public.exchange_rate_head_at(text, text, timestamptz)',
  'public.exchange_rate_check_completed(text, text, text)',
  'public.claim_document_provenance_ok(text, text, text)',
  'public.claim_basis_jurisdiction_appropriate(text, text, uuid)',
  'public.claim_category_open_for_intake(text)',
  'public.member_referral_reward_type_percent()',
  'public.claim_inbound_reserved_path(text)',
  'public.claim_inbound_staff_branch_allowed(text, text)',
  'public.claim_recipient_proof_visible(text, text)',
  'public.claim_recipient_proof_lock(text, text)',
  'public.claim_inbound_decision_visible(text, text, text, text, text, text, varchar, varchar)',
  'public.claim_inbound_decision_deadline(timestamptz)',
  'public.interdomestik_apply_runtime_grants(name)',
  ...guardRoutines,
  // The seven ownership transfers in 0114, in migration order.
  'public.claim_inbound_lock_staff_branch(text, text)',
  'public.claim_inbound_document_home_guard_fn()',
  'public.claim_inbound_decision_actor_scope_guard_fn()',
  'public.claim_inbound_staff_scope_guard_fn()',
  'public.claim_inbound_owner_guard_fn()',
  'public.claim_received_document_actor_scope_guard_fn()',
  'public.record_claim_inbound_object_verification(uuid, text, text, integer, text)',
];

type AclEntry = { grantee: string; grantor: string; privilege: string; grantable: boolean };
type RelationAcl = {
  relation: string;
  kind: string;
  owner: string;
  forcedRls: boolean;
  tableAcl: string | null;
  effectiveTable: string[];
  triggers: { name: string; enabled: string; definition: string }[];
  columns: { name: string; acl: string | null; effective: string[] }[];
};
type RoutineAcl = {
  routine: string;
  owner: string;
  prosecdef: boolean;
  definitionSha256: string | null;
  acl: AclEntry[];
  effectiveExecute: boolean;
  effectiveGrantOption: boolean;
};

export async function inspectReleaseRuntimeAcl(sql: ReleaseSql, role = sponsorRuntimeRole) {
  const relations = await sql<RelationAcl[]>`
    with table_privileges as (
      select unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE',
        'REFERENCES', 'TRIGGER'] || case when current_setting('server_version_num')::int >= 170000
          then array['MAINTAIN'] else array[]::text[] end) as privilege
    ), column_privileges as (
      select unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) as privilege
    ), grant_options as (
      select unnest(array['', ' WITH GRANT OPTION']) as suffix
    )
    select c.relname as relation, c.relkind::text as kind, pg_get_userbyid(c.relowner) as owner,
      c.relrowsecurity and c.relforcerowsecurity as "forcedRls",
      c.relacl::text as "tableAcl",
      case when c.relkind = 'S' then array(
        select privilege || suffix from unnest(array['SELECT', 'UPDATE', 'USAGE']) as p(privilege)
        cross join grant_options where has_sequence_privilege(${role}, c.oid, privilege || suffix)
        order by privilege, suffix
      ) else array(
        select privilege || suffix from table_privileges cross join grant_options
        where has_table_privilege(${role}, c.oid, privilege || suffix)
        order by privilege, suffix
      ) end as "effectiveTable",
      coalesce((select jsonb_agg(jsonb_build_object(
        'name', t.tgname, 'enabled', t.tgenabled, 'definition', pg_get_triggerdef(t.oid)
      ) order by t.tgname) from pg_trigger t where t.tgrelid = c.oid and not t.tgisinternal),
        '[]'::jsonb) as triggers,
      coalesce((select jsonb_agg(jsonb_build_object(
        'name', a.attname, 'acl', a.attacl::text, 'effective', array(
          select privilege || suffix from column_privileges cross join grant_options
          where has_column_privilege(${role}, c.oid, a.attnum, privilege || suffix)
          order by privilege, suffix
        )
      ) order by a.attnum) from pg_attribute a
        where c.relkind <> 'S' and a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped),
        '[]'::jsonb) as columns
    from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
    order by c.relname
  `;
  const executions = await sql<RoutineAcl[]>`
    select names.signature as routine, pg_get_userbyid(p.proowner) as owner, p.prosecdef,
      case when names.signature = any(${guardRoutines}::text[])
        then encode(sha256(convert_to(pg_get_functiondef(p.oid), 'UTF8')), 'hex')
      end as "definitionSha256",
      coalesce((select jsonb_agg(jsonb_build_object(
        'grantee', case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
        'grantor', pg_get_userbyid(a.grantor), 'privilege', a.privilege_type, 'grantable', a.is_grantable
      ) order by pg_get_userbyid(a.grantor), pg_get_userbyid(a.grantee), a.privilege_type, a.is_grantable)
      from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a), '[]'::jsonb) as acl,
      has_function_privilege(${role}, p.oid, 'EXECUTE') as "effectiveExecute",
      has_function_privilege(${role}, p.oid, 'EXECUTE WITH GRANT OPTION') as "effectiveGrantOption"
    from unnest(${routines}::text[]) as names(signature)
    join pg_proc p on p.oid = to_regprocedure(names.signature)
    order by names.signature
  `;
  return { relations, routines: executions };
}
