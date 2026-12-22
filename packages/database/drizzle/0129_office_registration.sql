CREATE TABLE "office_identity_approvals" (
	"tenant_id" text PRIMARY KEY NOT NULL,
	"approval_ref" text NOT NULL,
	"normalization_version" text NOT NULL,
	"approved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "office_identity_approval_ref_ck" CHECK ("office_identity_approvals"."approval_ref" ~ '^[a-z][a-z0-9_]{0,31}:([0-9a-f]{64}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'),
	CONSTRAINT "office_identity_approval_version_ck" CHECK ("office_identity_approvals"."normalization_version" = 'office-mailbox-v1')
);
--> statement-breakpoint
ALTER TABLE "office_identity_approvals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "office_operator_role_versions" (
	"tenant_id" text NOT NULL,
	"user_id" text NOT NULL,
	"version" integer NOT NULL,
	"grantor_id" text,
	"changed_at" timestamp with time zone NOT NULL,
	"staff_provenance" text,
	"staff_grantor_id" text,
	CONSTRAINT "office_operator_role_versions_pk" PRIMARY KEY("tenant_id","user_id"),
	CONSTRAINT "office_operator_role_version_ck" CHECK ("office_operator_role_versions"."version" >= 0 AND isfinite("office_operator_role_versions"."changed_at")),
	CONSTRAINT "office_operator_staff_provenance_ck" CHECK (("office_operator_role_versions"."staff_provenance" is null and "office_operator_role_versions"."staff_grantor_id" is null)
        or ("office_operator_role_versions"."staff_provenance" = 'owner_baseline' and "office_operator_role_versions"."staff_grantor_id" is null)
        or ("office_operator_role_versions"."staff_provenance" = 'k1_grant' and "office_operator_role_versions"."staff_grantor_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "office_operator_role_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "office_registration_receipts" (
	"tenant_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"operation_key" uuid NOT NULL,
	"registration_id" uuid NOT NULL,
	"operation" text NOT NULL,
	"request_digest" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "office_registration_receipts_pk" PRIMARY KEY("tenant_id","actor_id","operation_key"),
	CONSTRAINT "office_registration_receipt_operation_ck" CHECK ("office_registration_receipts"."operation" in ('submit', 'verify_proof', 'reject', 'approve_and_fulfill', 'suspend')),
	CONSTRAINT "office_registration_receipt_digest_ck" CHECK ("office_registration_receipts"."request_digest" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "office_registration_receipts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "office_registration_scopes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"legal_entity_id" text NOT NULL,
	"source_key" text NOT NULL,
	"case_id" uuid NOT NULL,
	"mailbox_commitment" text NOT NULL,
	"release_ref" text NOT NULL,
	"owner_ref" text NOT NULL,
	"recorder_id" text NOT NULL,
	"proof_reviewer_id" text NOT NULL,
	"decider_id" text NOT NULL,
	"case_verifier_id" text NOT NULL,
	"converter_id" text NOT NULL,
	"recorder_version" integer NOT NULL,
	"proof_reviewer_version" integer NOT NULL,
	"decider_version" integer NOT NULL,
	"valid_from" timestamp with time zone NOT NULL,
	"valid_until" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "office_registration_scopes_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "office_registration_scopes_source_uq" UNIQUE("source_key"),
	CONSTRAINT "office_registration_scopes_case_uq" UNIQUE("case_id"),
	CONSTRAINT "office_registration_scopes_mailbox_uq" UNIQUE("tenant_id","mailbox_commitment"),
	CONSTRAINT "office_registration_scope_source_ck" CHECK ("office_registration_scopes"."source_key" = 'office:' || "office_registration_scopes"."id"::text),
	CONSTRAINT "office_registration_scope_refs_ck" CHECK ("office_registration_scopes"."mailbox_commitment" ~ '^[0-9a-f]{64}$'
        and "office_registration_scopes"."release_ref" ~ '^[a-z][a-z0-9_]{0,31}:([0-9a-f]{64}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'
        and "office_registration_scopes"."owner_ref" ~ '^[a-z][a-z0-9_]{0,31}:([0-9a-f]{64}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'),
	CONSTRAINT "office_registration_scope_operators_ck" CHECK ("office_registration_scopes"."recorder_id" <> "office_registration_scopes"."proof_reviewer_id"
        and "office_registration_scopes"."recorder_id" <> "office_registration_scopes"."decider_id"
        and "office_registration_scopes"."proof_reviewer_id" <> "office_registration_scopes"."decider_id"
        and "office_registration_scopes"."converter_id" not in ("office_registration_scopes"."recorder_id", "office_registration_scopes"."proof_reviewer_id", "office_registration_scopes"."decider_id")
        and "office_registration_scopes"."case_verifier_id" not in ("office_registration_scopes"."recorder_id", "office_registration_scopes"."converter_id")),
	CONSTRAINT "office_registration_scope_window_ck" CHECK (isfinite("office_registration_scopes"."valid_from") and isfinite("office_registration_scopes"."valid_until")
        and "office_registration_scopes"."valid_from" < "office_registration_scopes"."valid_until"
        and "office_registration_scopes"."valid_until" <= "office_registration_scopes"."valid_from" + interval '120 days'
        and least("office_registration_scopes"."recorder_version", "office_registration_scopes"."proof_reviewer_version", "office_registration_scopes"."decider_version") >= 0)
);
--> statement-breakpoint
ALTER TABLE "office_registration_scopes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "office_registrations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"scope_id" uuid NOT NULL,
	"state" text NOT NULL,
	"revision" integer NOT NULL,
	"list_id" text,
	"row_id" text,
	"member_name" text,
	"member_email" text,
	"proof_reviewed_by" text,
	"proof_reviewed_at" timestamp with time zone,
	"proof_evidence_ref" text,
	"proof_paid_through" date,
	"member_user_id" text,
	"period_id" uuid,
	"suspension_reason" text,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "office_registrations_scope_uq" UNIQUE("scope_id"),
	CONSTRAINT "office_registration_state_ck" CHECK ("office_registrations"."state" in ('authorized', 'pending', 'proof_verified', 'rejected', 'registered', 'suspended')
        and "office_registrations"."revision" >= 0 and isfinite("office_registrations"."updated_at")),
	CONSTRAINT "office_registration_submission_ck" CHECK (("office_registrations"."state" = 'authorized') = ("office_registrations"."list_id" is null)
        and num_nonnulls("office_registrations"."list_id", "office_registrations"."row_id", "office_registrations"."member_name", "office_registrations"."member_email") in (0, 4)
        and ("office_registrations"."member_email" is null or ("office_registrations"."member_email" = lower(btrim("office_registrations"."member_email"))
          and "office_registrations"."member_email" ~ '^[^@[:space:]]+@[^@[:space:]]+$'))
        and ("office_registrations"."member_name" is null or "office_registrations"."member_name" ~ '[^[:space:]]')),
	CONSTRAINT "office_registration_proof_ck" CHECK (num_nonnulls("office_registrations"."proof_reviewed_by", "office_registrations"."proof_reviewed_at", "office_registrations"."proof_evidence_ref", "office_registrations"."proof_paid_through")
          = case when "office_registrations"."state" in ('proof_verified', 'registered', 'suspended') then 4
            when "office_registrations"."state" in ('authorized', 'pending') then 0
            else num_nonnulls("office_registrations"."proof_reviewed_by") * 4 end
        and ("office_registrations"."proof_reviewed_at" is null or isfinite("office_registrations"."proof_reviewed_at"))),
	CONSTRAINT "office_registration_member_ck" CHECK ((("office_registrations"."state" in ('registered', 'suspended')) = ("office_registrations"."member_user_id" is not null))
        and ("office_registrations"."member_user_id" is null) = ("office_registrations"."period_id" is null)
        and (("office_registrations"."state" = 'suspended') = ("office_registrations"."suspension_reason" is not null))
        and ("office_registrations"."suspension_reason" is null or "office_registrations"."suspension_reason" ~ '^[a-z][a-z0-9_]{0,31}$'))
);
--> statement-breakpoint
ALTER TABLE "office_registrations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "office_registration_receipts" ADD CONSTRAINT "office_registration_receipts_registration_id_office_registrations_id_fk" FOREIGN KEY ("registration_id") REFERENCES "public"."office_registrations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_registrations" ADD CONSTRAINT "office_registrations_scope_fk" FOREIGN KEY ("tenant_id","scope_id") REFERENCES "public"."office_registration_scopes"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------
-- Staff-intake PR 3 (custom SQL). Office registration is dormant: every command refuses until a
-- release-installed office_identity_approvals row records the owner and DPO approval of the office
-- identifier class (normalization office-mailbox-v1). The stable-identity pair on the import row
-- stays NULL (existing membership_import_rows_identity_ck). No real data is admitted by this file.
-- ---------------------------------------------------------------------------------------------
-- SQL-managed composite tenant references outside the private office schema.
ALTER TABLE "office_operator_role_versions" ADD CONSTRAINT "office_operator_role_versions_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_registration_scopes" ADD CONSTRAINT "office_registration_scopes_branch_fk" FOREIGN KEY ("tenant_id","branch_id") REFERENCES "public"."branches"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_registration_scopes" ADD CONSTRAINT "office_registration_scopes_entity_fk" FOREIGN KEY ("tenant_id","legal_entity_id") REFERENCES "public"."legal_entities"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_registration_scopes" ADD CONSTRAINT "office_registration_scopes_recorder_fk" FOREIGN KEY ("tenant_id","recorder_id") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_registration_scopes" ADD CONSTRAINT "office_registration_scopes_reviewer_fk" FOREIGN KEY ("tenant_id","proof_reviewer_id") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_registration_scopes" ADD CONSTRAINT "office_registration_scopes_decider_fk" FOREIGN KEY ("tenant_id","decider_id") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_registration_scopes" ADD CONSTRAINT "office_registration_scopes_case_verifier_fk" FOREIGN KEY ("tenant_id","case_verifier_id") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_registration_scopes" ADD CONSTRAINT "office_registration_scopes_converter_fk" FOREIGN KEY ("tenant_id","converter_id") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_registrations" ADD CONSTRAINT "office_registrations_member_fk" FOREIGN KEY ("tenant_id","member_user_id") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_registrations" ADD CONSTRAINT "office_registrations_period_fk" FOREIGN KEY ("tenant_id","period_id") REFERENCES "public"."membership_periods"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- Restrict only the two WP18 revision audiences. The migration owner anchors both policies
-- even before the first provision and after DROP OWNED removes the last runtime.
DO $office_runtime$
DECLARE
  predecessor pg_catalog.pg_proc%ROWTYPE;
  successor pg_catalog.pg_proc%ROWTYPE;
  definition text;
  body text;
  validator text;
  saved_path text := current_setting('search_path');
  saved_timeout text := current_setting('lock_timeout');
  entry_anchor constant text := '  IF current_setting(''server_version_num'')::integer < 160000 THEN';
  validation_end constant text := '  -- Same reviewed extension exceptions';
  exit_anchor constant text := $end$    RAISE EXCEPTION 'Protected runtime routine or WP-12 role is reachable';
  END IF;$end$;
  anchor text;
  -- Refuse other callers before either lock. Keep the complete inherited validation
  -- (including the target and schema ACL reads) after any wait, without stale snapshots.
  acquire constant text := $lock$
  IF NOT EXISTS (
    SELECT FROM pg_proc p JOIN pg_class c ON c.relowner = p.proowner
    WHERE p.oid = 'public.interdomestik_apply_runtime_grants(name)'::regprocedure
      AND c.oid = 'public.membership_prior_paid_list_revisions'::regclass
      AND p.proowner = current_user::regrole
  ) THEN
    RAISE EXCEPTION 'Runtime grants must be applied by the migration owner';
  END IF;
  IF current_setting('lock_timeout')::interval NOT BETWEEN interval '1 ms' AND interval '5 s' THEN
    PERFORM set_config('lock_timeout', '5s', true);
  END IF;
  PERFORM pg_advisory_xact_lock(930802);
  LOCK TABLE public.membership_prior_paid_list_revisions IN ACCESS SHARE MODE;
$lock$;
  -- Bootstrap only. Pre-WP18 E2E accounts do not have this direct owner-issued profile.
  -- Subsequent calls carry the locked policy audience, never a copy of the grant list.
  initial_members constant text := $initial$
    SELECT r.oid, r.rolname FROM pg_roles r
    WHERE r.rolname::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$'
      AND (SELECT count(*) = 2 AND bool_and(a.grantor = c.relowner AND NOT a.is_grantable
        AND a.privilege_type IN ('SELECT','INSERT'))
        FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
        WHERE c.oid = 'public.membership_import_receipts'::regclass
          AND c.relowner = current_user::regrole AND a.grantee = r.oid)
      AND NOT EXISTS (SELECT FROM pg_attribute col CROSS JOIN LATERAL aclexplode(col.attacl) a
        WHERE col.attrelid = 'public.membership_import_receipts'::regclass
          AND NOT col.attisdropped AND a.grantee = r.oid)
      AND NOT EXISTS (SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
        WHERE c.oid = revisions AND a.grantee = r.oid)
      AND (SELECT count(*) = 18 AND bool_and(a.grantor = current_user::regrole AND NOT a.is_grantable
        AND a.privilege_type IN ('SELECT','INSERT') AND col.attname IN
          ('tenant_id','legal_entity_id','list_id','origin','digest','revision','event_kind','actor_user_id','occurred_at'))
        FROM pg_attribute col CROSS JOIN LATERAL aclexplode(col.attacl) a
        WHERE col.attrelid = revisions AND NOT col.attisdropped AND a.grantee = r.oid)
$initial$;
  carried_members constant text := $carried$
    SELECT r.oid, r.rolname FROM pg_roles r
    WHERE r.oid = ANY(previous_roles) AND r.oid <> current_user::regrole AND r.oid <> target_role.oid
$carried$;
  reconcile text := $step$
  DECLARE
    revisions constant oid := 'public.membership_prior_paid_list_revisions'::regclass;
    previous_roles oid[];
    expected oid[] := ARRAY[current_user::regrole::oid/*target*/];
    wp18_candidate record;
    policy_name name;
    audience text;
  BEGIN
    IF NOT EXISTS (SELECT FROM pg_class WHERE oid = revisions AND relowner = current_user::regrole) THEN
      RAISE EXCEPTION 'WP18 revision table owner rejected';
    END IF;
    FOREACH policy_name IN ARRAY ARRAY['wp18_revision_read','wp18_revision_approve'] LOOP
      SELECT ARRAY(SELECT id FROM unnest(p.polroles) id ORDER BY id)
        INTO STRICT previous_roles FROM pg_policy p
        WHERE p.polrelid = revisions AND p.polname = policy_name AND p.polpermissive
          AND p.polcmd = CASE WHEN policy_name = 'wp18_revision_read' THEN 'r' ELSE 'a' END::"char"
          AND (p.polqual IS NOT NULL) = (policy_name = 'wp18_revision_read')
          AND (p.polwithcheck IS NOT NULL) = (policy_name = 'wp18_revision_approve')
          AND (previous_roles IS NULL OR previous_roles = ARRAY(SELECT id FROM unnest(p.polroles) id ORDER BY id));
    END LOOP;
    IF /*invalid audience*/ THEN
      RAISE EXCEPTION 'Unexpected WP18 revision audience';
    END IF;
    FOR wp18_candidate IN /*members*/ LOOP
      BEGIN
        -- The pinned target validation runs here without its subsequent grant statements.
        /*validate*/
        expected := array_append(expected, wp18_candidate.oid);
      EXCEPTION WHEN raise_exception THEN
        /*invalid member*/
      END;
    END LOOP;
    SELECT array_agg(r.oid ORDER BY r.oid), string_agg(format('%I', r.rolname), ', ' ORDER BY r.oid)
      INTO STRICT expected, audience FROM unnest(expected) id LEFT JOIN pg_roles r ON r.oid = id;
    IF audience IS NULL OR array_position(expected, NULL::oid) IS NOT NULL THEN
      RAISE EXCEPTION 'WP18 revision role disappeared';
    END IF;
    -- ALTER POLICY upgrades the lock to ACCESS EXCLUSIVE. A repeat provision needs no DDL.
    IF previous_roles IS DISTINCT FROM expected THEN
      FOREACH policy_name IN ARRAY ARRAY['wp18_revision_read','wp18_revision_approve'] LOOP
        EXECUTE format('ALTER POLICY %I ON public.membership_prior_paid_list_revisions TO %s',
          policy_name, audience);
      END LOOP;
    END IF;
    IF (SELECT count(*) FROM pg_policy p WHERE p.polrelid = revisions
      AND p.polname IN ('wp18_revision_read','wp18_revision_approve')
      AND ARRAY(SELECT id FROM unnest(p.polroles) id ORDER BY id) = expected) <> 2 THEN
      RAISE EXCEPTION 'WP18 revision audience readback failed';
    END IF;
  END;
$step$;
  seed text;
  update_roles text;
BEGIN
  PERFORM pg_catalog.set_config('search_path', 'pg_catalog, pg_temp', true);
  EXECUTE 'DO ' || quote_literal('BEGIN ' || acquire || ' END;');
  SELECT * INTO STRICT predecessor FROM pg_proc
    WHERE oid = 'public.interdomestik_apply_runtime_grants(name)'::regprocedure;
  IF predecessor.proowner <> current_user::regrole OR predecessor.prokind <> 'f' OR predecessor.prosecdef
    OR predecessor.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, pg_temp']
    OR EXISTS (SELECT FROM aclexplode(coalesce(predecessor.proacl, acldefault('f', predecessor.proowner))) a
      WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE')
    OR EXISTS (SELECT FROM pg_roles r
      WHERE (r.rolname IN ('anon','authenticated','service_role')
        OR r.rolname::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
        AND has_function_privilege(r.oid, predecessor.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION 'Existing runtime provisioner posture rejected';
  END IF;
  definition := pg_get_functiondef(predecessor.oid);
  body := predecessor.prosrc;
  IF md5(definition) <> 'cfe0bdd896a06db078f256977b4f13a2' THEN
    RAISE EXCEPTION 'Office runtime provisioner preimage rejected';
  END IF;
  FOREACH anchor IN ARRAY ARRAY['DECLARE', entry_anchor, validation_end, exit_anchor] LOOP
    IF length(body) - length(replace(body, anchor, '')) <> length(anchor) THEN
      RAISE EXCEPTION 'Office runtime provisioner anchor missing or ambiguous';
    END IF;
  END LOOP;
  -- Reuse exactly 0121's declarations and checks through the role settings check.
  validator := replace(split_part(body, validation_end, 1), 'DECLARE',
    'DECLARE target name := wp18_candidate.rolname;') || ' END;';
  reconcile := replace(reconcile, '/*validate*/', validator);
  seed := replace(replace(replace(reconcile, '/*members*/', initial_members),
    '/*invalid audience*/', 'previous_roles <> ARRAY[0::oid]'), '/*invalid member*/', 'RAISE;');
  update_roles := replace(replace(replace(replace(reconcile, '/*members*/', carried_members),
    '/*target*/', ', target_role.oid'), '/*invalid audience*/',
    'NOT (current_user::regrole::oid = ANY(previous_roles)) OR 0::oid = ANY(previous_roles)'),
    '/*invalid member*/', 'CONTINUE;');
  body := replace(body, 'DECLARE', 'DECLARE wp18_timeout text := current_setting(''lock_timeout'');');
  body := replace(body, entry_anchor, acquire || entry_anchor);
  body := replace(body, exit_anchor, exit_anchor || update_roles ||
    '  PERFORM set_config(''lock_timeout'', wp18_timeout, true);');
  EXECUTE replace(definition, predecessor.prosrc, body);
  SELECT * INTO STRICT successor FROM pg_proc
    WHERE oid = 'public.interdomestik_apply_runtime_grants(name)'::regprocedure;
  IF ROW(successor.oid, successor.proowner, successor.proacl, successor.prosecdef, successor.proconfig)
    IS DISTINCT FROM ROW(predecessor.oid, predecessor.proowner, predecessor.proacl,
      predecessor.prosecdef, predecessor.proconfig) OR successor.prosrc IS DISTINCT FROM body THEN
    RAISE EXCEPTION 'Runtime provisioner posture changed';
  END IF;
  EXECUTE 'DO ' || quote_literal(seed);
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'interdomestik_runtime_rls') THEN
    PERFORM public.interdomestik_apply_runtime_grants('interdomestik_runtime_rls');
  END IF;
  PERFORM set_config('lock_timeout', saved_timeout, true);
  PERFORM set_config('search_path', saved_path, true);
END;
$office_runtime$;
--> statement-breakpoint
DO $roles$
DECLARE role_name name;
BEGIN
  FOREACH role_name IN ARRAY ARRAY[
    'interdomestik_office_billing_owner', 'interdomestik_office_call', 'interdomestik_office_scope_issuer'
  ]::name[] LOOP
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOINHERIT NOBYPASSRLS', role_name);
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = role_name AND
      (rolcanlogin OR rolinherit OR rolbypassrls OR rolsuper OR rolcreaterole
       OR rolcreatedb OR rolreplication))
      OR EXISTS (SELECT FROM pg_auth_members WHERE member = role_name::regrole)
    THEN
      RAISE EXCEPTION 'Office capability role posture rejected';
    END IF;
  END LOOP;
END;
$roles$;
--> statement-breakpoint
-- Private office relations: FORCE RLS, no PUBLIC, provider or runtime privilege.
DO $protected$
DECLARE relation_name name;
DECLARE granted_role name;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY[
    'office_identity_approvals', 'office_operator_role_versions', 'office_registration_receipts',
    'office_registration_scopes', 'office_registrations'
  ]::name[] LOOP
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', relation_name);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', relation_name);
    FOR granted_role IN
      SELECT DISTINCT r.rolname FROM pg_class c
      CROSS JOIN LATERAL aclexplode(c.relacl) a JOIN pg_roles r ON r.oid = a.grantee
      WHERE c.oid = format('public.%I', relation_name)::regclass AND a.grantee <> c.relowner
    LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', relation_name, granted_role);
    END LOOP;
  END LOOP;
END;
$protected$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO interdomestik_office_billing_owner, interdomestik_office_call,
  interdomestik_office_scope_issuer;
GRANT USAGE, CREATE ON SCHEMA public TO interdomestik_office_billing_owner;

-- Office relations. The migration principal remains the table owner.
GRANT SELECT ON public.office_identity_approvals TO interdomestik_office_billing_owner;
GRANT SELECT, INSERT, UPDATE (version, grantor_id, changed_at, staff_provenance, staff_grantor_id)
  ON public.office_operator_role_versions TO interdomestik_office_billing_owner;
GRANT SELECT, INSERT ON public.office_registration_receipts TO interdomestik_office_billing_owner;
GRANT SELECT, INSERT, UPDATE (revoked_at) ON public.office_registration_scopes TO interdomestik_office_billing_owner;
GRANT SELECT, INSERT, UPDATE (state, revision, list_id, row_id, member_name, member_email,
  proof_reviewed_by, proof_reviewed_at, proof_evidence_ref, proof_paid_through, member_user_id,
  period_id, suspension_reason, updated_at) ON public.office_registrations TO interdomestik_office_billing_owner;

-- Existing relations, column-scoped. Lock-only UPDATE grants are paired with WITH CHECK (false).
GRANT SELECT (tenant_id, branch_id, legacy_role_writers_closed) ON public.pilot_role_binding
  TO interdomestik_office_billing_owner;
GRANT SELECT (id, is_active), UPDATE (is_active) ON public.tenants TO interdomestik_office_billing_owner;
-- Lock-only UPDATE: approve-and-fulfill takes K1's branch and entity share locks itself, before it
-- reads live authority and the decision clock (round-2 blocker 3).
GRANT SELECT (tenant_id, id, is_active), UPDATE (is_active) ON public.branches, public.legal_entities
  TO interdomestik_office_billing_owner;
GRANT SELECT (id, tenant_id, role, branch_id, tenant_classification_pending), UPDATE ("updatedAt")
  ON public."user" TO interdomestik_office_billing_owner;
GRANT SELECT (id, "userId", "expiresAt"), UPDATE ("expiresAt") ON public."session"
  TO interdomestik_office_billing_owner;
GRANT INSERT (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id, metadata)
  ON public.audit_log TO interdomestik_office_billing_owner;
GRANT SELECT (id, tenant_id, legal_entity_id, staff_user_id, capacity, source_key, sponsor_id,
  approved_by, revoked_at, valid_from, valid_until),
  INSERT (id, tenant_id, legal_entity_id, staff_user_id, capacity, source_key, approved_by,
    evidence_ref, valid_from, valid_until),
  UPDATE (revoked_at, revoked_by) ON public.membership_import_assignments TO interdomestik_office_billing_owner;
GRANT SELECT (id, tenant_id, legal_entity_id, origin, source_key, sponsor_id, contract_year_id,
  digest, row_count, submitted_by, verified_by, verified_at, decision, decided_digest),
  INSERT (id, tenant_id, legal_entity_id, origin, source_key, upload_key, upload_position,
    upload_anchor_position, upload_list_count, upload_fingerprint, template_version,
    canonicalization_version, digest, row_count, submitted_by, submitted_at, verified_by, verified_at),
  UPDATE (decision, decided_by, decided_at, decided_digest)
  ON public.membership_import_lists TO interdomestik_office_billing_owner;
GRANT SELECT (id, tenant_id, legal_entity_id, list_id, origin, source_row, email_alias_key,
  member_user_id, member_verified_at, evidence_class, evidence_ref, source_paid_through,
  fulfillment_state, period_origin_ref, identity_released_at),
  INSERT (id, tenant_id, legal_entity_id, list_id, origin, source_row, review_facts, email_alias_key,
    evidence_class, evidence_ref, source_paid_through),
  UPDATE (fulfillment_state, period_origin_ref, identity_released_at)
  ON public.membership_import_rows TO interdomestik_office_billing_owner;
GRANT SELECT, INSERT ON public.membership_prior_paid_list_revisions TO interdomestik_office_billing_owner;
GRANT SELECT, INSERT (id, tenant_id, member_user_id, starts_on, ends_before)
  ON public.membership_periods TO interdomestik_office_billing_owner;
GRANT INSERT (user_id) ON public.member_sign_in_fences TO interdomestik_office_billing_owner;
GRANT INSERT (id, roster_id, approval_ref, tenant_id, branch_id, user_id, decision_digest)
  ON public.pilot_role_roster_approvals TO interdomestik_office_billing_owner;
-- Fable r2 N2: K1 reads the reserved source key to refuse the office source on the roster path.
GRANT SELECT (source_key) ON public.membership_import_lists TO interdomestik_k1_role_owner;
--> statement-breakpoint
-- Every routine here names pg_temp last: unnamed, the caller's temporary types would come before
-- the built-in ones.
CREATE FUNCTION public.office_journal_list_is_office(p_tenant text, p_entity text, p_list text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on
AS $$
  SELECT EXISTS (SELECT FROM public.membership_import_lists l
    WHERE (l.tenant_id, l.legal_entity_id, l.id) = (p_tenant, p_entity, p_list)
      AND l.source_key LIKE 'office:%')
$$;
--> statement-breakpoint
CREATE POLICY office_identity_release_insert ON public.office_identity_approvals FOR INSERT
  TO CURRENT_USER WITH CHECK (true);
CREATE POLICY office_identity_release_read ON public.office_identity_approvals FOR SELECT
  TO CURRENT_USER USING (true);
CREATE POLICY office_identity_owner_read ON public.office_identity_approvals FOR SELECT
  TO interdomestik_office_billing_owner USING (true);
CREATE POLICY office_role_versions_read ON public.office_operator_role_versions FOR SELECT
  TO interdomestik_office_billing_owner USING (true);
-- A row is either the owner's explicit baseline (version 0, no grantor) or a captured K1
-- mutation (version >= 1 with its grantor). Nothing else creates provenance.
CREATE POLICY office_role_versions_baseline ON public.office_operator_role_versions FOR INSERT
  TO interdomestik_office_billing_owner
  WITH CHECK ((version = 0 AND grantor_id IS NULL AND staff_provenance = 'owner_baseline')
    OR (version >= 1 AND grantor_id IS NOT NULL));
CREATE POLICY office_role_versions_capture ON public.office_operator_role_versions FOR UPDATE
  TO interdomestik_office_billing_owner USING (true) WITH CHECK (true);
CREATE POLICY office_receipts_read ON public.office_registration_receipts FOR SELECT
  TO interdomestik_office_billing_owner USING (true);
CREATE POLICY office_receipts_append ON public.office_registration_receipts FOR INSERT
  TO interdomestik_office_billing_owner WITH CHECK (true);
CREATE POLICY office_scopes_read ON public.office_registration_scopes FOR SELECT
  TO interdomestik_office_billing_owner USING (true);
CREATE POLICY office_scopes_issue ON public.office_registration_scopes FOR INSERT
  TO interdomestik_office_billing_owner WITH CHECK (revoked_at IS NULL);
CREATE POLICY office_scopes_lock_or_revoke ON public.office_registration_scopes FOR UPDATE
  TO interdomestik_office_billing_owner USING (revoked_at IS NULL) WITH CHECK (revoked_at IS NOT NULL);
CREATE POLICY office_registrations_read ON public.office_registrations FOR SELECT
  TO interdomestik_office_billing_owner USING (true);
CREATE POLICY office_registrations_open ON public.office_registrations FOR INSERT
  TO interdomestik_office_billing_owner WITH CHECK (state = 'authorized' AND revision = 0);
-- PR 3 has no transition out of suspended; the command refuses it after the receipt check, so a
-- replayed suspension still returns its receipt.
CREATE POLICY office_registrations_advance ON public.office_registrations FOR UPDATE
  TO interdomestik_office_billing_owner USING (true) WITH CHECK (state <> 'authorized');

CREATE POLICY office_binding_read ON public.pilot_role_binding FOR SELECT
  TO interdomestik_office_billing_owner USING (true);
CREATE POLICY office_tenant_read ON public.tenants FOR SELECT
  TO interdomestik_office_billing_owner USING (true);
CREATE POLICY office_tenant_lock ON public.tenants FOR UPDATE
  TO interdomestik_office_billing_owner USING (true) WITH CHECK (false);
CREATE POLICY office_branch_read ON public.branches FOR SELECT TO interdomestik_office_billing_owner
  USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding));
CREATE POLICY office_entity_read ON public.legal_entities FOR SELECT TO interdomestik_office_billing_owner
  USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding));
