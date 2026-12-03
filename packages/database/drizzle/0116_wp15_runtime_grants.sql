-- Retain the 0114 publication guard's authority and advance only the claim row version.
DO $publication$
DECLARE
  previous record;
  replacement record;
BEGIN
  SELECT proowner, prosecdef, proconfig, proacl INTO STRICT previous
    FROM pg_catalog.pg_proc WHERE oid = 'public.claim_inbound_document_publication_guard_fn()'::regprocedure;

CREATE OR REPLACE FUNCTION public.claim_inbound_document_publication_guard_fn() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  approval public.claim_inbound_upload_decisions%ROWTYPE;
  recipient text;
  uploader text;
  actor text := nullif(current_setting('app.current_actor_id', true), '');
  actor_role text := nullif(current_setting('app.current_actor_role', true), '');
BEGIN
  -- The home guard handles ordinary documents without requiring the writer to read enrollment.
  IF NEW.id NOT LIKE 'wp12-inbound-%' AND NOT public.claim_inbound_reserved_path(NEW.file_path) THEN
    RETURN NULL;
  END IF;

  SELECT c."userId", c."staffId" INTO recipient, uploader FROM public.claim AS c
    WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.claim_id
      AND c.case_lifecycle_state <> 'draft'
      AND public.claim_inbound_staff_branch_allowed(c.tenant_id, c.branch_id)
    FOR UPDATE OF c;
  IF NOT FOUND OR actor_role IS DISTINCT FROM 'staff' OR actor IS DISTINCT FROM uploader THEN
    RAISE EXCEPTION USING ERRCODE = 'P1211', MESSAGE = 'Reserved pilot document is outside assigned staff scope';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.claim_inbound_pilot_cases AS e
    WHERE e.tenant_id = NEW.tenant_id AND e.claim_id = NEW.claim_id
      AND e.enrolled_at IS NOT NULL AND NOT e.paused
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P1211', MESSAGE = 'Reserved pilot document requires active enrollment';
  END IF;

  SELECT d.* INTO approval FROM public.claim_inbound_upload_decisions AS d
    WHERE d.document_id = NEW.id AND d.bucket = NEW.bucket AND d.file_path = NEW.file_path
      AND d.tenant_id = NEW.tenant_id AND d.claim_id = NEW.claim_id;
  IF NOT FOUND OR actor IS DISTINCT FROM approval.uploader_id
    OR NEW.uploaded_by IS DISTINCT FROM approval.uploader_id OR NEW.category IS DISTINCT FROM 'evidence'
    OR coalesce(NEW.access_tenant_id, NEW.tenant_id) IS DISTINCT FROM NEW.tenant_id
    OR NEW.name IS DISTINCT FROM approval.file_name OR NEW.file_type IS DISTINCT FROM approval.mime_type
    OR NEW.file_size IS DISTINCT FROM approval.file_size THEN
    RAISE EXCEPTION USING ERRCODE = 'P1211', MESSAGE = 'Reserved pilot document refused';
  END IF;

  IF public.claim_inbound_decision_deadline(approval.decided_at) <= clock_timestamp()
    OR recipient IS DISTINCT FROM approval.recipient_id
    OR uploader IS DISTINCT FROM approval.uploader_id THEN
    RAISE EXCEPTION USING ERRCODE = 'P1211', MESSAGE = 'Reserved pilot document refused';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.claim_inbound_object_verifications AS v WHERE v.decision_id = approval.id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P1211', MESSAGE = 'Reserved pilot document requires verified storage';
  END IF;

  -- Advance the row version so a waiting owner update with an old snapshot must conflict.
  UPDATE public.claim SET "updatedAt" = "updatedAt" WHERE tenant_id = NEW.tenant_id AND id = NEW.claim_id;
  RETURN NULL;
END;
$$;

  SELECT proowner, prosecdef, proconfig, proacl INTO STRICT replacement
    FROM pg_catalog.pg_proc WHERE oid = 'public.claim_inbound_document_publication_guard_fn()'::regprocedure;
  IF previous IS DISTINCT FROM replacement THEN
    RAISE EXCEPTION 'Claim publication guard authority changed';
  END IF;