CREATE POLICY office_branch_lock ON public.branches FOR UPDATE TO interdomestik_office_billing_owner
  USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding)) WITH CHECK (false);
CREATE POLICY office_entity_lock ON public.legal_entities FOR UPDATE TO interdomestik_office_billing_owner
  USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding)) WITH CHECK (false);
CREATE POLICY office_user_read ON public."user" FOR SELECT TO interdomestik_office_billing_owner
  USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding));
CREATE POLICY office_user_lock ON public."user" FOR UPDATE TO interdomestik_office_billing_owner
  USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding)) WITH CHECK (false);
CREATE POLICY office_session_read ON public."session" FOR SELECT
  TO interdomestik_office_billing_owner USING (true);
CREATE POLICY office_session_lock ON public."session" FOR UPDATE
  TO interdomestik_office_billing_owner USING (true) WITH CHECK (false);
-- FOR SHARE uses the pilot filter. A delegated PUBLIC policy must never allow an actual UPDATE.
CREATE POLICY office_branch_only ON public.branches AS RESTRICTIVE FOR ALL TO interdomestik_office_billing_owner
  USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding)) WITH CHECK (false);
CREATE POLICY office_entity_only ON public.legal_entities AS RESTRICTIVE FOR ALL TO interdomestik_office_billing_owner
  USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding)) WITH CHECK (false);
CREATE POLICY office_user_only ON public."user" AS RESTRICTIVE FOR ALL TO interdomestik_office_billing_owner
  USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding)) WITH CHECK (false);
-- Delegated tenant settings can also satisfy the PUBLIC policies from 0083 and 0118.
-- Bound every permissive path for this command owner, including future grants of access by policy.
CREATE POLICY office_list_only ON public.membership_import_lists AS RESTRICTIVE FOR ALL
  TO interdomestik_office_billing_owner USING (source_key LIKE 'office:%')
  WITH CHECK (source_key LIKE 'office:%');
CREATE POLICY office_row_only ON public.membership_import_rows AS RESTRICTIVE FOR ALL
  TO interdomestik_office_billing_owner USING (origin = 'prior_paid_individual' AND EXISTS (
    SELECT FROM public.membership_import_lists l WHERE (l.tenant_id, l.legal_entity_id, l.id)
      = (membership_import_rows.tenant_id, membership_import_rows.legal_entity_id, membership_import_rows.list_id)
      AND l.source_key LIKE 'office:%'))
  WITH CHECK (origin = 'prior_paid_individual' AND EXISTS (
    SELECT FROM public.membership_import_lists l WHERE (l.tenant_id, l.legal_entity_id, l.id)
      = (membership_import_rows.tenant_id, membership_import_rows.legal_entity_id, membership_import_rows.list_id)
      AND l.source_key LIKE 'office:%'));
CREATE POLICY office_assignment_only ON public.membership_import_assignments AS RESTRICTIVE FOR ALL
  TO interdomestik_office_billing_owner USING (source_key LIKE 'office:%')
  WITH CHECK (source_key LIKE 'office:%');
CREATE POLICY office_audit_only ON public.audit_log AS RESTRICTIVE FOR INSERT
  TO interdomestik_office_billing_owner WITH CHECK (entity_type = 'office_registration' AND action IN (
    'office_registration.submit', 'office_registration.verify_proof', 'office_registration.reject',
    'office_registration.approve_and_fulfill', 'office_registration.suspend',
    'office_registration.scope_issued', 'office_registration.scope_revoked', 'office_registration.operator_baseline'
  ));
CREATE POLICY office_audit_append ON public.audit_log FOR INSERT TO interdomestik_office_billing_owner
  WITH CHECK (entity_type = 'office_registration' AND action ~ '^office_registration[.][a-z_]+$');
CREATE POLICY office_assignment_read ON public.membership_import_assignments FOR SELECT
  TO interdomestik_office_billing_owner USING (source_key LIKE 'office:%');
CREATE POLICY office_assignment_issue ON public.membership_import_assignments FOR INSERT
  TO interdomestik_office_billing_owner WITH CHECK (source_key LIKE 'office:%' AND revoked_at IS NULL);
CREATE POLICY office_assignment_revoke ON public.membership_import_assignments FOR UPDATE
  TO interdomestik_office_billing_owner USING (source_key LIKE 'office:%' AND revoked_at IS NULL)
  WITH CHECK (source_key LIKE 'office:%' AND revoked_at IS NOT NULL);
CREATE POLICY office_list_read ON public.membership_import_lists FOR SELECT
  TO interdomestik_office_billing_owner USING (source_key LIKE 'office:%');
CREATE POLICY office_list_submit ON public.membership_import_lists FOR INSERT
  TO interdomestik_office_billing_owner WITH CHECK (source_key LIKE 'office:%'
    AND origin = 'prior_paid_individual' AND decision IS NULL AND row_count = 1);
CREATE POLICY office_list_decide ON public.membership_import_lists FOR UPDATE
  TO interdomestik_office_billing_owner USING (source_key LIKE 'office:%')
  WITH CHECK (source_key LIKE 'office:%');
CREATE POLICY office_row_read ON public.membership_import_rows FOR SELECT
  TO interdomestik_office_billing_owner USING (origin = 'prior_paid_individual' AND EXISTS (
    SELECT FROM public.membership_import_lists l WHERE (l.tenant_id, l.legal_entity_id, l.id)
      = (membership_import_rows.tenant_id, membership_import_rows.legal_entity_id, membership_import_rows.list_id)
      AND l.source_key LIKE 'office:%'));
CREATE POLICY office_row_submit ON public.membership_import_rows FOR INSERT
  TO interdomestik_office_billing_owner WITH CHECK (origin = 'prior_paid_individual'
    AND fulfillment_state = 'pending' AND member_user_id IS NULL AND stable_identity_key IS NULL
    AND EXISTS (SELECT FROM public.membership_import_lists l WHERE (l.tenant_id, l.legal_entity_id, l.id)
      = (membership_import_rows.tenant_id, membership_import_rows.legal_entity_id, membership_import_rows.list_id)
      AND l.source_key LIKE 'office:%' AND l.decision IS NULL));
CREATE POLICY office_row_settle ON public.membership_import_rows FOR UPDATE
  TO interdomestik_office_billing_owner USING (origin = 'prior_paid_individual' AND EXISTS (
    SELECT FROM public.membership_import_lists l WHERE (l.tenant_id, l.legal_entity_id, l.id)
      = (membership_import_rows.tenant_id, membership_import_rows.legal_entity_id, membership_import_rows.list_id)
      AND l.source_key LIKE 'office:%'))
  WITH CHECK (stable_identity_key IS NULL AND stable_identity_namespace IS NULL);
CREATE POLICY office_journal_read ON public.membership_prior_paid_list_revisions FOR SELECT
  TO interdomestik_office_billing_owner USING (origin = 'prior_paid_individual'
    AND public.office_journal_list_is_office(tenant_id, legal_entity_id, list_id));
CREATE POLICY office_journal_append ON public.membership_prior_paid_list_revisions FOR INSERT
  TO interdomestik_office_billing_owner WITH CHECK (origin = 'prior_paid_individual' AND EXISTS (
    SELECT FROM public.membership_import_lists l WHERE (l.tenant_id, l.legal_entity_id, l.id)
      = (membership_prior_paid_list_revisions.tenant_id, membership_prior_paid_list_revisions.legal_entity_id,
         membership_prior_paid_list_revisions.list_id) AND l.source_key LIKE 'office:%'));
-- Design §1: the exact Boolean journal reader K1 runs under the enrolled release principal sees
-- office lists only. Ordinary approved prior-paid lists keep their 0126 visibility.
CREATE POLICY office_journal_k1_reader ON public.membership_prior_paid_list_revisions FOR SELECT
  TO CURRENT_USER USING (origin = 'prior_paid_individual'
    AND public.office_journal_list_is_office(tenant_id, legal_entity_id, list_id));
CREATE POLICY office_period_read ON public.membership_periods FOR SELECT
  TO interdomestik_office_billing_owner USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding));
CREATE POLICY office_period_open ON public.membership_periods FOR INSERT
  TO interdomestik_office_billing_owner WITH CHECK (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding));
CREATE POLICY office_fence_reserve ON public.member_sign_in_fences FOR INSERT
  TO interdomestik_office_billing_owner WITH CHECK (true);
CREATE POLICY office_roster_issue ON public.pilot_role_roster_approvals FOR INSERT
  TO interdomestik_office_billing_owner WITH CHECK (consumed_at IS NULL AND approval_ref LIKE 'office_scope:%');
--> statement-breakpoint
CREATE TRIGGER office_registration_scopes_update_scope
  BEFORE UPDATE ON public.office_registration_scopes
  FOR EACH ROW EXECUTE FUNCTION public.wp09_update_scope_guard('revoked_at');
--> statement-breakpoint
CREATE FUNCTION public.office_mailbox_commitment(p_tenant text, p_email text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog, pg_temp
AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array('office-mailbox-v1', p_tenant, p_email)::text, 'UTF8')), 'hex')
$$;
--> statement-breakpoint
-- K1 role mutations always write their audit row in the same transaction. Capture the grantor
-- and advance the pinned version of a named office operator (design §2 role provenance). WHEN is
-- evaluated in the inserting context, before this definer: ordinary runtime can insert a same-tenant
-- role-shaped audit row, so only a row the K1 command owner writes counts as a role mutation.
CREATE FUNCTION public.office_role_version_capture() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on
AS $$
BEGIN
  -- Every K1 role mutation is captured, including for a user not yet named in any scope, so a
  -- later scope cannot treat a grant from its own reviewer or decider as unknown provenance.
  -- The version (any role) invalidates a pinned scope. Staff provenance changes only when the staff
  -- assignment itself is granted or revoked (round-2 blocker 4): revoking a secondary assignment
  -- keeps the grantor of the primary staff grant.
  INSERT INTO public.office_operator_role_versions AS v
    (tenant_id, user_id, version, grantor_id, changed_at, staff_provenance, staff_grantor_id)
    VALUES (NEW.tenant_id, NEW.entity_id, 1, NEW.actor_id, clock_timestamp(),
      CASE WHEN NEW.action = 'user.role_granted' AND NEW.metadata->>'role' = 'staff' THEN 'k1_grant' END,
      CASE WHEN NEW.action = 'user.role_granted' AND NEW.metadata->>'role' = 'staff' THEN NEW.actor_id END)
    ON CONFLICT (tenant_id, user_id) DO UPDATE
      SET version = v.version + 1, grantor_id = EXCLUDED.grantor_id, changed_at = EXCLUDED.changed_at,
        staff_provenance = CASE WHEN NEW.metadata->>'role' IS DISTINCT FROM 'staff' THEN v.staff_provenance
          ELSE EXCLUDED.staff_provenance END,
        staff_grantor_id = CASE WHEN NEW.metadata->>'role' IS DISTINCT FROM 'staff' THEN v.staff_grantor_id
          ELSE EXCLUDED.staff_grantor_id END;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER office_role_version_capture AFTER INSERT ON public.audit_log
  FOR EACH ROW WHEN (
    CURRENT_USER = 'interdomestik_k1_role_owner'
    AND NEW.entity_type = 'user'
    AND NEW.action IN ('user.role_granted', 'user.role_revoked')
  )
  EXECUTE FUNCTION public.office_role_version_capture();