END;
$publication$;
--> statement-breakpoint
DROP TRIGGER wp16_sponsors_runtime_id_guard ON public.sponsors;
--> statement-breakpoint
CREATE TRIGGER wp16_sponsors_runtime_id_guard
BEFORE UPDATE OF id ON public.sponsors
FOR EACH STATEMENT WHEN (CURRENT_USER::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
EXECUTE FUNCTION public.sponsor_reject_update_fn();
--> statement-breakpoint
DROP TRIGGER wp16_membership_plans_runtime_id_guard ON public.membership_plans;
--> statement-breakpoint
CREATE TRIGGER wp16_membership_plans_runtime_id_guard
BEFORE UPDATE OF id ON public.membership_plans
FOR EACH STATEMENT WHEN (CURRENT_USER::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
EXECUTE FUNCTION public.sponsor_reject_update_fn();
--> statement-breakpoint
DROP TRIGGER wp16_claim_transition_evidence_runtime_id_guard ON public.claim_transition_evidence;
--> statement-breakpoint
CREATE TRIGGER wp16_claim_transition_evidence_runtime_id_guard
BEFORE UPDATE OF id ON public.claim_transition_evidence
FOR EACH STATEMENT WHEN (CURRENT_USER::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
EXECUTE FUNCTION public.sponsor_reject_update_fn();
--> statement-breakpoint
CREATE TRIGGER wp15_claim_documents_runtime_id_guard
BEFORE UPDATE OF id ON public.claim_documents
FOR EACH STATEMENT WHEN (CURRENT_USER::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
EXECUTE FUNCTION public.sponsor_reject_update_fn();
--> statement-breakpoint
CREATE TRIGGER wp15_legal_entities_runtime_id_guard
BEFORE UPDATE OF id ON public.legal_entities
FOR EACH STATEMENT WHEN (CURRENT_USER::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
EXECUTE FUNCTION public.sponsor_reject_update_fn();
--> statement-breakpoint
CREATE TRIGGER wp15_domain_events_runtime_id_guard
BEFORE UPDATE OF id ON public.domain_events
FOR EACH STATEMENT WHEN (CURRENT_USER::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
EXECUTE FUNCTION public.sponsor_reject_update_fn();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.interdomestik_apply_runtime_grants(target name)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $runtime_grants$
DECLARE
  role_pattern constant text := '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$';
  target_role pg_roles%ROWTYPE;
  database_row pg_database%ROWTYPE;
  schema_row pg_namespace%ROWTYPE;
  owner_oid oid;
  existing record;
  guard record;
  mismatch record;
  routine record;
  grant_statement text;
  relation_name text;
  relation_grants text[];
  server_version integer;
  keep_schema_usage boolean := false;
  sale_function constant regprocedure := 'public.membership_try_insert_individual_sale(jsonb)';
  provision_function constant regprocedure := 'public.interdomestik_apply_runtime_grants(name)';
  forced_rls_relations constant text[] := ARRAY[
    'claim_authorities', 'claim_case_fields', 'claim_correspondence',
    'claim_correspondence_documents', 'claim_correspondence_received_documents',
    'claim_correspondence_received_seals', 'claim_inbound_object_verifications',
    'claim_inbound_pilot_cases', 'claim_inbound_upload_decisions', 'claim_response_requests',
    'exchange_rate_books', 'exchange_rate_check_events', 'exchange_rate_check_windows',
    'exchange_rate_verification_limits', 'exchange_rate_verifications', 'exchange_rates',
    'legal_acceptances', 'membership_ledger_entries', 'membership_plan_versions',
    'membership_sale_channels', 'membership_sale_claims', 'membership_sale_kinds',
    'membership_sales', 'notification_deliveries', 'notification_preview_restrictions',
    'sponsor_handover_cancel_attempts', 'sponsor_handover_charges', 'sponsor_handover_intents',
    'sponsor_mail_outbox', 'sponsor_revision_decisions', 'sponsor_roster_entries',
    'sponsor_term_revisions', 'sponsor_terms', 'sponsors', 'support_handoff_first_responses',
    'user_locale_preferences'
  ];
  granted_routines constant regprocedure[] := ARRAY[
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
    'public.claim_inbound_decision_visible(text, text, text, text, text, text, varchar, varchar)',
    'public.claim_inbound_decision_deadline(timestamptz)'
  ]::regprocedure[];
BEGIN
  IF current_setting('server_version_num')::integer < 160000 THEN
    RAISE EXCEPTION 'interdomestik_apply_runtime_grants requires PostgreSQL 16 or later';
  END IF;
  server_version := current_setting('server_version_num')::integer;

  IF target IS NULL OR target::text !~ role_pattern THEN
    RAISE EXCEPTION 'Invalid runtime grant target';
  END IF;
  SELECT * INTO target_role FROM pg_roles WHERE rolname = target;
  IF NOT FOUND OR target_role.rolsuper OR target_role.rolbypassrls OR target_role.rolcreaterole
    OR target_role.rolcreatedb OR target_role.rolreplication THEN
    RAISE EXCEPTION 'Runtime grant target has unsafe role attributes';
  END IF;
  SELECT oid INTO STRICT owner_oid FROM pg_roles WHERE rolname = current_user;
  SELECT * INTO STRICT database_row FROM pg_database WHERE datname = current_database();
  SELECT * INTO STRICT schema_row FROM pg_namespace WHERE nspname = 'public';

  IF database_row.datdba = target_role.oid OR EXISTS (
    SELECT FROM pg_shdepend WHERE refclassid = 'pg_authid'::regclass
      AND refobjid = target_role.oid AND deptype = 'o' AND dbid IN (0, database_row.oid)
  ) THEN
    RAISE EXCEPTION 'Runtime grant target owns an object';
  END IF;

  -- The bootstrap grantor issues the automatic ADMIN-only PG16+ creator edge.
  IF EXISTS (
    SELECT FROM pg_auth_members m WHERE m.member = target_role.oid
      OR (m.roleid = target_role.oid AND NOT (
        m.member = owner_oid AND m.grantor = 10 AND m.admin_option
        AND NOT m.inherit_option AND NOT m.set_option
      ))
  ) THEN
    RAISE EXCEPTION 'Runtime grant target has unsafe role membership';
  END IF;
  IF has_schema_privilege(target_role.oid, schema_row.oid, 'CREATE')
    OR has_database_privilege(target_role.oid, database_row.oid, 'CREATE') THEN
    RAISE EXCEPTION 'Runtime grant target can create objects in public or the database';
  END IF;
  IF EXISTS (
    SELECT FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    WHERE d.defaclrole = owner_oid AND d.defaclnamespace IN (0, schema_row.oid)
      AND a.grantee IN (0, target_role.oid)
  ) THEN
    RAISE EXCEPTION 'Creator defaults grant to runtime or PUBLIC';
  END IF;
  IF EXISTS (
    SELECT FROM pg_class c WHERE c.relnamespace = schema_row.oid
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S') AND c.relowner <> owner_oid
  ) OR EXISTS (
    SELECT FROM pg_proc p WHERE p.oid = provision_function AND p.proowner <> owner_oid
  ) THEN
    RAISE EXCEPTION 'Runtime grants must be applied by the migration owner';
  END IF;
  FOR routine IN
    SELECT p.oid, p.proowner, p.prosecdef FROM pg_proc p
    WHERE p.oid = ANY(granted_routines)
  LOOP
    IF routine.proowner <> owner_oid OR routine.prosecdef THEN
      RAISE EXCEPTION 'Required runtime routine must be migration-owned and SECURITY INVOKER: %',
        routine.oid::regprocedure;
    END IF;
  END LOOP;
  IF has_parameter_privilege(target_role.oid, 'session_replication_role', 'SET') THEN
    RAISE EXCEPTION 'Runtime grant target can change session_replication_role';
  END IF;
  IF EXISTS (
    SELECT FROM pg_db_role_setting s CROSS JOIN LATERAL unnest(s.setconfig) AS entry(setting)
    WHERE (s.setrole = target_role.oid AND NOT (
      s.setdatabase IN (0, database_row.oid) AND entry.setting IN (
        'statement_timeout=15s', 'lock_timeout=5s', 'idle_in_transaction_session_timeout=15s'
      )
    )) OR (s.setrole = 0 AND s.setdatabase IN (0, database_row.oid)
      AND split_part(entry.setting, '=', 1) ~ '^(session_replication_role$|role$|app\.)')
  ) THEN
    RAISE EXCEPTION 'Unsafe database or runtime role settings';
  END IF;

  -- Same reviewed extension exceptions as findRowSecurityBypasses in scripts/e2e-runtime-role.mjs.
  SELECT n.nspname, p.proname INTO routine
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND p.prosecdef
      AND has_function_privilege(target_role.oid, p.oid, 'EXECUTE')
      AND NOT EXISTS (
        SELECT FROM pg_depend d JOIN pg_extension e ON e.oid = d.refobjid
        WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
          AND e.extname || ':' || n.nspname || '.' || p.proname || ':' || md5(pg_get_functiondef(p.oid)) IN (
            'pg_graphql:graphql.get_schema_version:6466cb87659190ca13d1e4c27e7433f5',
            'pg_graphql:graphql.increment_schema_version:c3e3051da5fe4d96d1ba4f615432e54a'
          )
      )
    ORDER BY n.nspname, p.proname LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Runtime grant target can bypass row security on: %.%', routine.nspname, routine.proname;
  END IF;
  -- An invoker object can reach a relation even without schema USAGE. The final
  -- ACL comparison covers public; apply the E2E bypass criteria outside public.
  SELECT n.nspname, c.relname INTO mismatch
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_toast'
      AND NOT EXISTS (
        SELECT FROM pg_depend d JOIN pg_extension e ON e.oid = d.refobjid
        WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
          AND CASE WHEN c.relkind = 'v' THEN
            e.extname || ':' || n.nspname || '.' || c.relname || ':' || md5(pg_get_viewdef(c.oid))
          END IN (
            'pg_stat_statements:extensions.pg_stat_statements:661b00d2ddc8ad2a8196b0327b2f07da',
            'pg_stat_statements:extensions.pg_stat_statements_info:8f5de7048de1fca9f5a545d88d7c3968'
          )
      )
      AND CASE WHEN n.nspname = 'public' THEN
        c.relkind = 'v' AND NOT 'security_invoker=true' = ANY(coalesce(c.reloptions, '{}'))
          AND has_any_column_privilege(target_role.oid, c.oid, 'SELECT')
      ELSE
        (c.relkind IN ('r', 'p') AND NOT c.relrowsecurity AND (
          has_any_column_privilege(target_role.oid, c.oid, 'INSERT, UPDATE')
          OR has_table_privilege(target_role.oid, c.oid, 'DELETE')
          OR (has_any_column_privilege(target_role.oid, c.oid, 'SELECT') AND NOT (
            c.relkind = 'r' AND (n.nspname, c.relname) IN (
              ('runtime_attestation', 'backend_marker'), ('drizzle', '__drizzle_migrations')
            )
          ))
        ))
        OR (c.relkind IN ('r', 'p', 'v', 'm', 'f') AND (
          has_table_privilege(target_role.oid, c.oid, 'TRUNCATE, TRIGGER')
          OR has_any_column_privilege(target_role.oid, c.oid, 'REFERENCES')
        ))
        OR (c.relkind = 'm' AND has_any_column_privilege(target_role.oid, c.oid, 'SELECT'))
        OR (c.relkind IN ('v', 'f')
          AND (c.relkind = 'f' OR NOT 'security_invoker=true' = ANY(coalesce(c.reloptions, '{}')))
          AND (has_any_column_privilege(target_role.oid, c.oid, 'SELECT, INSERT, UPDATE')
            OR has_table_privilege(target_role.oid, c.oid, 'DELETE')))
      END
    ORDER BY n.nspname, c.relname LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Runtime grant target can bypass row security on: %.%', mismatch.nspname, mismatch.relname;
  END IF;

  IF has_function_privilege(target_role.oid, sale_function, 'EXECUTE WITH GRANT OPTION') THEN
    RAISE EXCEPTION 'Sale routine must not grant execution with grant option';
  END IF;

  -- The lock-only UPDATE(id) privileges depend on the original 0099 and 0101 trigger bodies.
  FOR guard IN
    SELECT * FROM (VALUES
      ('public.sponsor_reject_update_fn()', 'efe18a2091ea8d0d5a244ca0f9ef091a12cb54954e48b978521ab45956e1c486'),
      ('public.exchange_rate_reject_mutation_fn()', 'd8f9c4528a443a7aed81250b993c450349b62788c88b16fa83e2e866fda9609a')
    ) AS g(signature, body_sha256)
  LOOP
    IF NOT EXISTS (
      SELECT FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
      WHERE p.oid = to_regprocedure(guard.signature) AND p.proowner = owner_oid
        AND l.lanname = 'plpgsql' AND NOT p.prosecdef
        AND p.proconfig = ARRAY['search_path=pg_catalog, public']
        AND encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex') = guard.body_sha256
    ) THEN
      RAISE EXCEPTION 'Runtime row-lock guard function rejected: %', guard.signature;
    END IF;
  END LOOP;

  FOR guard IN
    SELECT * FROM (VALUES
      ('sponsors', 'wp16_sponsors_runtime_id_guard'),
      ('membership_plans', 'wp16_membership_plans_runtime_id_guard'),
      ('claim_transition_evidence', 'wp16_claim_transition_evidence_runtime_id_guard'),
      ('claim_documents', 'wp15_claim_documents_runtime_id_guard'),
      ('legal_entities', 'wp15_legal_entities_runtime_id_guard'),
      ('domain_events', 'wp15_domain_events_runtime_id_guard'),
      ('exchange_rate_books', 'exchange_rate_books_append_only')
    ) AS g(relation, trigger_name)
  LOOP
    IF NOT EXISTS (
      SELECT FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
      WHERE c.relnamespace = schema_row.oid AND c.relname = guard.relation
        AND t.tgname = guard.trigger_name AND t.tgenabled = 'O' AND NOT t.tgisinternal
        AND pg_get_triggerdef(t.oid) = CASE WHEN guard.relation = 'exchange_rate_books' THEN
          'CREATE TRIGGER exchange_rate_books_append_only BEFORE DELETE OR UPDATE OR TRUNCATE'
          || ' ON public.exchange_rate_books FOR EACH STATEMENT'
          || ' EXECUTE FUNCTION public.exchange_rate_reject_mutation_fn()'
        ELSE format(
          'CREATE TRIGGER %I BEFORE UPDATE OF id ON public.%I FOR EACH STATEMENT'
          || ' WHEN (((CURRENT_USER)::text ~ %L::text)) EXECUTE FUNCTION public.sponsor_reject_update_fn()',
          guard.trigger_name, guard.relation, role_pattern
        ) END
    ) THEN
      RAISE EXCEPTION 'Runtime row-lock guard rejected on public.%', guard.relation;
    END IF;
  END LOOP;

  -- Reconcile the target's actual entries only. RESTRICT preserves dependent grants.
  FOR existing IN
    SELECT 'SCHEMA public' AS object, a.*, true AS schema_acl FROM aclexplode(schema_row.nspacl) a
    WHERE a.grantee = target_role.oid
    UNION ALL
    SELECT format('%s public.%I', CASE WHEN c.relkind = 'S' THEN 'SEQUENCE' ELSE 'TABLE' END, c.relname),
      a.*, false
    FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
    WHERE c.relnamespace = schema_row.oid AND a.grantee = target_role.oid
    UNION ALL
    SELECT format('TABLE public.%I', c.relname), a.*, false
    FROM pg_attribute col JOIN pg_class c ON c.oid = col.attrelid
    CROSS JOIN LATERAL aclexplode(col.attacl) a
    WHERE c.relnamespace = schema_row.oid AND a.grantee = target_role.oid
    UNION ALL
    SELECT format('ROUTINE %s', p.oid::regprocedure), a.*, false
    FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
    WHERE p.pronamespace = schema_row.oid AND a.grantee = target_role.oid
  LOOP
    IF existing.schema_acl AND existing.is_grantable THEN
      RAISE EXCEPTION 'Grant option on public schema is forbidden';
    END IF;
    IF existing.schema_acl AND existing.privilege_type = 'USAGE'
      AND existing.grantor = schema_row.nspowner
      AND existing.grantor = 'pg_database_owner'::regrole AND database_row.datdba = owner_oid THEN
      keep_schema_usage := true;
    ELSIF existing.grantor <> owner_oid THEN
      RAISE EXCEPTION 'Unexpected runtime ACL grantor on %', existing.object;
    END IF;
  END LOOP;

  FOR existing IN
    SELECT 'SCHEMA public' AS object, a.privilege_type AS privilege
    FROM aclexplode(schema_row.nspacl) a WHERE a.grantee = target_role.oid AND a.grantor = owner_oid
    UNION ALL
    SELECT format('%s public.%I', CASE WHEN c.relkind = 'S' THEN 'SEQUENCE' ELSE 'TABLE' END, c.relname),
      a.privilege_type
    FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
    WHERE c.relnamespace = schema_row.oid AND a.grantee = target_role.oid
    UNION ALL
    SELECT format('TABLE public.%I', c.relname), format('%s (%I)', a.privilege_type, col.attname)
    FROM pg_attribute col JOIN pg_class c ON c.oid = col.attrelid
    CROSS JOIN LATERAL aclexplode(col.attacl) a
    WHERE c.relnamespace = schema_row.oid AND a.grantee = target_role.oid
    UNION ALL
    SELECT format('ROUTINE %s', p.oid::regprocedure), a.privilege_type
    FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
    WHERE p.pronamespace = schema_row.oid AND a.grantee = target_role.oid
  LOOP
    EXECUTE format('REVOKE %s ON %s FROM %I RESTRICT', existing.privilege, existing.object, target);
  END LOOP;

  IF EXISTS (
    SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
    WHERE c.relnamespace = schema_row.oid AND a.grantee = target_role.oid
    UNION ALL
    SELECT FROM pg_attribute col JOIN pg_class c ON c.oid = col.attrelid
    CROSS JOIN LATERAL aclexplode(col.attacl) a
    WHERE c.relnamespace = schema_row.oid AND a.grantee = target_role.oid
    UNION ALL
    SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
    WHERE p.pronamespace = schema_row.oid AND a.grantee = target_role.oid
    UNION ALL
    SELECT FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a
    WHERE n.oid = schema_row.oid AND a.grantee = target_role.oid
      AND NOT (keep_schema_usage AND a.grantor = schema_row.nspowner
        AND a.privilege_type = 'USAGE' AND NOT a.is_grantable)
  ) THEN
    RAISE EXCEPTION 'Runtime ACL cleanup left a direct grant';
  END IF;

  -- BEGIN RUNTIME GRANT LIST
  relation_grants := ARRAY[
    'GRANT SELECT, UPDATE (status) ON public.agent_clients TO %I',
    'GRANT SELECT, INSERT, UPDATE (status) ON public.agent_commissions TO %I',
    'GRANT SELECT, INSERT, UPDATE (tier, commission_rates, updated_at) ON public.agent_settings TO %I',
    'GRANT SELECT, INSERT, UPDATE (status, started_at, completed_at, error_code, error_message, request_json,
      response_json, output_json, review_status, reviewed_by) ON public.ai_runs TO %I',
    'GRANT SELECT, INSERT ON public.audit_log TO %I',
    'GRANT SELECT (tenant_id, billing_entity, provider_transaction_id, updated_at, id), INSERT, UPDATE
      (updated_at) ON public.billing_invoices TO %I',
    'GRANT SELECT (id), INSERT ON public.billing_ledger_entries TO %I',
    'GRANT SELECT, INSERT, UPDATE (name, slug, code, is_active, updated_at) ON public.branches TO %I',
    'GRANT SELECT, INSERT ON public.case_scoped_access_grants TO %I',
    'GRANT SELECT, INSERT, UPDATE ("updatedAt", claim_number, title, description, category, "companyName",
      amount, currency, incident_country_code, incident_jurisdiction, recovery_law,
      recovery_legal_tenant_id, case_lifecycle_state, recovery_lifecycle_state, lifecycle_version,
      "statusUpdatedAt", "staffId", "assignedAt", "assignedById") ON public.claim TO %I',
    'GRANT SELECT, INSERT, UPDATE (last_number, updated_at) ON public.claim_counters TO %I',
    'GRANT SELECT, INSERT ON public.claim_document_ai_extraction_consents TO %I',
    'GRANT SELECT, INSERT, UPDATE (id) ON public.claim_documents TO %I',
    'GRANT SELECT, INSERT, UPDATE (accepted_at, accepted_by_id, decision_next_status, decision_reason,
      decision_type, decline_reason_code, fee_percentage, legal_action_cap_percentage, minimum_fee,
      payment_authorization_state, signed_at, signed_by_user_id, terms_version,
      success_fee_recovered_amount, success_fee_currency_code, success_fee_amount,
      success_fee_collection_method, success_fee_deduction_allowed,
      success_fee_has_stored_payment_method, success_fee_invoice_due_at, success_fee_resolved_at,
      success_fee_resolved_by_id, success_fee_subscription_id, updated_at) ON
      public.claim_escalation_agreements TO %I',
    'GRANT SELECT, INSERT, UPDATE (acknowledged_at, acknowledged_by_staff_id) ON
      public.claim_information_request_evidence TO %I',
    'GRANT SELECT, INSERT, UPDATE (status, fulfilled_at, fulfilled_by_staff_id, fulfilled_document_id) ON
      public.claim_information_requests TO %I',
    'GRANT SELECT, INSERT, UPDATE (read_at) ON public.claim_messages TO %I',
    'GRANT SELECT, INSERT, UPDATE (reason_code, reason, documented_by_id, documented_at, updated_at) ON
      public.claim_recovery_no_fee_evidence TO %I',
    'GRANT SELECT, INSERT ON public.claim_stage_history TO %I',
    'GRANT SELECT, INSERT, UPDATE (revoked_at) ON public.claim_tracking_tokens TO %I',
    'GRANT SELECT, UPDATE (id) ON public.claim_transition_evidence TO %I',
    'GRANT SELECT, INSERT, UPDATE (response_payload, status, updated_at), DELETE ON
      public.commercial_action_idempotency TO %I',
    'GRANT SELECT, INSERT, UPDATE (completed_at) ON public.crm_activities TO %I',
    'GRANT SELECT ON public.crm_deal_stage_history TO %I',
    'GRANT SELECT ON public.crm_deals TO %I',
    'GRANT SELECT, INSERT, UPDATE (effective_to) ON public.crm_lead_ownership_history TO %I',
    'GRANT INSERT ON public.crm_lead_stage_history TO %I',
    'GRANT SELECT, INSERT, UPDATE (agent_id, branch_id, lost_at, stage, updated_at, won_at) ON
      public.crm_leads TO %I',
    'GRANT SELECT, INSERT ON public.crm_pipeline_snapshots TO %I',
    'GRANT SELECT ON public.crm_pipeline_stages TO %I',
    'GRANT SELECT ON public.crm_pipelines TO %I',
    'GRANT SELECT, INSERT ON public.crm_routing_assignments_audit TO %I',
    'GRANT SELECT, INSERT, UPDATE (cursor_value, last_idempotency_key, updated_at) ON
      public.crm_routing_cursors TO %I',
    'GRANT SELECT, INSERT, UPDATE (agent_pool, branch_id, effective_from, effective_to, enabled,
      fallback_agent_id, fallback_rule_id, lead_type, max_new_leads_per_agent_per_day,
      max_open_leads_per_agent, priority, source, strategy, updated_at, utm_campaign, utm_medium,
      utm_source, archived_at) ON public.crm_routing_rules TO %I',
    'GRANT SELECT, INSERT ON public.crm_task_history TO %I',
    'GRANT SELECT, INSERT, UPDATE (assigned_actor_id, assigned_branch_id, assigned_kind, assigned_role,
      assigned_team_id, assigned_tenant_id, cancelled_at, cancellation_reason_code, completed_at,
      completion_reason_code, due_at, lifecycle_version, priority, reopened_at, reopen_reason_code,
      status, updated_at) ON public.crm_tasks TO %I',
    'GRANT INSERT ON public.document_access_log TO %I',
    'GRANT SELECT, INSERT, UPDATE (review_status, reviewed_by, extracted_json, warnings, updated_at), DELETE
      ON public.document_extractions TO %I',
    'GRANT SELECT, INSERT, UPDATE (deleted_at, deleted_by) ON public.documents TO %I',
    'GRANT SELECT, INSERT ON public.domain_event_deliveries TO %I',
    'GRANT SELECT, INSERT, UPDATE (id) ON public.domain_events TO %I',
    'GRANT SELECT, INSERT ON public.email_campaign_logs TO %I',
    'GRANT SELECT, INSERT, UPDATE (status, error, provider_message_id, sent_at, subscription_id) ON
      public.engagement_email_sends TO %I',
    'GRANT SELECT, INSERT, UPDATE (category, counterparty, desired_outcome, incident_date, issue_type,
      resume_step, summary, updated_at, version), DELETE ON public.free_start_drafts TO %I',
    'GRANT SELECT, INSERT, UPDATE (status, is_resubmission, verified_by, verified_at, verification_note,
      updated_at) ON public.lead_payment_attempts TO %I',
    'GRANT SELECT, UPDATE (id) ON public.legal_entities TO %I',
    'GRANT SELECT, INSERT ON public.member_activities TO %I',
    'GRANT SELECT, INSERT, UPDATE (status, converted_user_id, notes, updated_at) ON public.member_leads TO %I',
    'GRANT SELECT, INSERT, UPDATE (type, content, is_pinned, is_internal, follow_up_date, updated_at), DELETE
      ON public.member_notes TO %I',
    'GRANT SELECT, INSERT, UPDATE (status, updated_at, approved_at, credited_at, paid_at, voided_at) ON
      public.member_referral_rewards TO %I',
    'GRANT SELECT, INSERT, UPDATE (enabled, reward_type, fixed_reward_cents, percent_reward_bps,
      referred_member_reward_type, referred_member_fixed_reward_cents,
      referred_member_percent_reward_bps, settlement_mode, payout_threshold_cents, fraud_review_enabled,
      currency_code, qualifying_event_type, updated_at) ON public.member_referral_settings TO %I',
    'GRANT INSERT ON public.membership_cards TO %I',
    'GRANT SELECT, UPDATE (id) ON public.membership_plans TO %I',
    'GRANT SELECT, INSERT, UPDATE (is_read), DELETE ON public.notifications TO %I',
    'GRANT INSERT ON public.nps_survey_responses TO %I',
    'GRANT SELECT, INSERT, UPDATE (used_at) ON public.nps_survey_tokens TO %I',
    'GRANT SELECT, INSERT, UPDATE (provider, policy_number, analysis_json) ON public.policies TO %I',
    'GRANT SELECT, INSERT, UPDATE (p256dh, auth, user_agent, updated_at), DELETE ON public.push_subscriptions
      TO %I',
    'GRANT SELECT ON public.referrals TO %I',
    'GRANT SELECT, INSERT ON public.service_usage TO %I',
    'GRANT SELECT, INSERT ON public.share_packs TO %I',
    'GRANT SELECT, INSERT, UPDATE (agent_id, branch_id, provider_subscription_id, provider_customer_id,
      provider, status, plan_id, plan_key, current_period_start, current_period_end,
      cancel_at_period_end, canceled_at, past_due_at, grace_period_ends_at, dunning_attempt_count,
      last_dunning_at, provider_event_occurred_at, provider_event_id, updated_at) ON
      public.subscriptions TO %I',
    'GRANT SELECT, INSERT, UPDATE (staff_id, status, accepted_at, accepted_by_id, reassigned_at,
      reassigned_by_id, reassign_reason, closed_at, closed_by_id, close_reason, lifecycle_version,
      public_response, public_response_at, public_response_by_id, public_response_version,
      public_response_acknowledged_at, public_response_acknowledged_by_id,
      public_response_acknowledged_version, member_reply, member_reply_at,
      member_reply_response_version, updated_at) ON public.support_handoffs TO %I',
    'GRANT SELECT, INSERT, UPDATE (value, updated_at) ON public.tenant_settings TO %I',
    'GRANT SELECT, INSERT, UPDATE (role, branch_id, "agentId", assisted_by_agent_id, created_by, "updatedAt",
      referral_code, tenant_classification_pending, residence_country) ON public."user" TO %I',
    'GRANT SELECT, INSERT, UPDATE (email_claim_updates, email_marketing, email_newsletter,
      push_claim_updates, push_messages, in_app_all, updated_at) ON public.user_notification_preferences
      TO %I',
    'GRANT SELECT, INSERT, DELETE ON public.user_roles TO %I',
    'GRANT SELECT (id, tenant_id, processing_scope_key, provider_transaction_id, payload, provider,
      signature_valid, event_type, processing_result, event_id) ON public.webhook_events TO %I',
    'GRANT UPDATE (id) ON public.sponsors TO %I',
    'GRANT SELECT, INSERT ON public.exchange_rate_books, public.exchange_rates
      TO %I',
    'GRANT UPDATE (id) ON public.exchange_rate_books TO %I',
    'GRANT SELECT ON public.membership_sale_kinds, public.membership_sale_channels TO %I',
    'GRANT SELECT, INSERT ON public.membership_plan_versions,
      public.membership_sales, public.membership_ledger_entries TO %I',
    'GRANT INSERT ON public.membership_sale_claims TO %I',
    'GRANT SELECT (tenant_id, operation_key, request_hash) ON public.membership_sale_claims TO %I',
    'GRANT UPDATE (withdrawn_at, withdrawn_by) ON public.membership_plan_versions TO %I',
    'GRANT SELECT, INSERT ON public.exchange_rate_verifications TO %I',
    'GRANT SELECT ON public.exchange_rate_verification_limits TO %I',
    'GRANT SELECT, INSERT, UPDATE ON public.notification_deliveries TO %I',
    'GRANT SELECT, INSERT ON public.claim_response_requests TO %I',
    'GRANT UPDATE (answered_at, answered_by, answer_kind, answer_message_id)
      ON public.claim_response_requests TO %I',
    'GRANT SELECT, INSERT, UPDATE ON public.user_locale_preferences TO %I',
    'GRANT SELECT, INSERT ON public.support_handoff_first_responses TO %I',
    'GRANT SELECT, INSERT ON public.notification_preview_restrictions TO %I',
    'GRANT SELECT, INSERT ON public.claim_authorities, public.claim_correspondence,
      public.claim_correspondence_documents, public.claim_case_fields TO %I',
    'GRANT UPDATE (other_vehicle_country_code, insurance_proof_reference, outside_handling_party,
      coverage_verification_status, case_follow_up_at, updated_by_staff_id, updated_at)
      ON public.claim_case_fields TO %I',
    'GRANT UPDATE (revoked_at, revoked_by_user_id) ON public.claim_authorities TO %I',
    'GRANT UPDATE (follow_up_at) ON public.claim_correspondence TO %I',
    'GRANT SELECT ON public.legal_document_versions TO %I',
    'GRANT SELECT, INSERT ON public.legal_acceptances TO %I',
    'GRANT SELECT (id, tenant_id, branch_id, source_lead_id, legal_name),
    INSERT (id, tenant_id, branch_id, source_lead_id, legal_name, registration_number, tax_number,
      billing_contact_name, billing_contact_email, created_by, created_at, updated_at)
    ON public.sponsors TO %I',
    'GRANT SELECT (id, tenant_id, sponsor_id, term_start, term_end, legal_entity_id, plan_key, plan_id,
      terminated_effective_at, terminated_by, terminated_at, created_by, created_at),
    INSERT (id, tenant_id, sponsor_id, term_start, term_end, legal_entity_id, plan_key, plan_id,
      terminated_effective_at, terminated_by, terminated_at, created_by, created_at),
    UPDATE (terminated_effective_at, terminated_by, terminated_at)
    ON public.sponsor_terms TO %I',
    'GRANT SELECT (id, tenant_id, term_id, revision, seat_count, price_per_seat_minor, currency,
      contract_reference, terms_version, created_by),
    INSERT (id, tenant_id, term_id, revision, seat_count, price_per_seat_minor, currency,
      contract_reference, terms_version, created_by, created_at)
    ON public.sponsor_term_revisions TO %I',
    'GRANT SELECT (id, tenant_id, revision_id, decision, decided_by),
    INSERT (id, tenant_id, revision_id, decision, decided_by, decided_at, invoice_reference)
    ON public.sponsor_revision_decisions TO %I',
    'GRANT SELECT (id, tenant_id, term_id, first_name, last_name, email_normalized, email_hmac, user_id,
      conflict_decision, conflict_decided_at, added_by, added_at, left_company_at, opted_out_at,
      starts_at, handover_intent_id, revoked_at, revoked_reason, outcome, review_reason, optout_token_hash),
    INSERT (id, tenant_id, term_id, first_name, last_name, email_normalized, email_hmac, user_id,
      conflict_decision, conflict_decided_at, added_by, added_at, left_company_at, opted_out_at,
      starts_at, handover_intent_id, revoked_at, revoked_reason, outcome, review_reason, optout_token_hash),
    UPDATE (conflict_decision, conflict_decided_at, outcome, review_reason, user_id, starts_at,
      handover_intent_id, revoked_at, revoked_reason, opted_out_at, left_company_at)
    ON public.sponsor_roster_entries TO %I',
    'GRANT SELECT (id, tenant_id, user_id, subscription_id, provider_subscription_id, state,
      staff_disposition, restoration_cutoff, cancel_dispatched_at, dispatch_period_ends_at, attempts,
      next_attempt_at, paid_until, paid_until_evidence, canceled_confirmed_at, reconciliation_closed_at, updated_at),
    INSERT (id, tenant_id, user_id, subscription_id, provider_subscription_id, state, staff_disposition,
      staff_evidence_id, restoration_cutoff, cancel_dispatched_at, dispatch_period_ends_at, attempts,
      next_attempt_at, paid_until, paid_until_evidence, canceled_confirmed_at, reconciled_through,
      reconciliation_closed_at, created_at, updated_at),
    UPDATE (cancel_dispatched_at, dispatch_period_ends_at, attempts, state, updated_at, paid_until,
      paid_until_evidence, canceled_confirmed_at, reconciled_through, reconciliation_closed_at,
      next_attempt_at, staff_disposition, staff_evidence_id, restoration_cutoff)
    ON public.sponsor_handover_intents TO %I',
    'GRANT SELECT (id, tenant_id, intent_id, attempt_no, dispatched_at, outcome),
    INSERT (id, tenant_id, intent_id, attempt_no, dispatched_at, authorizing_entry_id, authorizing_term_id,
      authorizing_term_start, authorizing_end, boundary_at, outcome, evidence_ref, resolved_at),
    UPDATE (outcome, evidence_ref, resolved_at)
    ON public.sponsor_handover_cancel_attempts TO %I',
    'GRANT SELECT (id, tenant_id, intent_id, provider_transaction_id, billing_period_starts_at, found_at, staff_task_id),
    INSERT (id, tenant_id, intent_id, provider_transaction_id, billing_period_starts_at, found_at, staff_task_id),
    UPDATE (staff_task_id)
    ON public.sponsor_handover_charges TO %I',
    'GRANT SELECT (id, tenant_id, roster_entry_id, handover_intent_id, user_id, kind, idempotency_key,
      state, lease_until, attempts, next_attempt_at, terminal_at, last_error_code, created_at),
    INSERT (id, tenant_id, roster_entry_id, handover_intent_id, user_id, kind, idempotency_key,
      state, lease_until, attempts, next_attempt_at, terminal_at, last_error_code, created_at),
    UPDATE (state, lease_until, attempts, next_attempt_at, terminal_at, last_error_code)
    ON public.sponsor_mail_outbox TO %I',
    'GRANT SELECT ON public.exchange_rate_check_windows TO %I',
    'GRANT SELECT, INSERT ON public.exchange_rate_check_events TO %I',
    'GRANT SELECT ON public.claim_inbound_object_verifications TO %I',
    'GRANT SELECT ON public.claim_inbound_pilot_cases, public.claim_inbound_upload_decisions,
      public.claim_correspondence_received_seals, public.claim_correspondence_received_documents
      TO %I',
    'GRANT INSERT (tenant_id, claim_id, correlation_id, classification, decided_by, role_basis,
      recipient_id, uploader_id, office_receipt_ref, document_id, bucket, file_path, file_name, mime_type, file_size, sha256)
      ON public.claim_inbound_upload_decisions TO %I',
    'GRANT INSERT (tenant_id, claim_id, correspondence_id, document_count)
      ON public.claim_correspondence_received_seals TO %I',
    'GRANT INSERT (tenant_id, claim_id, correspondence_id, claim_document_id)
      ON public.claim_correspondence_received_documents TO %I'
  ];
  -- END RUNTIME GRANT LIST

  -- Derive the relations from the same statements we will execute. Keep their
  -- RLS posture stable through commit by locking out ALTER TABLE.
  FOR relation_name IN
    SELECT DISTINCT relation
    FROM unnest(relation_grants) AS grants(statement)
    CROSS JOIN LATERAL regexp_split_to_table(coalesce(substring(statement FROM
      '\sON\s+(public\.(?:"[a-z_0-9]+"|[a-z_0-9]+)(?:,\s+public\.(?:"[a-z_0-9]+"|[a-z_0-9]+))*)\s+TO %I$'
    ), ''), ',\s+') AS names(relation)
    ORDER BY 1
  LOOP
    IF relation_name = '' THEN
      RAISE EXCEPTION 'Invalid runtime relation grant list';
    END IF;
    EXECUTE format('LOCK TABLE %s IN ACCESS SHARE MODE', relation_name);
    IF NOT EXISTS (
      SELECT FROM pg_class c WHERE c.oid = to_regclass(relation_name)
        AND c.relkind IN ('r', 'p') AND c.relrowsecurity
        AND c.relforcerowsecurity = (c.relname::text = ANY(forced_rls_relations))
    ) THEN
      RAISE EXCEPTION 'Runtime relation RLS posture rejected on %', relation_name;
    END IF;
  END LOOP;

  IF NOT keep_schema_usage THEN
    EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', target);
  END IF;
  FOREACH grant_statement IN ARRAY relation_grants LOOP
    EXECUTE format(grant_statement, target);
  END LOOP;
  FOR routine IN SELECT unnest(granted_routines) AS signature LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I', routine.signature, target);
  END LOOP;

  -- After cleanup, direct grants can only come from the literal list above. Compare
  -- effective privileges with those grants to detect additional authority, including PUBLIC.
  WITH relations AS (
    SELECT c.oid, c.relname, c.relacl FROM pg_class c
    WHERE c.relnamespace = schema_row.oid AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
  ), privileges AS (
    SELECT unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']
      || CASE WHEN server_version >= 170000 THEN ARRAY['MAINTAIN'] ELSE ARRAY[]::text[] END) AS privilege
  ), table_checks AS (
    SELECT c.oid, c.relname, p.privilege, EXISTS (
      SELECT FROM aclexplode(c.relacl) a WHERE a.grantee = target_role.oid
        AND a.grantor = owner_oid AND a.privilege_type = p.privilege AND NOT a.is_grantable
    ) AS granted
    FROM relations c CROSS JOIN privileges p
  )
  SELECT relation, column_name, privilege INTO mismatch FROM (
    SELECT c.relname AS relation, NULL::name AS column_name, c.privilege FROM table_checks c
    WHERE has_table_privilege(target_role.oid, c.oid, c.privilege) <> c.granted
      OR has_table_privilege(target_role.oid, c.oid, c.privilege || ' WITH GRANT OPTION')
    UNION ALL
    SELECT c.relname, col.attname, c.privilege FROM table_checks c
    JOIN pg_attribute col ON col.attrelid = c.oid AND col.attnum > 0 AND NOT col.attisdropped
    WHERE c.privilege IN ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES') AND (
      has_column_privilege(target_role.oid, c.oid, col.attnum, c.privilege) <> (c.granted OR EXISTS (
        SELECT FROM aclexplode(col.attacl) a WHERE a.grantee = target_role.oid
          AND a.grantor = owner_oid AND a.privilege_type = c.privilege AND NOT a.is_grantable
      )) OR has_column_privilege(target_role.oid, c.oid, col.attnum, c.privilege || ' WITH GRANT OPTION')
    )
    UNION ALL
    SELECT c.relname, NULL::name, p.privilege FROM pg_class c
    CROSS JOIN unnest(ARRAY['SELECT', 'UPDATE', 'USAGE']) AS p(privilege)
    WHERE c.relnamespace = schema_row.oid AND c.relkind = 'S'
      AND has_sequence_privilege(target_role.oid, c.oid, p.privilege)
  ) failures LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Unexpected effective runtime % on public.%.%',
      mismatch.privilege, mismatch.relation, coalesce(mismatch.column_name::text, '*');
  END IF;

  IF NOT has_schema_privilege(target_role.oid, schema_row.oid, 'USAGE')
    OR has_schema_privilege(target_role.oid, schema_row.oid, 'USAGE WITH GRANT OPTION')
    OR NOT EXISTS (
      SELECT FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a
      WHERE n.oid = schema_row.oid AND a.grantee = target_role.oid
        AND a.privilege_type = 'USAGE' AND NOT a.is_grantable
        AND (a.grantor = owner_oid OR (a.grantor = 'pg_database_owner'::regrole
          AND n.nspowner = a.grantor AND database_row.datdba = owner_oid))
    ) THEN
    RAISE EXCEPTION 'Runtime schema USAGE must be effective without grant option';
  END IF;

  FOR routine IN
    SELECT p.oid, p.proowner, p.prosecdef, p.proacl FROM pg_proc p
    WHERE p.oid = ANY(granted_routines)
  LOOP
    IF routine.proowner <> owner_oid OR routine.prosecdef
      OR NOT has_function_privilege(target_role.oid, routine.oid, 'EXECUTE')
      OR has_function_privilege(target_role.oid, routine.oid, 'EXECUTE WITH GRANT OPTION')
      OR NOT EXISTS (
        SELECT FROM aclexplode(routine.proacl) a WHERE a.grantee = target_role.oid
          AND a.grantor = owner_oid AND a.privilege_type = 'EXECUTE' AND NOT a.is_grantable
      ) THEN
      RAISE EXCEPTION 'Required runtime EXECUTE rejected on %', routine.oid::regprocedure;
    END IF;
  END LOOP;
  IF EXISTS (
    SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    WHERE p.oid = sale_function AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
  ) OR EXISTS (
    -- The seven ownership transfers in 0114, in migration order.
    SELECT FROM unnest(ARRAY[
      'public.claim_inbound_lock_staff_branch(text, text)',
      'public.claim_inbound_document_home_guard_fn()',
      'public.claim_inbound_decision_actor_scope_guard_fn()',
      'public.claim_inbound_staff_scope_guard_fn()',
      'public.claim_inbound_owner_guard_fn()',
      'public.claim_received_document_actor_scope_guard_fn()',
      'public.record_claim_inbound_object_verification(uuid, text, text, integer, text)'
    ]::regprocedure[] || provision_function) AS protected(routine_oid)
    WHERE has_function_privilege(target_role.oid, protected.routine_oid, 'EXECUTE')
  ) OR EXISTS (
    SELECT FROM pg_roles r WHERE r.rolname IN (
      'interdomestik_wp12_guard', 'interdomestik_wp12_receipt_writer', 'interdomestik_wp12_verifier'
    ) AND (pg_has_role(target_role.oid, r.oid, 'MEMBER') OR pg_has_role(target_role.oid, r.oid, 'SET'))
  ) THEN
    RAISE EXCEPTION 'Protected runtime routine or WP-12 role is reachable';
  END IF;
END;
$runtime_grants$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.interdomestik_apply_runtime_grants(name) FROM PUBLIC;
--> statement-breakpoint
DO $runtime_provision$
DECLARE
  grantee name;
BEGIN
  FOR grantee IN
    SELECT rolname FROM pg_catalog.pg_roles
    WHERE rolname IN ('anon', 'authenticated', 'service_role')
      OR rolname::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$'
  LOOP
    EXECUTE pg_catalog.format('REVOKE EXECUTE ON FUNCTION public.interdomestik_apply_runtime_grants(name) FROM %I', grantee);
  END LOOP;
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'interdomestik_runtime_rls') THEN
    PERFORM public.interdomestik_apply_runtime_grants('interdomestik_runtime_rls');
  END IF;
END;
$runtime_provision$;