ALTER TABLE public.audit_log ENABLE ALWAYS TRIGGER office_role_version_capture;
--> statement-breakpoint
-- K1 (design §1 "smallest K1 change", Fable r2 N2). The roster body moves into an owner-only core.
-- The new_sales gate now follows the locked approved-list lookup. The standalone roster entry refuses
-- the reserved office source even when sales are open; only the office entry, executable solely by the
-- Billing command owner, skips the gate, and only for a prior_paid_individual list with that source.
DO $k1_office$
DECLARE
  owner_role constant regrole := 'interdomestik_k1_role_owner'::regrole;
  migrator constant name := CURRENT_USER;
  temporary_set boolean := NOT pg_has_role(CURRENT_USER, 'interdomestik_k1_role_owner'::regrole, 'SET');
BEGIN
  IF EXISTS (SELECT FROM pg_auth_members m WHERE m.roleid = owner_role
    AND (m.set_option OR m.inherit_option) AND m.member <> CURRENT_USER::regrole) THEN
    RAISE EXCEPTION 'K1 command owner has a privileged member';
  END IF;
  IF temporary_set THEN GRANT interdomestik_k1_role_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE; END IF;
  GRANT CREATE ON SCHEMA public TO interdomestik_k1_role_owner;
  SET LOCAL ROLE interdomestik_k1_role_owner;

  EXECUTE $def$
CREATE FUNCTION public.k1_provision_member_core(
  pilot_tenant text, roster_id text, approval_id uuid, target_id text, member_name text,
  member_email text, office_source boolean
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on SET lock_timeout = '2s'
AS $body$
DECLARE pilot_branch text;
DECLARE approved_list record;
DECLARE decision_hash text;
BEGIN
  SELECT b.branch_id INTO pilot_branch FROM public.pilot_role_binding b
    WHERE b.tenant_id = pilot_tenant AND b.legacy_role_writers_closed FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'K1 pilot writer is closed' USING ERRCODE = 'PK104'; END IF;
  PERFORM FROM public.tenants WHERE id = pilot_tenant AND is_active FOR SHARE;
  IF NOT FOUND OR target_id IS NULL OR btrim(target_id) = '' OR member_name IS NULL OR btrim(member_name) = ''
    OR member_email IS NULL OR member_email <> lower(btrim(member_email)) OR position('@' in member_email) < 2 THEN
    RAISE EXCEPTION 'K1 roster identity refused' USING ERRCODE = 'PK103';
  END IF;
  PERFORM FROM public.branches WHERE (tenant_id, id) = (pilot_tenant, pilot_branch) AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'K1 branch inactive' USING ERRCODE = 'PK103'; END IF;

  -- The revision foreign key takes a key-share lock on the list. Lock the list first,
  -- then read the journal with a fresh Read Committed snapshot after any wait.
  SELECT l.id, l.legal_entity_id, l.origin, l.contract_year_id, l.decided_digest, l.row_count, l.source_key
    INTO approved_list FROM public.membership_import_lists l
    WHERE l.tenant_id = pilot_tenant AND l.decision = 'approved' AND l.decided_digest = l.digest
      AND l.id = (SELECT r.list_id FROM public.membership_import_rows r
                  WHERE (r.tenant_id, r.id) = (pilot_tenant, roster_id))
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'K1 approved roster list required' USING ERRCODE = 'PK103'; END IF;
  IF office_source IS TRUE THEN
    IF approved_list.origin <> 'prior_paid_individual' OR approved_list.source_key IS NULL
      OR approved_list.source_key NOT LIKE 'office:%' THEN
      RAISE EXCEPTION 'K1 office source refused' USING ERRCODE = 'PK103';
    END IF;
  ELSE
    IF approved_list.source_key LIKE 'office:%' THEN
      RAISE EXCEPTION 'K1 office source requires the office command' USING ERRCODE = 'PK103';
    END IF;
    PERFORM FROM public.tenant_settings gate
      WHERE gate.tenant_id = pilot_tenant AND gate.category = 'pilot' AND gate.key = 'new_sales'
        AND CASE WHEN jsonb_typeof(gate.value) = 'object'
          AND jsonb_typeof(gate.value->'revision') = 'number'
          AND (gate.value->>'revision') ~ '^[1-9][0-9]{0,15}$'
          THEN gate.value->'enabled' = 'true'::jsonb
            AND gate.value - 'enabled' - 'revision' = '{}'::jsonb
            AND (gate.value->>'revision')::numeric <= 9007199254740991 ELSE false END
      FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'K1 new sales closed' USING ERRCODE = 'PK103'; END IF;
  END IF;
  IF approved_list.origin IN ('prior_paid_individual', 'prior_paid_company') THEN
    IF current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION 'K1 prior-paid roster requires read committed' USING ERRCODE = 'PK103';
    END IF;
    IF NOT public.k1_prior_paid_roster_approved(pilot_tenant, approved_list.legal_entity_id,
      approved_list.id, approved_list.origin, approved_list.decided_digest) THEN
      RAISE EXCEPTION 'K1 latest roster revision is not approved' USING ERRCODE = 'PK103';
    END IF;
  END IF;
  PERFORM FROM public.legal_entities e WHERE (e.tenant_id, e.id) = (pilot_tenant, approved_list.legal_entity_id)
    AND e.is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'K1 roster entity refused' USING ERRCODE = 'PK103'; END IF;
  PERFORM FROM public.membership_import_rows r
    WHERE (r.tenant_id, r.legal_entity_id, r.list_id, r.id, r.origin) =
      (pilot_tenant, approved_list.legal_entity_id, approved_list.id, roster_id, approved_list.origin)
      AND r.contract_year_id IS NOT DISTINCT FROM approved_list.contract_year_id
      AND r.source_row <= approved_list.row_count AND r.fulfillment_state = 'pending'
      AND r.member_user_id IS NULL AND r.identity_released_at IS NULL
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'K1 roster row refused' USING ERRCODE = 'PK103'; END IF;
  decision_hash := encode(sha256(convert_to(
    jsonb_build_array(pilot_tenant, pilot_branch, approved_list.legal_entity_id, approved_list.id,
      approved_list.decided_digest, roster_id, target_id, member_name, member_email)::text, 'UTF8'
  )), 'hex');
  UPDATE public.pilot_role_roster_approvals r SET consumed_at = clock_timestamp()
    WHERE (r.id, r.tenant_id, r.branch_id, r.roster_id, r.user_id, r.decision_digest) =
      (approval_id, pilot_tenant, pilot_branch, k1_provision_member_core.roster_id, target_id, decision_hash)
      AND consumed_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'K1 roster approval absent, mismatched or consumed' USING ERRCODE = 'PK103'; END IF;
  INSERT INTO public."user" (id, tenant_id, branch_id, name, email, "emailVerified", role, "createdAt", "updatedAt")
    VALUES (target_id, pilot_tenant, pilot_branch, member_name, member_email, false, 'member',
      clock_timestamp() AT TIME ZONE 'UTC', clock_timestamp() AT TIME ZONE 'UTC');
  UPDATE public.membership_import_rows r SET member_user_id = target_id, member_verified_at = clock_timestamp()
    WHERE (r.tenant_id, r.id) = (pilot_tenant, k1_provision_member_core.roster_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'K1 roster row refused' USING ERRCODE = 'PK103'; END IF;
  RETURN target_id;
END;
$body$
$def$;

  EXECUTE $def$
CREATE OR REPLACE FUNCTION public.k1_provision_roster_member(
  pilot_tenant text, roster_id text, approval_id uuid, target_id text, member_name text, member_email text
) RETURNS text LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on SET lock_timeout = '2s'
AS $body$
  SELECT public.k1_provision_member_core($1, $2, $3, $4, $5, $6, false)
$body$
$def$;

  EXECUTE $def$
CREATE FUNCTION public.k1_provision_office_member(
  pilot_tenant text, roster_id text, approval_id uuid, target_id text, member_name text, member_email text
) RETURNS text LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on SET lock_timeout = '2s'
AS $body$
  SELECT public.k1_provision_member_core($1, $2, $3, $4, $5, $6, true)
$body$
$def$;

  REVOKE ALL ON FUNCTION public.k1_provision_member_core(text, text, uuid, text, text, text, boolean),
    public.k1_provision_office_member(text, text, uuid, text, text, text) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION public.k1_provision_office_member(text, text, uuid, text, text, text)
    TO interdomestik_office_billing_owner;
  -- 0126 left pg_temp unnamed, so a caller's temporary type could run as this owner. Only the search
  -- path changes here: first the owner's three remaining routines, then the migration principal's seven.
  ALTER FUNCTION public.k1_role_store_guard() SET search_path = pg_catalog, pg_temp;
  ALTER FUNCTION public.k1_pilot_role_receipt(text, text, text, uuid, text, text, text, text, uuid)
    SET search_path = pg_catalog, pg_temp;
  ALTER FUNCTION public.k1_pilot_role_mutation(text, text, text, uuid, text, text, text, text, uuid)
    SET search_path = pg_catalog, pg_temp;
  EXECUTE format('SET LOCAL ROLE %I', migrator);
  ALTER FUNCTION public.k1_role_needs_branch(text) SET search_path = pg_catalog, pg_temp;
  ALTER FUNCTION public.k1_role_allowed(text) SET search_path = pg_catalog, pg_temp;
  ALTER FUNCTION public.k1_activate_role_binding() SET search_path = pg_catalog, pg_temp;
  ALTER FUNCTION public.k1_delegation_times() SET search_path = pg_catalog, pg_temp;
  ALTER FUNCTION public.k1_live_role_actor(text, text, text) SET search_path = pg_catalog, pg_temp;
  ALTER FUNCTION public.k1_role_request_digest(text, text, text, text, uuid)
    SET search_path = pg_catalog, pg_temp;
  ALTER FUNCTION public.k1_prior_paid_roster_approved(text, text, text, text, text)
    SET search_path = pg_catalog, pg_temp;
  REVOKE CREATE ON SCHEMA public FROM interdomestik_k1_role_owner;
  IF temporary_set THEN REVOKE interdomestik_k1_role_owner FROM CURRENT_USER GRANTED BY CURRENT_USER; END IF;
  IF has_function_privilege('interdomestik_k1_roster_call',
      'public.k1_provision_office_member(text, text, uuid, text, text, text)', 'EXECUTE')
    OR has_function_privilege('interdomestik_k1_roster_call',
      'public.k1_provision_member_core(text, text, uuid, text, text, text, boolean)', 'EXECUTE')
    OR NOT has_function_privilege('interdomestik_k1_roster_call',
      'public.k1_provision_roster_member(text, text, uuid, text, text, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'K1 office provisioning ACL rejected';
  END IF;
END;
$k1_office$;
--> statement-breakpoint
-- Shared steps. Lock order (Read Committed): binding and tenant, scope, registration, list and row,
-- then live authority (user, role version, session) so a committed revocation wins after a wait.
CREATE FUNCTION public.office_lock_scope(p_registration uuid, p_tenant text)
RETURNS public.office_registration_scopes LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant text;
  v_branch text;
  v_scope public.office_registration_scopes;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Office command requires read committed' USING ERRCODE = 'PO101';
  END IF;
  SELECT r.tenant_id INTO v_tenant FROM public.office_registrations r WHERE r.id = p_registration;
  -- The requested authority tenant (the session's access tenant) must be the registration's.
  -- An unknown registration and another tenant's get one answer: a caller learns of neither.
  IF NOT FOUND OR p_tenant IS NULL OR p_tenant <> v_tenant THEN
    RAISE EXCEPTION 'Office tenant refused' USING ERRCODE = 'PO103';
  END IF;
  SELECT b.branch_id INTO v_branch FROM public.pilot_role_binding b
    WHERE b.tenant_id = v_tenant AND b.legacy_role_writers_closed;
  IF NOT FOUND THEN RAISE EXCEPTION 'Office registration is closed' USING ERRCODE = 'PO101'; END IF;
  IF NOT EXISTS (SELECT FROM public.office_identity_approvals a WHERE a.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Office identity class not approved' USING ERRCODE = 'PO101';
  END IF;
  PERFORM FROM public.tenants WHERE id = v_tenant AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Office tenant inactive' USING ERRCODE = 'PO103'; END IF;
  -- The revoke policy hides a revoked scope from the lock; a revocation committed during the
  -- wait is therefore seen on the fresh row version.
  SELECT s.* INTO v_scope FROM public.office_registration_scopes s
    WHERE s.id = (SELECT r.scope_id FROM public.office_registrations r WHERE r.id = p_registration)
      AND (s.tenant_id, s.branch_id) = (v_tenant, v_branch)
    FOR SHARE;
  IF NOT FOUND OR v_scope.revoked_at IS NOT NULL OR clock_timestamp() < v_scope.valid_from
    OR clock_timestamp() >= v_scope.valid_until THEN
    RAISE EXCEPTION 'Office scope revoked or expired' USING ERRCODE = 'PO103';
  END IF;
  RETURN v_scope;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.office_lock_operator(
  p_scope public.office_registration_scopes, p_actor text, p_session text, p_capacity text
) RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user text;
  v_roles text[];
  v_pinned integer;
  v_role text;
  v_tenant text;
  v_branch text;
  v_pending boolean;
  v_version integer;
  v_expires timestamp;
BEGIN
  CASE p_capacity
    WHEN 'recorder' THEN
      v_user := p_scope.recorder_id; v_roles := ARRAY['staff']; v_pinned := p_scope.recorder_version;
    WHEN 'proof_reviewer' THEN
      v_user := p_scope.proof_reviewer_id; v_roles := ARRAY['staff', 'tenant_admin'];
      v_pinned := p_scope.proof_reviewer_version;
    WHEN 'decider' THEN
      v_user := p_scope.decider_id; v_roles := ARRAY['tenant_admin']; v_pinned := p_scope.decider_version;
    ELSE RAISE EXCEPTION 'Office capacity refused' USING ERRCODE = 'PO103';
  END CASE;
  IF p_actor IS NULL OR p_actor <> v_user OR p_session IS NULL THEN
    RAISE EXCEPTION 'Office actor is not the named operator' USING ERRCODE = 'PO103';
  END IF;
  SELECT u.role, u.tenant_id, u.branch_id, u.tenant_classification_pending
    INTO v_role, v_tenant, v_branch, v_pending FROM public."user" u WHERE u.id = v_user FOR SHARE;
  IF NOT FOUND OR v_tenant <> p_scope.tenant_id OR v_pending OR NOT (v_role = ANY (v_roles))
    OR (v_role = 'staff' AND v_branch IS DISTINCT FROM p_scope.branch_id) THEN
    RAISE EXCEPTION 'Office operator role refused' USING ERRCODE = 'PO103';
  END IF;
  SELECT v.version INTO v_version FROM public.office_operator_role_versions v
    WHERE (v.tenant_id, v.user_id) = (p_scope.tenant_id, v_user) FOR SHARE;
  IF NOT FOUND OR v_version <> v_pinned THEN
    RAISE EXCEPTION 'Office operator role changed since authorization' USING ERRCODE = 'PO103';
  END IF;
  SELECT s."expiresAt" INTO v_expires FROM public."session" s
    WHERE s.id = p_session AND s."userId" = v_user FOR SHARE;
  IF NOT FOUND OR v_expires <= clock_timestamp() AT TIME ZONE 'UTC' THEN
    RAISE EXCEPTION 'Office live session required' USING ERRCODE = 'PO103';
  END IF;
  RETURN v_role;
END;
$$;
--> statement-breakpoint
-- Lock-free authority for read-only receipt, preview and binding transactions.
CREATE FUNCTION public.office_operator_live(
  p_registration uuid, p_tenant text, p_actor text, p_session text, p_capacities text[]
) RETURNS public.office_registration_scopes LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_scope public.office_registration_scopes;
BEGIN
  -- An unknown registration, another tenant's and a caller the scope does not name, or one without
  -- an actor or session, get one answer.
  IF p_session IS NULL OR NOT EXISTS (
    SELECT FROM public.office_registrations r JOIN public.office_registration_scopes s
      ON (s.tenant_id, s.id) = (r.tenant_id, r.scope_id)
    WHERE (r.tenant_id, r.id) = (p_tenant, p_registration) AND (
      p_actor = s.recorder_id AND 'recorder' = ANY (p_capacities)
      OR p_actor = s.proof_reviewer_id AND 'proof_reviewer' = ANY (p_capacities)
      OR p_actor = s.decider_id AND 'decider' = ANY (p_capacities))) THEN
    RAISE EXCEPTION 'Office scope revoked or expired' USING ERRCODE = 'PO103';
  END IF;
  IF NOT EXISTS (SELECT FROM public.office_identity_approvals a WHERE a.tenant_id = p_tenant) THEN
    RAISE EXCEPTION 'Office identity class not approved' USING ERRCODE = 'PO101';
  END IF;
  SELECT s.* INTO v_scope FROM public.office_registration_scopes s
    JOIN public.office_registrations r ON (r.tenant_id, r.scope_id) = (s.tenant_id, s.id)
    JOIN public.pilot_role_binding b ON (b.tenant_id, b.branch_id) = (s.tenant_id, s.branch_id)
      AND b.legacy_role_writers_closed
    JOIN public.tenants t ON t.id = s.tenant_id AND t.is_active
    WHERE r.id = p_registration AND s.tenant_id = p_tenant AND s.revoked_at IS NULL
      AND clock_timestamp() >= s.valid_from AND clock_timestamp() < s.valid_until;
  IF NOT FOUND THEN RAISE EXCEPTION 'Office scope revoked or expired' USING ERRCODE = 'PO103'; END IF;
  IF NOT EXISTS (
    SELECT FROM (VALUES
      ('recorder', v_scope.recorder_id, ARRAY['staff'], v_scope.recorder_version),
      ('proof_reviewer', v_scope.proof_reviewer_id, ARRAY['staff', 'tenant_admin'], v_scope.proof_reviewer_version),
      ('decider', v_scope.decider_id, ARRAY['tenant_admin'], v_scope.decider_version)
    ) AS o(capacity, user_id, roles, pinned)
    JOIN public."user" u ON u.id = o.user_id AND u.tenant_id = v_scope.tenant_id
      AND NOT u.tenant_classification_pending AND u.role = ANY (o.roles)
      AND (u.role <> 'staff' OR u.branch_id = v_scope.branch_id)
    JOIN public.office_operator_role_versions v
      ON (v.tenant_id, v.user_id, v.version) = (v_scope.tenant_id, o.user_id, o.pinned)
    JOIN public."session" s ON s.id = p_session AND s."userId" = o.user_id
      AND s."expiresAt" > clock_timestamp() AT TIME ZONE 'UTC'
    WHERE o.capacity = ANY (p_capacities) AND o.user_id = p_actor
  ) THEN
    RAISE EXCEPTION 'Office actor is not a live named operator' USING ERRCODE = 'PO103';
  END IF;
  RETURN v_scope;
END;
$$;
--> statement-breakpoint
-- Design §2: the recorder's current grant may not come from the reviewer or decider, and a role
-- mutation of a named operator after authorization invalidates the pinned version.
CREATE FUNCTION public.office_check_provenance(
  p_scope public.office_registration_scopes, p_include_reviewer boolean
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_version integer;
  v_provenance text;
  v_grantor text;
BEGIN
  SELECT v.version, v.staff_provenance, v.staff_grantor_id INTO v_version, v_provenance, v_grantor
    FROM public.office_operator_role_versions v
    WHERE (v.tenant_id, v.user_id) = (p_scope.tenant_id, p_scope.recorder_id) FOR SHARE;
  IF NOT FOUND OR v_version <> p_scope.recorder_version OR v_provenance IS NULL
    OR v_grantor IN (p_scope.proof_reviewer_id, p_scope.decider_id) THEN
    RAISE EXCEPTION 'Office recorder provenance refused' USING ERRCODE = 'PO103';
  END IF;
  IF p_include_reviewer THEN
    SELECT v.version INTO v_version FROM public.office_operator_role_versions v
      WHERE (v.tenant_id, v.user_id) = (p_scope.tenant_id, p_scope.proof_reviewer_id) FOR SHARE;
    IF NOT FOUND OR v_version <> p_scope.proof_reviewer_version THEN
      RAISE EXCEPTION 'Office reviewer provenance refused' USING ERRCODE = 'PO103';
    END IF;
  END IF;
END;
$$;
--> statement-breakpoint
-- Structural validation only: no e-mail existence lookup (design §4 mailbox oracle). The typed
-- mailbox must match the owner's subject commitment, so a changed address is refused by scope.
CREATE FUNCTION public.office_normalized_submission(
  p_scope public.office_registration_scopes, p_request jsonb
) RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_name text := p_request->>'memberName';
  v_email text := p_request->>'memberEmail';
  v_class text := p_request->>'evidenceClass';
  v_ref text := p_request->>'evidenceRef';
  v_paid text := p_request->>'sourcePaidThrough';
BEGIN
  IF (p_request - ARRAY['registrationId', 'expectedRevision', 'memberName', 'memberEmail',
      'evidenceClass', 'evidenceRef', 'sourcePaidThrough']) <> '{}'::jsonb
    OR v_name IS NULL OR v_email IS NULL OR v_class IS NULL OR v_ref IS NULL OR v_paid IS NULL
    OR v_name <> btrim(v_name) OR v_name !~ '[^[:space:]]' OR length(v_name) > 200 OR v_name ~ '[[:cntrl:]]'
    OR v_email <> lower(btrim(v_email)) OR length(v_email) > 254
    OR v_email !~ '^[^@[:space:][:cntrl:]]+@[^@[:space:][:cntrl:]]+[.][^@[:space:][:cntrl:]]+$'
    OR v_class NOT IN ('invoice', 'receipt')
    OR v_ref !~ ('^' || v_class || ':([0-9a-f]{64}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$')
    OR v_paid !~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' THEN
    RAISE EXCEPTION 'Office submission invalid' USING ERRCODE = 'PO105';
  END IF;
  IF to_char(to_date(v_paid, 'YYYY-MM-DD'), 'YYYY-MM-DD') <> v_paid THEN
    RAISE EXCEPTION 'Office submission invalid' USING ERRCODE = 'PO105';
  END IF;
  IF public.office_mailbox_commitment(p_scope.tenant_id, v_email) <> p_scope.mailbox_commitment THEN
    RAISE EXCEPTION 'Office mailbox is outside the authorized subject' USING ERRCODE = 'PO103';
  END IF;
  RETURN jsonb_build_object('memberName', v_name, 'memberEmail', v_email, 'evidenceClass', v_class,
    'evidenceRef', v_ref, 'sourcePaidThrough', v_paid);
END;
$$;
--> statement-breakpoint
-- The Skopje civil day at the moment of reading (MODULE: Europe/Skopje calendar).
CREATE FUNCTION public.office_decision_day() RETURNS date
LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp
AS $$ SELECT (clock_timestamp() AT TIME ZONE 'Europe/Skopje')::date $$;
--> statement-breakpoint
-- One Billing transaction per command; no nested transaction, savepoint or EXCEPTION block.
CREATE FUNCTION public.office_registration_execute(
  p_tenant text, p_actor text, p_session text, p_op_key uuid, p_operation text, p_request jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on SET lock_timeout = '2s'
AS $$
DECLARE
  v_registration uuid;
  v_expected integer;
  v_capacity text;
  v_scope public.office_registration_scopes;
  v_reg public.office_registrations;
  v_role text;
  v_digest text;
  v_saved record;
  v_replay boolean;
  v_sub jsonb;
  v_now timestamptz;
  v_list record;
  v_row record;
  v_list_id text;
  v_row_id text;
  v_list_digest text;
  v_target text;
  v_approval uuid;
  v_period uuid;
  v_starts date;
  v_reason text;
  v_state text;
BEGIN
  IF p_op_key IS NULL OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
    OR p_operation IS NULL OR p_operation NOT IN ('submit', 'verify_proof', 'reject', 'approve_and_fulfill', 'suspend')
    OR coalesce(p_request->>'registrationId', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR jsonb_typeof(p_request->'expectedRevision') IS DISTINCT FROM 'number'
    OR (p_request->>'expectedRevision') !~ '^[0-9]{1,9}$' THEN
    RAISE EXCEPTION 'Office request invalid' USING ERRCODE = 'PO105';
  END IF;
  v_registration := (p_request->>'registrationId')::uuid;
  v_expected := (p_request->>'expectedRevision')::integer;
  v_capacity := CASE p_operation WHEN 'submit' THEN 'recorder'
    WHEN 'verify_proof' THEN 'proof_reviewer' ELSE 'decider' END;

  -- A caller the scope does not name, or one without an actor or session, gets the unknown
  -- registration's answer. These columns never change; office_lock_operator still decides, last,
  -- on live authority.
  IF p_session IS NULL OR NOT EXISTS (
    SELECT FROM public.office_registrations r JOIN public.office_registration_scopes s
      ON (s.tenant_id, s.id) = (r.tenant_id, r.scope_id)
    WHERE (r.tenant_id, r.id) = (p_tenant, v_registration) AND p_actor = CASE v_capacity
      WHEN 'recorder' THEN s.recorder_id WHEN 'proof_reviewer' THEN s.proof_reviewer_id ELSE s.decider_id END) THEN
    RAISE EXCEPTION 'Office tenant refused' USING ERRCODE = 'PO103';
  END IF;

  -- Office state first: scope, registration, then the list and evidence row it names.
  v_scope := public.office_lock_scope(v_registration, p_tenant);
  SELECT r.* INTO v_reg FROM public.office_registrations r
    WHERE (r.tenant_id, r.id) = (v_scope.tenant_id, v_registration) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Office registration unavailable' USING ERRCODE = 'PO103'; END IF;
  IF v_reg.list_id IS NOT NULL THEN
    PERFORM FROM public.membership_import_lists l
      WHERE (l.tenant_id, l.id, l.source_key) = (v_scope.tenant_id, v_reg.list_id, v_scope.source_key)
      FOR UPDATE;
    PERFORM FROM public.membership_import_rows r
      WHERE (r.tenant_id, r.id, r.list_id) = (v_scope.tenant_id, v_reg.row_id, v_reg.list_id)
      FOR UPDATE;
  END IF;

  v_digest := encode(sha256(convert_to(jsonb_build_array(p_operation, p_request)::text, 'UTF8')), 'hex');
  INSERT INTO public.office_registration_receipts
    (tenant_id, actor_id, operation_key, registration_id, operation, request_digest)
    VALUES (v_scope.tenant_id, p_actor, p_op_key, v_registration, p_operation, v_digest)
    ON CONFLICT DO NOTHING;
  v_replay := NOT FOUND;

  -- Every remaining wait before authority: provenance rows, and for approval K1's branch and
  -- entity share locks (round-2 blocker 3). The decision clock is read only after all of them.
  IF p_operation = 'verify_proof' THEN
    PERFORM public.office_check_provenance(v_scope, false);
  ELSIF p_operation = 'approve_and_fulfill' THEN
    PERFORM public.office_check_provenance(v_scope, true);
    PERFORM FROM public.branches b WHERE (b.tenant_id, b.id) = (v_scope.tenant_id, v_scope.branch_id)
      AND b.is_active FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Office branch inactive' USING ERRCODE = 'PO103'; END IF;
    PERFORM FROM public.legal_entities e
      WHERE (e.tenant_id, e.id) = (v_scope.tenant_id, v_scope.legal_entity_id) AND e.is_active FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Office entity inactive' USING ERRCODE = 'PO103'; END IF;
  END IF;

  -- Live authority last, after every office-state and receipt wait, so a revocation, logout,
  -- role change or expiry committed during a wait wins. The decision clock is read here.
  v_role := public.office_lock_operator(v_scope, p_actor, p_session, v_capacity);
  v_now := clock_timestamp();
  IF v_now >= v_scope.valid_until THEN
    RAISE EXCEPTION 'Office scope expired while waiting' USING ERRCODE = 'PO103';
  END IF;
  IF v_replay THEN
    -- Only an authorized, unexpired actor learns whether its key names this request.
    SELECT k.registration_id, k.operation, k.request_digest INTO v_saved
      FROM public.office_registration_receipts k
      WHERE (k.tenant_id, k.actor_id, k.operation_key) = (v_scope.tenant_id, p_actor, p_op_key);
    IF NOT FOUND OR (v_saved.registration_id, v_saved.operation, v_saved.request_digest)
      IS DISTINCT FROM (v_registration, p_operation, v_digest) THEN
      RAISE EXCEPTION 'Office operation key names a different request' USING ERRCODE = 'PO105';
    END IF;
    RETURN jsonb_build_object('outcome', 'replayed', 'registrationId', v_registration);
  END IF;
  IF v_reg.revision <> v_expected THEN
    RAISE EXCEPTION 'Office registration changed' USING ERRCODE = 'PO105';
  END IF;

  IF p_operation = 'submit' THEN
    IF v_reg.state NOT IN ('authorized', 'rejected') THEN
      RAISE EXCEPTION 'Office registration state refused' USING ERRCODE = 'PO105';
    END IF;
    v_sub := public.office_normalized_submission(v_scope, p_request);
    IF v_reg.state = 'rejected' THEN
      -- Astra B5: release the predecessor row's alias claim in this transaction, before the successor.
      UPDATE public.membership_import_rows r SET fulfillment_state = 'rejected', identity_released_at = v_now
        WHERE (r.tenant_id, r.id) = (v_scope.tenant_id, v_reg.row_id) AND r.fulfillment_state = 'pending'
          AND r.member_user_id IS NULL AND r.identity_released_at IS NULL;
      IF NOT FOUND THEN RAISE EXCEPTION 'Office predecessor row refused' USING ERRCODE = 'PO105'; END IF;
    END IF;
    IF EXISTS (SELECT FROM public.membership_import_rows r WHERE r.tenant_id = v_scope.tenant_id
        AND r.email_alias_key = v_scope.mailbox_commitment AND r.identity_released_at IS NULL) THEN
      RAISE EXCEPTION 'Office identity review required' USING ERRCODE = 'PO106';
    END IF;
    v_list_id := gen_random_uuid()::text;
    v_row_id := gen_random_uuid()::text;
    v_list_digest := encode(sha256(convert_to(jsonb_build_array('office-form-v1', v_scope.tenant_id,
      v_scope.id, v_registration, v_expected + 1, v_sub)::text, 'UTF8')), 'hex');
    INSERT INTO public.membership_import_lists (id, tenant_id, legal_entity_id, origin, source_key,
      upload_key, upload_position, upload_anchor_position, upload_list_count, upload_fingerprint,
      template_version, canonicalization_version, digest, row_count, submitted_by, submitted_at,
      verified_by, verified_at)
    VALUES (v_list_id, v_scope.tenant_id, v_scope.legal_entity_id, 'prior_paid_individual',
      v_scope.source_key, 'office_submit:' || v_registration::text || ':' || (v_expected + 1)::text,
      1, 1, 1, v_list_digest, 'office-form-v1', 'office-mailbox-v1', v_list_digest, 1, p_actor, v_now, p_actor, v_now);
    INSERT INTO public.membership_import_rows (id, tenant_id, legal_entity_id, list_id, origin,
      source_row, review_facts, email_alias_key, evidence_class, evidence_ref, source_paid_through)
    VALUES (v_row_id, v_scope.tenant_id, v_scope.legal_entity_id, v_list_id, 'prior_paid_individual',
      1, '{}'::jsonb, v_scope.mailbox_commitment, v_sub->>'evidenceClass', v_sub->>'evidenceRef',
      (v_sub->>'sourcePaidThrough')::date);
    -- Run the deferred completeness check while this command still has its office row visibility.
    SET CONSTRAINTS public.membership_import_lists_complete IMMEDIATE;
    UPDATE public.office_registrations SET state = 'pending', revision = revision + 1,
      list_id = v_list_id, row_id = v_row_id, member_name = v_sub->>'memberName',
      member_email = v_sub->>'memberEmail', proof_reviewed_by = NULL, proof_reviewed_at = NULL,
      proof_evidence_ref = NULL, proof_paid_through = NULL, updated_at = v_now
      WHERE id = v_registration AND revision = v_expected;
    v_state := 'pending';

  ELSIF p_operation = 'verify_proof' THEN
    IF v_reg.state <> 'pending' OR (p_request - ARRAY['registrationId', 'expectedRevision',
        'evidenceRef', 'sourcePaidThrough']) <> '{}'::jsonb THEN
      RAISE EXCEPTION 'Office registration state refused' USING ERRCODE = 'PO105';
    END IF;
    SELECT r.evidence_ref, r.source_paid_through INTO v_row FROM public.membership_import_rows r
      WHERE (r.tenant_id, r.id, r.list_id) = (v_scope.tenant_id, v_reg.row_id, v_reg.list_id)
        AND r.fulfillment_state = 'pending' FOR SHARE;
    IF NOT FOUND OR v_row.evidence_ref IS DISTINCT FROM p_request->>'evidenceRef'
      OR to_char(v_row.source_paid_through, 'YYYY-MM-DD') IS DISTINCT FROM p_request->>'sourcePaidThrough' THEN
      RAISE EXCEPTION 'Office proof does not match the submitted evidence' USING ERRCODE = 'PO105';
    END IF;
    UPDATE public.office_registrations SET state = 'proof_verified', revision = revision + 1,
      proof_reviewed_by = p_actor, proof_reviewed_at = v_now, proof_evidence_ref = v_row.evidence_ref,
      proof_paid_through = v_row.source_paid_through, updated_at = v_now
      WHERE id = v_registration AND revision = v_expected;
    v_state := 'proof_verified';

  ELSIF p_operation = 'reject' THEN
    v_reason := p_request->>'reasonCode';
    IF v_reg.state NOT IN ('pending', 'proof_verified') OR v_reason IS NULL
      OR v_reason !~ '^[a-z][a-z0-9_]{0,31}$'
      OR (p_request - ARRAY['registrationId', 'expectedRevision', 'reasonCode']) <> '{}'::jsonb THEN
      RAISE EXCEPTION 'Office registration state refused' USING ERRCODE = 'PO105';
    END IF;
    UPDATE public.membership_import_lists l SET decision = 'rejected', decided_by = p_actor,
      decided_at = v_now, decided_digest = l.digest
      WHERE (l.tenant_id, l.id, l.source_key) = (v_scope.tenant_id, v_reg.list_id, v_scope.source_key)
        AND l.decision IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Office list decision refused' USING ERRCODE = 'PO105'; END IF;
    UPDATE public.office_registrations SET state = 'rejected', revision = revision + 1, updated_at = v_now
      WHERE id = v_registration AND revision = v_expected;
    v_state := 'rejected';

  ELSIF p_operation = 'approve_and_fulfill' THEN
    IF v_reg.state <> 'proof_verified'
      OR (p_request - ARRAY['registrationId', 'expectedRevision']) <> '{}'::jsonb THEN
      RAISE EXCEPTION 'Office registration state refused' USING ERRCODE = 'PO105';
    END IF;
    SELECT l.id, l.legal_entity_id, l.digest INTO v_list FROM public.membership_import_lists l
      WHERE (l.tenant_id, l.id, l.source_key) = (v_scope.tenant_id, v_reg.list_id, v_scope.source_key)
        AND l.decision IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Office list decision refused' USING ERRCODE = 'PO105'; END IF;
    SELECT r.id, r.evidence_ref, r.source_paid_through INTO v_row FROM public.membership_import_rows r
      WHERE (r.tenant_id, r.id, r.list_id) = (v_scope.tenant_id, v_reg.row_id, v_list.id)
        AND r.fulfillment_state = 'pending' AND r.member_user_id IS NULL AND r.identity_released_at IS NULL
      FOR UPDATE;
    IF NOT FOUND OR v_row.evidence_ref IS DISTINCT FROM v_reg.proof_evidence_ref
      OR v_row.source_paid_through IS DISTINCT FROM v_reg.proof_paid_through THEN
      RAISE EXCEPTION 'Office proof no longer matches the row' USING ERRCODE = 'PO105';
    END IF;
    -- Coverage starts on the Skopje civil day of the locked decision and keeps the inclusive source date.
    v_starts := public.office_decision_day();
    IF v_row.source_paid_through < v_starts THEN
      RAISE EXCEPTION 'Office coverage is not in force' USING ERRCODE = 'PO105';
    END IF;
    UPDATE public.membership_import_lists l SET decision = 'approved', decided_by = p_actor,
      decided_at = v_now, decided_digest = l.digest WHERE (l.tenant_id, l.id) = (v_scope.tenant_id, v_list.id);
    INSERT INTO public.membership_prior_paid_list_revisions (tenant_id, legal_entity_id, list_id, origin,
      digest, revision, event_kind, actor_user_id, occurred_at)
    VALUES (v_scope.tenant_id, v_list.legal_entity_id, v_list.id, 'prior_paid_individual', v_list.digest,
      1, 'approved', p_actor, v_now);
    v_target := gen_random_uuid()::text;
    v_approval := gen_random_uuid();
    INSERT INTO public.pilot_role_roster_approvals (id, roster_id, approval_ref, tenant_id, branch_id,
      user_id, decision_digest)
    VALUES (v_approval, v_row.id, 'office_scope:' || v_scope.id::text, v_scope.tenant_id, v_scope.branch_id,
      v_target, encode(sha256(convert_to(jsonb_build_array(v_scope.tenant_id, v_scope.branch_id,
        v_list.legal_entity_id, v_list.id, v_list.digest, v_row.id, v_target, v_reg.member_name,
        v_reg.member_email)::text, 'UTF8')), 'hex'));
    -- PR 2: the closed sign-in fence is reserved before the profile exists (deferred FK).
    INSERT INTO public.member_sign_in_fences (user_id) VALUES (v_target);
    IF public.k1_provision_office_member(v_scope.tenant_id, v_row.id, v_approval, v_target,
        v_reg.member_name, v_reg.member_email) IS DISTINCT FROM v_target THEN
      RAISE EXCEPTION 'Office provisioning mismatch' USING ERRCODE = 'PO105';
    END IF;
    v_period := gen_random_uuid();
    INSERT INTO public.membership_periods (id, tenant_id, member_user_id, starts_on, ends_before)
      VALUES (v_period, v_scope.tenant_id, v_target, v_starts, v_row.source_paid_through + 1);
    UPDATE public.membership_import_rows r SET fulfillment_state = 'fulfilled',
      period_origin_ref = 'period:' || v_period::text
      WHERE (r.tenant_id, r.id, r.member_user_id) = (v_scope.tenant_id, v_row.id, v_target)
        AND r.fulfillment_state = 'pending';
    IF NOT FOUND THEN RAISE EXCEPTION 'Office fulfillment refused' USING ERRCODE = 'PO105'; END IF;
    UPDATE public.office_registrations SET state = 'registered', revision = revision + 1,
      member_user_id = v_target, period_id = v_period, updated_at = v_now
      WHERE id = v_registration AND revision = v_expected;
    v_state := 'registered';

  ELSE
    v_reason := p_request->>'reasonCode';
    IF v_reg.state <> 'registered' OR v_reason IS NULL OR v_reason !~ '^[a-z][a-z0-9_]{0,31}$'
      OR (p_request - ARRAY['registrationId', 'expectedRevision', 'reasonCode']) <> '{}'::jsonb THEN
      RAISE EXCEPTION 'Office registration state refused' USING ERRCODE = 'PO105';
    END IF;
    SELECT l.id, l.legal_entity_id, l.digest INTO v_list FROM public.membership_import_lists l
      WHERE (l.tenant_id, l.id, l.source_key) = (v_scope.tenant_id, v_reg.list_id, v_scope.source_key)
        AND l.decision = 'approved' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Office list decision refused' USING ERRCODE = 'PO105'; END IF;
    INSERT INTO public.membership_prior_paid_list_revisions (tenant_id, legal_entity_id, list_id, origin,
      digest, revision, event_kind, predecessor_revision, actor_user_id, occurred_at, reason_code)
    VALUES (v_scope.tenant_id, v_list.legal_entity_id, v_list.id, 'prior_paid_individual', v_list.digest,
      2, 'revoked', 1, p_actor, v_now, v_reason);
    UPDATE public.office_registrations SET state = 'suspended', revision = revision + 1,
      suspension_reason = v_reason, updated_at = v_now
      WHERE id = v_registration AND revision = v_expected;
    v_state := 'suspended';
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Office registration changed' USING ERRCODE = 'PO105'; END IF;

  INSERT INTO public.audit_log (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (gen_random_uuid()::text, v_scope.tenant_id, p_actor, v_role, 'office_registration.' || p_operation,
    'office_registration', v_registration::text, jsonb_build_object('revision', v_expected + 1,
      'state', v_state, 'operationKey', p_op_key, 'reasonCode', v_reason));
  -- The state writes and the audit INSERT can wait. Check authority after the final write.
  PERFORM public.office_lock_operator(v_scope, p_actor, p_session, v_capacity);
  IF clock_timestamp() >= v_scope.valid_until THEN
    RAISE EXCEPTION 'Office scope expired while waiting' USING ERRCODE = 'PO103';
  END IF;
  IF p_operation = 'approve_and_fulfill' AND public.office_decision_day() <> v_starts THEN
    RAISE EXCEPTION 'Office decision crossed the Skopje day' USING ERRCODE = 'PO105';
  END IF;
  RETURN jsonb_build_object('outcome', 'applied', 'registrationId', v_registration,
    'state', v_state, 'revision', v_expected + 1);
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.office_registration_preview(p_tenant text, p_actor text, p_session text, p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on SET lock_timeout = '2s'
AS $$
DECLARE
  v_scope public.office_registration_scopes;
  v_sub jsonb;
BEGIN
  IF jsonb_typeof(p_request) IS DISTINCT FROM 'object'
    OR coalesce(p_request->>'registrationId', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'Office request invalid' USING ERRCODE = 'PO105';
  END IF;
  v_scope := public.office_operator_live((p_request->>'registrationId')::uuid, p_tenant, p_actor, p_session,
    ARRAY['recorder']);
  v_sub := public.office_normalized_submission(v_scope, p_request - 'expectedRevision');
  RETURN jsonb_build_object('outcome', 'valid', 'registrationId', p_request->>'registrationId',
    'canonicalDigest', encode(sha256(convert_to(jsonb_build_array('office-form-preview-v1',
      v_scope.tenant_id, v_scope.id, v_sub)::text, 'UTF8')), 'hex'));
END;
$$;
--> statement-breakpoint
-- An exact committed receipt confirms success; an absent receipt is Outcome pending (NULL).
-- The lookup takes the same scope and live-authority locks as the command (Read Committed,
-- read-write transaction with no writes), so a revoked actor learns nothing.
CREATE FUNCTION public.office_registration_receipt(
  p_tenant text, p_actor text, p_session text, p_op_key uuid, p_operation text, p_request jsonb
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on SET lock_timeout = '2s'
AS $$
DECLARE
  v_scope public.office_registration_scopes;
  v_saved record;
BEGIN
  IF p_op_key IS NULL OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
    OR p_operation IS NULL OR p_operation NOT IN ('submit', 'verify_proof', 'reject', 'approve_and_fulfill', 'suspend')
    OR coalesce(p_request->>'registrationId', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'Office request invalid' USING ERRCODE = 'PO105';
  END IF;
  -- A caller the scope does not name, or one without an actor or session, gets the unknown
  -- registration's answer. These columns never change; office_lock_operator still decides, last,
  -- on live authority.
  IF p_session IS NULL OR NOT EXISTS (
    SELECT FROM public.office_registrations r JOIN public.office_registration_scopes s
      ON (s.tenant_id, s.id) = (r.tenant_id, r.scope_id)
    WHERE (r.tenant_id, r.id) = (p_tenant, (p_request->>'registrationId')::uuid) AND p_actor = CASE p_operation
      WHEN 'submit' THEN s.recorder_id WHEN 'verify_proof' THEN s.proof_reviewer_id ELSE s.decider_id END) THEN
    RAISE EXCEPTION 'Office tenant refused' USING ERRCODE = 'PO103';
  END IF;
  v_scope := public.office_lock_scope((p_request->>'registrationId')::uuid, p_tenant);
  PERFORM public.office_lock_operator(v_scope, p_actor, p_session,
    CASE p_operation WHEN 'submit' THEN 'recorder' WHEN 'verify_proof' THEN 'proof_reviewer'
      ELSE 'decider' END);
  IF clock_timestamp() >= v_scope.valid_until THEN
    RAISE EXCEPTION 'Office scope expired while waiting' USING ERRCODE = 'PO103';
  END IF;
  SELECT k.registration_id, k.operation, k.request_digest INTO v_saved
    FROM public.office_registration_receipts k
    WHERE (k.tenant_id, k.actor_id, k.operation_key) = (v_scope.tenant_id, p_actor, p_op_key);
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF (v_saved.registration_id::text, v_saved.operation, v_saved.request_digest) IS DISTINCT FROM
    (p_request->>'registrationId', p_operation,
     encode(sha256(convert_to(jsonb_build_array(p_operation, p_request)::text, 'UTF8')), 'hex')) THEN
    RAISE EXCEPTION 'Office operation key names a different request' USING ERRCODE = 'PO105';
  END IF;
  RETURN true;
END;
$$;
--> statement-breakpoint
-- Relational eligibility facts for the existing predicate (design §1). NULL until registered.
CREATE FUNCTION public.office_registration_binding(
  p_tenant text, p_actor text, p_session text, p_registration uuid
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on SET lock_timeout = '2s'
AS $$
DECLARE
  v_scope public.office_registration_scopes;
  v_binding jsonb;
BEGIN
  v_scope := public.office_operator_live(p_registration, p_tenant, p_actor, p_session,
    ARRAY['recorder', 'proof_reviewer', 'decider']);
  SELECT jsonb_build_object(
      'periodId', p.id, 'tenantId', p.tenant_id, 'legalEntityId', l.legal_entity_id,
      'memberUserId', p.member_user_id, 'startsOn', to_char(p.starts_on, 'YYYY-MM-DD'),
      'endsBefore', to_char(p.ends_before, 'YYYY-MM-DD'), 'importRowId', r.id, 'listId', l.id,
      'origin', l.origin, 'listDigest', l.digest, 'evidenceRef', r.evidence_ref,
      'sourcePaidThrough', to_char(r.source_paid_through, 'YYYY-MM-DD'),
      'listApproved', l.decision = 'approved' AND l.decided_digest = l.digest,
      'latestJournalEvent', j.event_kind,
      'memberVerified', r.member_user_id = p.member_user_id AND r.member_verified_at IS NOT NULL,
      'evidenceVerified', g.proof_reviewed_by IS NOT NULL AND g.proof_evidence_ref = r.evidence_ref
        AND g.proof_paid_through = r.source_paid_through,
      'sourceAvailable', r.fulfillment_state = 'fulfilled' AND r.period_origin_ref = 'period:' || p.id::text)
    INTO v_binding
    FROM public.office_registrations g
    JOIN public.membership_periods p ON (p.tenant_id, p.id) = (g.tenant_id, g.period_id)
    JOIN public.membership_import_rows r ON (r.tenant_id, r.id) = (g.tenant_id, g.row_id)
    JOIN public.membership_import_lists l ON (l.tenant_id, l.legal_entity_id, l.id)
      = (r.tenant_id, r.legal_entity_id, r.list_id)
    LEFT JOIN LATERAL (SELECT x.event_kind FROM public.membership_prior_paid_list_revisions x
      WHERE (x.tenant_id, x.legal_entity_id, x.list_id, x.digest) = (l.tenant_id, l.legal_entity_id, l.id, l.digest)
      ORDER BY x.revision DESC LIMIT 1) j ON true
    WHERE (g.tenant_id, g.id) = (v_scope.tenant_id, p_registration);
  RETURN v_binding;
END;
$$;
--> statement-breakpoint
-- Release owner authority (design §2, Fable r2 N1). The recorded WP-09 approver of both
-- assignments is the named proof reviewer; the owner's authority is the issuing capability and
-- the scope reference carried in each assignment's evidence_ref.
CREATE FUNCTION public.office_scope_issue(
  p_scope uuid, p_registration uuid, p_case uuid, p_tenant text, p_entity text,
  p_mailbox_commitment text, p_release_ref text, p_owner_ref text, p_recorder text,
  p_proof_reviewer text, p_decider text, p_case_verifier text, p_converter text,
  p_valid_until timestamptz
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on SET lock_timeout = '2s'
AS $$
DECLARE
  v_branch text;
  v_now timestamptz;
  v_recorder_version integer;
  v_reviewer_version integer;
  v_decider_version integer;
  v_grantor text;
  v_converter_changed timestamptz;
  v_verifier_changed timestamptz;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Office command requires read committed' USING ERRCODE = 'PO101';
  END IF;
  SELECT b.branch_id INTO v_branch FROM public.pilot_role_binding b
    WHERE b.tenant_id = p_tenant AND b.legacy_role_writers_closed;
  IF NOT FOUND THEN RAISE EXCEPTION 'Office registration is closed' USING ERRCODE = 'PO101'; END IF;
  IF NOT EXISTS (SELECT FROM public.office_identity_approvals a WHERE a.tenant_id = p_tenant) THEN
    RAISE EXCEPTION 'Office identity class not approved' USING ERRCODE = 'PO101';
  END IF;
  PERFORM FROM public.tenants WHERE id = p_tenant AND is_active FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Office tenant or entity refused' USING ERRCODE = 'PO103';
  END IF;
  PERFORM FROM public.legal_entities e
    WHERE (e.tenant_id, e.id) = (p_tenant, p_entity) AND e.is_active FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Office tenant or entity refused' USING ERRCODE = 'PO103';
  END IF;
  PERFORM FROM public."user" u
    WHERE u.id IN (p_recorder, p_proof_reviewer, p_decider, p_case_verifier, p_converter)
    ORDER BY u.id COLLATE "C" FOR SHARE;
  IF NOT EXISTS (SELECT FROM public."user" u WHERE (u.tenant_id, u.id) = (p_tenant, p_recorder)
      AND NOT u.tenant_classification_pending AND u.role = 'staff' AND u.branch_id = v_branch)
    OR NOT EXISTS (SELECT FROM public."user" u WHERE (u.tenant_id, u.id) = (p_tenant, p_proof_reviewer)
      AND NOT u.tenant_classification_pending
      AND (u.role = 'tenant_admin' OR (u.role = 'staff' AND u.branch_id = v_branch)))
    OR NOT EXISTS (SELECT FROM public."user" u WHERE (u.tenant_id, u.id) = (p_tenant, p_decider)
      AND NOT u.tenant_classification_pending AND u.role = 'tenant_admin')
    OR NOT EXISTS (SELECT FROM public."user" u WHERE (u.tenant_id, u.id) = (p_tenant, p_case_verifier)
      AND NOT u.tenant_classification_pending AND u.role = 'tenant_admin')
    OR NOT EXISTS (SELECT FROM public."user" u WHERE (u.tenant_id, u.id) = (p_tenant, p_converter)
      AND NOT u.tenant_classification_pending AND u.role = 'staff' AND u.branch_id = v_branch) THEN
    RAISE EXCEPTION 'Office operator roles refused' USING ERRCODE = 'PO103';
  END IF;
  -- Provenance must already exist: a captured K1 mutation or the owner's explicit baseline
  -- (office_operator_baseline). Missing provenance is refused, never defaulted.
  SELECT v.version, v.staff_grantor_id INTO v_recorder_version, v_grantor
    FROM public.office_operator_role_versions v
    WHERE (v.tenant_id, v.user_id) = (p_tenant, p_recorder) AND v.staff_provenance IS NOT NULL FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Office operator provenance missing' USING ERRCODE = 'PO103';
  END IF;
  IF v_grantor IN (p_proof_reviewer, p_decider, p_case_verifier) THEN
    RAISE EXCEPTION 'Office recorder provenance refused' USING ERRCODE = 'PO103';
  END IF;
  SELECT v.version INTO v_reviewer_version FROM public.office_operator_role_versions v
    WHERE (v.tenant_id, v.user_id) = (p_tenant, p_proof_reviewer) FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Office operator provenance missing' USING ERRCODE = 'PO103';
  END IF;
  SELECT v.version INTO v_decider_version FROM public.office_operator_role_versions v
    WHERE (v.tenant_id, v.user_id) = (p_tenant, p_decider) FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Office operator provenance missing' USING ERRCODE = 'PO103';
  END IF;
  SELECT v.staff_grantor_id, v.changed_at INTO v_grantor, v_converter_changed
    FROM public.office_operator_role_versions v
    WHERE (v.tenant_id, v.user_id) = (p_tenant, p_converter)
      AND v.staff_provenance IS NOT NULL FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Office operator provenance missing' USING ERRCODE = 'PO103';
  END IF;
  IF v_grantor IN (p_proof_reviewer, p_decider, p_case_verifier) THEN
    RAISE EXCEPTION 'Office converter provenance refused' USING ERRCODE = 'PO103';
  END IF;
  SELECT v.changed_at INTO v_verifier_changed FROM public.office_operator_role_versions v
    WHERE (v.tenant_id, v.user_id) = (p_tenant, p_case_verifier) FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Office operator provenance missing' USING ERRCODE = 'PO103';
  END IF;

  -- One issuance time, read after every lock. A clock that stepped back would leave a scope whose
  -- case verifier or converter could never act, so a later role version is refused here.
  v_now := clock_timestamp();
  IF v_now >= p_valid_until THEN
    RAISE EXCEPTION 'Office scope expired while waiting' USING ERRCODE = 'PO103';
  END IF;
  IF greatest(v_converter_changed, v_verifier_changed) > v_now THEN
    RAISE EXCEPTION 'Office operator provenance postdates issuance' USING ERRCODE = 'PO103';
  END IF;
  INSERT INTO public.office_registration_scopes (id, tenant_id, branch_id, legal_entity_id, source_key,
    case_id, mailbox_commitment, release_ref, owner_ref, recorder_id, proof_reviewer_id, decider_id,
    case_verifier_id, converter_id, recorder_version, proof_reviewer_version, decider_version,
    valid_from, valid_until)
  VALUES (p_scope, p_tenant, v_branch, p_entity, 'office:' || p_scope::text, p_case, p_mailbox_commitment,
    p_release_ref, p_owner_ref, p_recorder, p_proof_reviewer, p_decider, p_case_verifier, p_converter,
    v_recorder_version, v_reviewer_version, v_decider_version, v_now, p_valid_until);
  INSERT INTO public.office_registrations (id, tenant_id, scope_id, state, revision, updated_at)
    VALUES (p_registration, p_tenant, p_scope, 'authorized', 0, v_now);
  INSERT INTO public.membership_import_assignments (id, tenant_id, legal_entity_id, staff_user_id,
    capacity, source_key, approved_by, evidence_ref, valid_from, valid_until)
  VALUES
    (gen_random_uuid()::text, p_tenant, p_entity, p_recorder, 'import', 'office:' || p_scope::text,
      p_proof_reviewer, 'office_scope:' || p_scope::text, v_now, p_valid_until),
    (gen_random_uuid()::text, p_tenant, p_entity, p_decider, 'decision', 'office:' || p_scope::text,
      p_proof_reviewer, 'office_scope:' || p_scope::text, v_now, p_valid_until);
  INSERT INTO public.audit_log (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (gen_random_uuid()::text, p_tenant, NULL, 'release_owner', 'office_registration.scope_issued',
    'office_registration', p_registration::text,
    jsonb_build_object('scopeId', p_scope, 'ownerRef', p_owner_ref, 'releaseRef', p_release_ref));
  -- The uniqueness checks and subsequent writes, including the audit INSERT, can wait.
  IF clock_timestamp() >= p_valid_until THEN
    RAISE EXCEPTION 'Office scope expired while waiting' USING ERRCODE = 'PO103';
  END IF;
  RETURN p_scope;
END;
$$;
--> statement-breakpoint
-- Review decision 1: an owner-initiated revocation is never attributed to a tenant user who did
-- not act. p_revoked_by names the tenant administrator who requested it, when one did; without
-- one the WP-09 assignments stay unrevoked until their (scope-bounded) validity ends, and the
-- revoked scope alone refuses every office command.
CREATE FUNCTION public.office_scope_revoke(p_scope uuid, p_reason text, p_revoked_by text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on SET lock_timeout = '2s'
AS $$
DECLARE
  v_tenant text;
  v_source text;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_reason IS NULL OR p_reason !~ '^[a-z][a-z0-9_]{0,31}$' THEN
    RAISE EXCEPTION 'Office revocation reason required' USING ERRCODE = 'PO105';
  END IF;
  UPDATE public.office_registration_scopes s SET revoked_at = v_now
    WHERE s.id = p_scope AND s.revoked_at IS NULL RETURNING s.tenant_id, s.source_key INTO v_tenant, v_source;
  IF NOT FOUND THEN RAISE EXCEPTION 'Office scope absent or already revoked' USING ERRCODE = 'PO105'; END IF;
  IF p_revoked_by IS NOT NULL THEN
    -- Hold the named requester's role through commit; a demotion committed during the wait wins.
    PERFORM FROM public."user" u
      WHERE (u.tenant_id, u.id) = (v_tenant, p_revoked_by)
        AND u.role = 'tenant_admin' AND NOT u.tenant_classification_pending
      FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Office revocation requester refused' USING ERRCODE = 'PO103';
    END IF;
    UPDATE public.membership_import_assignments a SET revoked_at = v_now, revoked_by = p_revoked_by
      WHERE (a.tenant_id, a.source_key) = (v_tenant, v_source) AND a.revoked_at IS NULL;
  END IF;
  INSERT INTO public.audit_log (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id, metadata)
  SELECT gen_random_uuid()::text, v_tenant, NULL, 'release_owner', 'office_registration.scope_revoked',
    'office_registration', r.id::text, jsonb_build_object('scopeId', p_scope, 'reasonCode', p_reason,
      'requestedBy', p_revoked_by)
  FROM public.office_registrations r WHERE r.scope_id = p_scope;
  RETURN true;
END;
$$;
--> statement-breakpoint
-- Review decision 4: the owner's explicit, referenced baseline for an operator with no captured K1
-- mutation. A user who already has provenance keeps it; a K1 grant cannot be overwritten.
CREATE FUNCTION public.office_operator_baseline(p_tenant text, p_user text, p_attestation_ref text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on SET lock_timeout = '2s'
AS $$
BEGIN
  IF p_attestation_ref IS NULL OR p_attestation_ref !~ '^[a-z][a-z0-9_]{0,31}:([0-9a-f]{64}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$' THEN
    RAISE EXCEPTION 'Office baseline reference required' USING ERRCODE = 'PO105';
  END IF;
  IF NOT EXISTS (SELECT FROM public.pilot_role_binding b WHERE b.tenant_id = p_tenant AND b.legacy_role_writers_closed)
    OR NOT EXISTS (SELECT FROM public.office_identity_approvals a WHERE a.tenant_id = p_tenant) THEN
    RAISE EXCEPTION 'Office registration is closed' USING ERRCODE = 'PO101';
  END IF;
  PERFORM FROM public."user" u WHERE (u.tenant_id, u.id) = (p_tenant, p_user)
    AND NOT u.tenant_classification_pending FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Office baseline user refused' USING ERRCODE = 'PO103'; END IF;
  INSERT INTO public.office_operator_role_versions
    (tenant_id, user_id, version, grantor_id, changed_at, staff_provenance, staff_grantor_id)
    VALUES (p_tenant, p_user, 0, NULL, clock_timestamp(), 'owner_baseline', NULL) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Office operator already has provenance' USING ERRCODE = 'PO105';
  END IF;
  INSERT INTO public.audit_log (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (gen_random_uuid()::text, p_tenant, NULL, 'release_owner', 'office_registration.operator_baseline',
    'office_registration', p_user, jsonb_build_object('attestationRef', p_attestation_ref));
  RETURN 0;
END;
$$;
--> statement-breakpoint
-- Blocker 2 (round 1): grant every EXECUTE while the migration principal still owns the routine,
-- then transfer. A non-superuser principal holds no grant option after the transfer; ACL entries
-- survive ALTER OWNER with the new owner as grantor.
DO $office_ownership$
DECLARE
  owner_role constant regrole := 'interdomestik_office_billing_owner'::regrole;
  temporary_set boolean := NOT pg_has_role(CURRENT_USER, 'interdomestik_office_billing_owner'::regrole, 'SET');
  migrator constant name := CURRENT_USER;
  routine regprocedure;
  granted_role name;
  routines constant regprocedure[] := ARRAY[
    'public.office_role_version_capture()'::regprocedure,
    'public.office_journal_list_is_office(text,text,text)'::regprocedure,
    'public.office_lock_scope(uuid,text)'::regprocedure,
    'public.office_lock_operator(public.office_registration_scopes,text,text,text)'::regprocedure,
    'public.office_operator_live(uuid,text,text,text,text[])'::regprocedure,
    'public.office_check_provenance(public.office_registration_scopes,boolean)'::regprocedure,
    'public.office_normalized_submission(public.office_registration_scopes,jsonb)'::regprocedure,
    'public.office_decision_day()'::regprocedure,
    'public.office_registration_execute(text,text,text,uuid,text,jsonb)'::regprocedure,
    'public.office_registration_preview(text,text,text,jsonb)'::regprocedure,
    'public.office_registration_receipt(text,text,text,uuid,text,jsonb)'::regprocedure,
    'public.office_registration_binding(text,text,text,uuid)'::regprocedure,
    'public.office_scope_issue(uuid,uuid,uuid,text,text,text,text,text,text,text,text,text,text,timestamptz)'::regprocedure,
    'public.office_scope_revoke(uuid,text,text)'::regprocedure,
    'public.office_operator_baseline(text,text,text)'::regprocedure
  ];
BEGIN
  IF EXISTS (SELECT FROM pg_auth_members m WHERE m.roleid = owner_role
    AND (m.set_option OR m.inherit_option) AND m.member <> CURRENT_USER::regrole) THEN
    RAISE EXCEPTION 'Office command owner has a privileged member';
  END IF;
  FOREACH routine IN ARRAY routines LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', routine);
    FOR granted_role IN SELECT DISTINCT r.rolname FROM pg_proc p
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      JOIN pg_roles r ON r.oid = a.grantee WHERE p.oid = routine AND a.grantee <> p.proowner
    LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', routine, granted_role);
    END LOOP;
  END LOOP;
  REVOKE ALL ON FUNCTION public.office_mailbox_commitment(text, text) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION public.office_mailbox_commitment(text, text) TO interdomestik_office_billing_owner;
  GRANT EXECUTE ON FUNCTION public.office_registration_execute(text,text,text,uuid,text,jsonb),
    public.office_registration_preview(text,text,text,jsonb),
    public.office_registration_receipt(text,text,text,uuid,text,jsonb),
    public.office_registration_binding(text,text,text,uuid) TO interdomestik_office_call;
  GRANT EXECUTE ON FUNCTION
    public.office_scope_issue(uuid,uuid,uuid,text,text,text,text,text,text,text,text,text,text,timestamptz),
    public.office_scope_revoke(uuid,text,text),
    public.office_operator_baseline(text,text,text) TO interdomestik_office_scope_issuer;
  IF temporary_set THEN
    GRANT interdomestik_office_billing_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
  END IF;
  FOREACH routine IN ARRAY routines LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO %s', routine, owner_role);
  END LOOP;
  -- Round-2 blocker 2: ALTER OWNER rewrites the old owner's own ACL entry to the new owner, so the
  -- migration principal's EXECUTE on the journal helper is granted after the transfer, by the new
  -- owner. The release principal evaluates the narrowed K1 journal reader policy through it.
  SET LOCAL ROLE interdomestik_office_billing_owner;
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.office_journal_list_is_office(text,text,text) TO %I',
    migrator);
  EXECUTE format('SET LOCAL ROLE %I', migrator);
  IF temporary_set THEN
    REVOKE interdomestik_office_billing_owner FROM CURRENT_USER GRANTED BY CURRENT_USER;
  END IF;
END;
$office_ownership$;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA public FROM interdomestik_office_billing_owner;
--> statement-breakpoint
-- Admission: no runtime, provider or PUBLIC path reaches an office relation or command.
DO $office_admission$
BEGIN
  IF EXISTS (
    SELECT FROM pg_roles r CROSS JOIN pg_class c
    WHERE c.oid IN ('public.office_identity_approvals'::regclass, 'public.office_operator_role_versions'::regclass,
        'public.office_registration_receipts'::regclass, 'public.office_registration_scopes'::regclass,
        'public.office_registrations'::regclass)
      AND (r.rolname IN ('anon', 'authenticated', 'service_role', 'interdomestik_office_call',
          'interdomestik_office_scope_issuer', 'interdomestik_k1_role_call', 'interdomestik_k1_roster_call')
        OR r.rolname::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
      AND (has_table_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR has_any_column_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES'))
  ) OR EXISTS (
    SELECT FROM pg_roles r CROSS JOIN pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND ((left(p.proname, 7) = 'office_'
        AND p.proname <> 'office_agent_contact_guard')
        OR p.proname IN ('k1_provision_office_member', 'k1_provision_member_core'))
      AND (r.rolname IN ('anon', 'authenticated', 'service_role', 'interdomestik_k1_roster_call',
          'interdomestik_k1_role_call', 'interdomestik_k1_approval')
        OR r.rolname::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
      AND has_function_privilege(r.oid, p.oid, 'EXECUTE')
  ) OR EXISTS (
    SELECT FROM pg_auth_members m WHERE m.roleid IN ('interdomestik_office_billing_owner'::regrole,
      'interdomestik_office_call'::regrole, 'interdomestik_office_scope_issuer'::regrole)
      AND m.member <> CURRENT_USER::regrole
  ) THEN
    RAISE EXCEPTION 'Office registration privilege rejected';
  END IF;
  -- A silently ignored GRANT (no grant option) must fail the migration, not ship a dead command.
  IF NOT has_function_privilege('interdomestik_office_call',
      'public.office_registration_execute(text,text,text,uuid,text,jsonb)', 'EXECUTE')
    OR NOT has_function_privilege('interdomestik_office_call',
      'public.office_registration_receipt(text,text,text,uuid,text,jsonb)', 'EXECUTE')
    OR NOT has_function_privilege('interdomestik_office_scope_issuer',
      'public.office_scope_issue(uuid,uuid,uuid,text,text,text,text,text,text,text,text,text,text,timestamptz)', 'EXECUTE')
    OR NOT has_function_privilege('interdomestik_office_scope_issuer',
      'public.office_operator_baseline(text,text,text)', 'EXECUTE')
    OR NOT has_function_privilege('interdomestik_office_billing_owner',
      'public.k1_provision_office_member(text,text,uuid,text,text,text)', 'EXECUTE')
    OR NOT has_function_privilege('interdomestik_office_billing_owner',
      'public.office_mailbox_commitment(text,text)', 'EXECUTE')
    OR NOT has_function_privilege(CURRENT_USER,
      'public.office_journal_list_is_office(text,text,text)', 'EXECUTE')
    OR EXISTS (SELECT FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
      AND left(p.proname, 7) = 'office_'
      -- Migration-owned by design: the mailbox helper (0128) and the 0121 contact-request guard.
      AND p.proname NOT IN ('office_mailbox_commitment', 'office_agent_contact_guard')
      AND p.proowner <> 'interdomestik_office_billing_owner'::regrole) THEN
    RAISE EXCEPTION 'Office registration grant missing';
  END IF;
END;
$office_admission$;
