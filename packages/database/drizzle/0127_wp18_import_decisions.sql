CREATE TABLE "membership_import_receipts" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"legal_entity_id" text NOT NULL,
	"operation" text NOT NULL,
	"operation_key" text NOT NULL,
	"actor_id" text NOT NULL,
	"assignment_id" text NOT NULL,
	"list_id" text NOT NULL,
	"origin" text NOT NULL,
	"digest" text NOT NULL,
	"request_mac" text NOT NULL,
	"outcome" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"reason_code" text,
	"previous_list_id" text,
	CONSTRAINT "wp18_list_operation_uq" UNIQUE("tenant_id","list_id","operation"),
	CONSTRAINT "wp18_origin_ck" CHECK ("membership_import_receipts"."origin" in ('prior_paid_individual', 'prior_paid_company')),
	CONSTRAINT "wp18_time_ck" CHECK (isfinite("membership_import_receipts"."occurred_at")),
	CONSTRAINT "wp18_key_ck" CHECK ("membership_import_receipts"."operation_key" ~ '[^[:space:]]' and length("membership_import_receipts"."operation_key") <= 255),
	CONSTRAINT "wp18_digest_ck" CHECK ("membership_import_receipts"."digest" ~ '^[0-9a-f]{64}$' and "membership_import_receipts"."request_mac" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "wp18_outcome_ck" CHECK (("membership_import_receipts"."operation" = 'submit' and "membership_import_receipts"."outcome" = 'submitted' and "membership_import_receipts"."reason_code" is null)
        or ("membership_import_receipts"."operation" = 'decide' and (
          ("membership_import_receipts"."outcome" = 'approved' and "membership_import_receipts"."reason_code" is null)
          or ("membership_import_receipts"."outcome" = 'rejected' and "membership_import_receipts"."reason_code" is not null
            and "membership_import_receipts"."reason_code" in ('proof_invalid', 'agreement_ended', 'duplicate'))))),
	CONSTRAINT "wp18_previous_ck" CHECK ("membership_import_receipts"."previous_list_id" is null or ("membership_import_receipts"."operation" = 'submit' and "membership_import_receipts"."previous_list_id" <> "membership_import_receipts"."list_id"))
);
--> statement-breakpoint
ALTER TABLE "membership_import_receipts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE UNIQUE INDEX wp18_assignment_actor_uq ON public.membership_import_assignments
  (tenant_id, legal_entity_id, id, staff_user_id);
--> statement-breakpoint
CREATE UNIQUE INDEX wp18_decide_key_uq ON public.membership_import_receipts
  (tenant_id, operation_key) WHERE operation = 'decide';
--> statement-breakpoint
CREATE UNIQUE INDEX wp18_predecessor_uq ON public.membership_import_receipts
  (tenant_id, previous_list_id) WHERE previous_list_id IS NOT NULL;
--> statement-breakpoint
ALTER TABLE public.membership_import_receipts
  ADD CONSTRAINT wp18_actor_fk FOREIGN KEY (tenant_id, actor_id)
    REFERENCES public."user" (tenant_id, id),
  ADD CONSTRAINT wp18_assignment_fk FOREIGN KEY (tenant_id, legal_entity_id, assignment_id, actor_id)
    REFERENCES public.membership_import_assignments (tenant_id, legal_entity_id, id, staff_user_id),
  ADD CONSTRAINT wp18_list_fk FOREIGN KEY (tenant_id, legal_entity_id, list_id, origin, digest)
    REFERENCES public.membership_import_lists (tenant_id, legal_entity_id, id, origin, digest),
  ADD CONSTRAINT wp18_previous_fk FOREIGN KEY (tenant_id, legal_entity_id, previous_list_id, origin)
    REFERENCES public.membership_import_lists (tenant_id, legal_entity_id, id, origin);
--> statement-breakpoint
ALTER TABLE public.membership_import_receipts FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE public.membership_import_receipts FROM PUBLIC;
--> statement-breakpoint
DO $defaults$
DECLARE
  target name;
  receipts constant regclass := 'public.membership_import_receipts'::regclass;
BEGIN
  FOR target IN
    SELECT DISTINCT r.rolname FROM pg_catalog.pg_class c
    CROSS JOIN LATERAL pg_catalog.aclexplode(c.relacl) a
    JOIN pg_catalog.pg_roles r ON r.oid = a.grantee
    WHERE c.oid = receipts AND a.grantee <> c.relowner
  LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.membership_import_receipts FROM %I', target);
  END LOOP;
  IF EXISTS (
    SELECT FROM pg_catalog.pg_roles r
    WHERE (r.rolname IN ('anon','authenticated','service_role',
        'interdomestik_k1_role_owner','interdomestik_k1_role_call',
        'interdomestik_k1_roster_call','interdomestik_k1_approval')
      OR r.rolname::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
      AND (has_table_privilege(r.oid, receipts, 'DELETE,TRUNCATE,TRIGGER'
          || CASE WHEN current_setting('server_version_num')::int >= 170000 THEN ',MAINTAIN' ELSE '' END)
        OR has_any_column_privilege(r.oid, receipts, 'SELECT,INSERT,UPDATE,REFERENCES'))
  ) THEN
    RAISE EXCEPTION 'Unexpected inherited receipt access';
  END IF;
END;
$defaults$;
--> statement-breakpoint
-- Parent triggers cannot detect a standalone append against a historical parent.
-- Require top-level writes in separate statements. No transaction ID is retained.
CREATE POLICY wp18_receipt_read ON public.membership_import_receipts
  AS PERMISSIVE FOR SELECT TO PUBLIC USING (
    CURRENT_USER::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$'
    AND current_setting('app.current_actor_id', true) ~ '[^[:space:]]'
    AND tenant_id ~ '[^[:space:]]'
    AND tenant_id = current_setting('app.current_tenant_id', true)
    AND tenant_id = current_setting('app.current_access_tenant_id', true)
    AND actor_id = current_setting('app.current_actor_id', true)
    AND EXISTS (
      SELECT FROM public.membership_import_lists l
      JOIN public."user" u ON u.tenant_id = l.tenant_id
        AND u.id = current_setting('app.current_actor_id', true)
        AND u.role = current_setting('app.current_actor_role', true)
      JOIN public.legal_entities e ON e.tenant_id = l.tenant_id
        AND e.id = l.legal_entity_id AND e.is_active
      JOIN public.membership_import_assignments a ON a.tenant_id = l.tenant_id
        AND a.legal_entity_id = l.legal_entity_id AND a.staff_user_id = u.id
        AND a.id = membership_import_receipts.assignment_id
        AND (a.source_key = l.source_key OR a.sponsor_id = l.sponsor_id)
        AND a.revoked_at IS NULL AND a.valid_from <= statement_timestamp()
        AND a.valid_until > statement_timestamp()
      WHERE l.tenant_id = membership_import_receipts.tenant_id
        AND l.legal_entity_id = membership_import_receipts.legal_entity_id
        AND l.id = membership_import_receipts.list_id
        AND l.origin = membership_import_receipts.origin
        AND l.digest = membership_import_receipts.digest
        AND l.canonicalization_version = 'wp18-v1-key1' AND l.template_version = '1'
        AND (
          (operation = 'submit' AND u.role = 'staff' AND a.capacity = 'import'
            AND u.id = l.submitted_by)
          OR (operation = 'decide' AND u.role = 'tenant_admin' AND a.capacity = 'decision'
            AND u.id = l.decided_by AND outcome = l.decision)
        )
    )
  );
--> statement-breakpoint
CREATE POLICY wp18_receipt_append ON public.membership_import_receipts
  AS PERMISSIVE FOR INSERT TO PUBLIC WITH CHECK (
    CURRENT_USER::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$'
    AND current_setting('app.current_actor_id', true) ~ '[^[:space:]]'
    AND tenant_id ~ '[^[:space:]]'
    AND tenant_id = current_setting('app.current_tenant_id', true)
    AND tenant_id = current_setting('app.current_access_tenant_id', true)
    AND occurred_at BETWEEN transaction_timestamp() AND clock_timestamp()
    AND actor_id = current_setting('app.current_actor_id', true)
    AND EXISTS (
      SELECT FROM public.membership_import_lists l
      JOIN public."user" u ON u.tenant_id = l.tenant_id
        AND u.id = current_setting('app.current_actor_id', true)
        AND u.role = current_setting('app.current_actor_role', true)
      JOIN public.legal_entities e ON e.tenant_id = l.tenant_id
        AND e.id = l.legal_entity_id AND e.is_active
      JOIN public.membership_import_assignments a ON a.tenant_id = l.tenant_id
        AND a.legal_entity_id = l.legal_entity_id AND a.staff_user_id = u.id
        AND a.id = membership_import_receipts.assignment_id
        AND (a.source_key = l.source_key OR a.sponsor_id = l.sponsor_id)
        AND a.revoked_at IS NULL AND a.valid_from <= statement_timestamp()
        AND a.valid_until > statement_timestamp()
      WHERE l.tenant_id = membership_import_receipts.tenant_id
        AND l.legal_entity_id = membership_import_receipts.legal_entity_id
        AND l.id = membership_import_receipts.list_id
        AND l.origin = membership_import_receipts.origin
        AND l.digest = membership_import_receipts.digest
        AND l.canonicalization_version = 'wp18-v1-key1' AND l.template_version = '1'
        AND l.xmin = pg_current_xact_id()::xid
        AND (
          (operation = 'submit' AND u.role = 'staff' AND a.capacity = 'import'
            AND u.id = l.submitted_by
            AND l.decision IS NULL AND l.verified_by = u.id AND operation_key = l.upload_key
            AND occurred_at = l.submitted_at AND occurred_at = l.verified_at
            AND (previous_list_id IS NULL OR EXISTS (
              SELECT FROM public.membership_import_lists prior
              WHERE prior.tenant_id = l.tenant_id AND prior.legal_entity_id = l.legal_entity_id
                AND prior.id = membership_import_receipts.previous_list_id
                AND prior.origin = l.origin AND prior.decision = 'rejected'
                AND prior.source_key IS NOT DISTINCT FROM l.source_key
                AND prior.sponsor_id IS NOT DISTINCT FROM l.sponsor_id
                AND prior.term_id IS NOT DISTINCT FROM l.term_id
                AND prior.contract_year_id IS NOT DISTINCT FROM l.contract_year_id
            )))
          OR (operation = 'decide' AND u.role = 'tenant_admin' AND a.capacity = 'decision'
            AND u.id = l.decided_by AND outcome = l.decision
            AND l.decided_digest = l.digest AND occurred_at = l.decided_at)
        )
    )
  );
--> statement-breakpoint
CREATE POLICY wp18_revision_read ON public.membership_prior_paid_list_revisions
  AS PERMISSIVE FOR SELECT TO PUBLIC USING (
    CURRENT_USER::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$'
    AND current_setting('app.current_actor_id', true) ~ '[^[:space:]]'
    AND tenant_id ~ '[^[:space:]]'
    AND tenant_id = current_setting('app.current_tenant_id', true)
    AND tenant_id = current_setting('app.current_access_tenant_id', true)
    AND EXISTS (
      SELECT FROM public.membership_import_lists l
      JOIN public."user" u ON u.tenant_id = l.tenant_id
        AND u.id = current_setting('app.current_actor_id', true)
        AND u.role = current_setting('app.current_actor_role', true)
      JOIN public.legal_entities e ON e.tenant_id = l.tenant_id
        AND e.id = l.legal_entity_id AND e.is_active
      WHERE l.tenant_id = membership_prior_paid_list_revisions.tenant_id
        AND l.legal_entity_id = membership_prior_paid_list_revisions.legal_entity_id
        AND l.id = membership_prior_paid_list_revisions.list_id
        AND l.origin = membership_prior_paid_list_revisions.origin
        AND l.digest = membership_prior_paid_list_revisions.digest
        AND l.canonicalization_version = 'wp18-v1-key1' AND l.template_version = '1'
        AND l.decision = 'approved' AND l.decided_digest = l.digest
        AND u.role IN ('staff', 'tenant_admin')
    )
  );
--> statement-breakpoint
CREATE POLICY wp18_revision_approve ON public.membership_prior_paid_list_revisions
  AS PERMISSIVE FOR INSERT TO PUBLIC WITH CHECK (
    CURRENT_USER::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$'
    AND current_setting('app.current_actor_id', true) ~ '[^[:space:]]'
    AND tenant_id ~ '[^[:space:]]'
    AND tenant_id = current_setting('app.current_tenant_id', true)
    AND tenant_id = current_setting('app.current_access_tenant_id', true)
    AND occurred_at BETWEEN transaction_timestamp() AND clock_timestamp()
    AND EXISTS (
      SELECT FROM public.membership_import_lists l
      JOIN public."user" u ON u.tenant_id = l.tenant_id
        AND u.id = current_setting('app.current_actor_id', true)
        AND u.role = current_setting('app.current_actor_role', true)
      JOIN public.legal_entities e ON e.tenant_id = l.tenant_id
        AND e.id = l.legal_entity_id AND e.is_active
      WHERE l.tenant_id = membership_prior_paid_list_revisions.tenant_id
        AND l.legal_entity_id = membership_prior_paid_list_revisions.legal_entity_id
        AND l.id = membership_prior_paid_list_revisions.list_id
        AND l.origin = membership_prior_paid_list_revisions.origin
        AND l.digest = membership_prior_paid_list_revisions.digest
        AND l.canonicalization_version = 'wp18-v1-key1' AND l.template_version = '1'
        AND l.decision = 'approved' AND l.decided_digest = l.digest
        AND u.role = 'tenant_admin' AND u.id = l.decided_by
        AND actor_user_id = u.id AND revision = 1 AND event_kind = 'approved'
        AND occurred_at = l.decided_at
        AND EXISTS (
          SELECT FROM public.membership_import_receipts r
          WHERE r.tenant_id = l.tenant_id AND r.legal_entity_id = l.legal_entity_id
            AND r.list_id = l.id AND r.origin = l.origin AND r.digest = l.digest
            AND r.actor_id = u.id AND r.operation = 'decide' AND r.outcome = 'approved'
            AND r.occurred_at = l.decided_at AND r.xmin = pg_current_xact_id()::xid
        )
    )
  );
--> statement-breakpoint
CREATE FUNCTION public.wp18_import_commit_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  submitting boolean := TG_OP = 'INSERT';
  request_fingerprint text;
  expected_actor text := CASE WHEN submitting THEN NEW.submitted_by ELSE NEW.decided_by END;
  effect text := CASE WHEN submitting THEN 'submitted' ELSE NEW.decision END;
BEGIN
  SELECT r.request_mac INTO request_fingerprint
  FROM public.membership_import_receipts r
  JOIN public.audit_log audit ON audit.id = r.id AND audit.tenant_id = r.tenant_id
    AND audit.actor_id = r.actor_id AND audit.entity_type = 'membership_import_list'
    AND audit.entity_id = r.list_id AND audit.action = 'member_import.' || effect
  WHERE r.tenant_id = NEW.tenant_id AND r.legal_entity_id = NEW.legal_entity_id
    AND r.list_id = NEW.id AND r.origin = NEW.origin AND r.digest = NEW.digest
    AND r.actor_id = expected_actor AND r.outcome = effect
    AND ((submitting AND r.operation = 'submit' AND r.operation_key = NEW.upload_key
          AND r.occurred_at = NEW.submitted_at)
      OR (NOT submitting AND r.operation = 'decide' AND r.occurred_at = NEW.decided_at));
  IF NOT FOUND THEN
    RAISE check_violation USING MESSAGE = 'WP-18 missing import evidence', CONSTRAINT = TG_NAME;
  END IF;

  -- WP-09 bounds and uniquely numbers positions under the same anchor and count.
  IF submitting AND NEW.upload_position = 1 AND NEW.upload_list_count <> (
    SELECT count(*) FROM public.membership_import_lists l
    JOIN public.membership_import_receipts r ON r.tenant_id = l.tenant_id
      AND r.list_id = l.id AND r.operation = 'submit' AND r.actor_id = NEW.submitted_by
      AND r.operation_key = NEW.upload_key AND r.request_mac = request_fingerprint
    WHERE l.tenant_id = NEW.tenant_id AND l.legal_entity_id = NEW.legal_entity_id
      AND l.upload_key = NEW.upload_key AND l.submitted_by = NEW.submitted_by
      AND l.upload_list_count = NEW.upload_list_count
  ) THEN
    RAISE check_violation USING MESSAGE = 'WP-18 incomplete upload', CONSTRAINT = TG_NAME;
  END IF;
  IF NOT submitting AND effect = 'approved' AND NOT EXISTS (
    SELECT FROM public.membership_prior_paid_list_revisions j
    WHERE j.tenant_id = NEW.tenant_id AND j.legal_entity_id = NEW.legal_entity_id
      AND j.list_id = NEW.id AND j.origin = NEW.origin AND j.digest = NEW.decided_digest
      AND j.revision = 1 AND j.event_kind = 'approved' AND j.actor_user_id = NEW.decided_by
      AND j.occurred_at = NEW.decided_at
  ) THEN
    RAISE check_violation USING MESSAGE = 'WP-18 missing approval', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.wp18_import_commit_guard() FROM PUBLIC;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER wp18_submit_complete AFTER INSERT ON public.membership_import_lists
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (CURRENT_USER::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
  EXECUTE FUNCTION public.wp18_import_commit_guard();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER wp18_decision_complete AFTER UPDATE OF decision ON public.membership_import_lists
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (CURRENT_USER::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
  EXECUTE FUNCTION public.wp18_import_commit_guard();
--> statement-breakpoint
DO $wp18_runtime$
DECLARE
  before_routine pg_catalog.pg_proc%ROWTYPE;
  after_routine pg_catalog.pg_proc%ROWTYPE;
  definition text;
  forced_old constant text := $anchor$    'pilot_role_binding', 'pilot_role_delegations', 'pilot_role_receipts', 'pilot_role_roster_approvals',
$anchor$;
  forced_new constant text := forced_old || $new$    'membership_import_assignments', 'sponsor_contract_years', 'membership_import_lists',
    'membership_import_rows', 'sponsor_contract_year_seats', 'membership_import_receipts',
    'membership_prior_paid_list_revisions',
$new$;
  grant_old constant text := $anchor$    'GRANT INSERT ON public.membership_cards TO %I',
$anchor$;
  grant_new constant text := grant_old || $new$
    'GRANT SELECT (id, tenant_id, legal_entity_id, staff_user_id, capacity, source_key, sponsor_id, valid_from, valid_until, revoked_at) ON public.membership_import_assignments TO %I',
    'GRANT SELECT (id, tenant_id, legal_entity_id, sponsor_id, term_id, agreement_key, starts_on, ends_before, signed_ceiling, current_limit) ON public.sponsor_contract_years TO %I',
    'GRANT SELECT, INSERT (id, tenant_id, legal_entity_id, origin, source_key, sponsor_id, term_id, contract_year_id, commercial_revision, upload_key, upload_position, upload_list_count, upload_fingerprint, template_version, canonicalization_version, digest, row_count, submitted_by, submitted_at, verified_by, verified_at), UPDATE (decision, decided_by, decided_at, decided_digest) ON public.membership_import_lists TO %I',
    'GRANT SELECT (id, tenant_id, legal_entity_id, list_id, contract_year_id, origin, source_row, email_alias_key, evidence_class, evidence_ref, source_paid_through, fulfillment_state, identity_released_at, member_user_id), INSERT (id, tenant_id, legal_entity_id, list_id, contract_year_id, origin, source_row, email_alias_key, evidence_class, evidence_ref, source_paid_through) ON public.membership_import_rows TO %I',
    'GRANT SELECT, INSERT (id, tenant_id, legal_entity_id, contract_year_id, import_row_id, slot, year_current_limit, reserved_at) ON public.sponsor_contract_year_seats TO %I',
    'GRANT SELECT, INSERT ON public.membership_import_receipts TO %I',
    'GRANT SELECT (tenant_id, legal_entity_id, list_id, origin, digest, revision, event_kind, actor_user_id, occurred_at), INSERT (tenant_id, legal_entity_id, list_id, origin, digest, revision, event_kind, actor_user_id, occurred_at) ON public.membership_prior_paid_list_revisions TO %I',
$new$;

BEGIN
  SELECT * INTO STRICT before_routine FROM pg_catalog.pg_proc
    WHERE oid = pg_catalog.to_regprocedure('public.interdomestik_apply_runtime_grants(name)');
  IF before_routine.proowner <> CURRENT_USER::pg_catalog.regrole
    OR before_routine.prokind <> 'f' OR before_routine.prosecdef
    OR before_routine.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, pg_temp']
    OR EXISTS (
      SELECT FROM pg_catalog.aclexplode(COALESCE(
        before_routine.proacl, pg_catalog.acldefault('f', before_routine.proowner)
      )) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
    ) OR EXISTS (
      SELECT FROM pg_catalog.pg_roles r
      WHERE (r.rolname IN ('anon', 'authenticated', 'service_role')
        OR r.rolname::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
        AND pg_catalog.has_function_privilege(r.oid, before_routine.oid, 'EXECUTE')
    ) THEN
    RAISE EXCEPTION 'Existing runtime provisioner posture rejected';
  END IF;
  definition := pg_catalog.pg_get_functiondef(before_routine.oid);
  -- Exact 0126 pg_get_functiondef from the predecessor SQL registry.
  IF pg_catalog.md5(definition) <> '79d88ebb7746262558a01fcd5c947f35'
    OR length(definition) - length(replace(definition, forced_old, '')) <> length(forced_old)
    OR length(definition) - length(replace(definition, grant_old, '')) <> length(grant_old) THEN
    RAISE EXCEPTION 'Runtime provisioner WP-18 preimage rejected';
  END IF;
  definition := replace(replace(definition, forced_old, forced_new), grant_old, grant_new);
  EXECUTE definition;
  SELECT * INTO STRICT after_routine FROM pg_catalog.pg_proc
    WHERE oid = pg_catalog.to_regprocedure('public.interdomestik_apply_runtime_grants(name)');
  IF ROW(after_routine.oid, after_routine.proowner, after_routine.proacl,
      after_routine.prosecdef, after_routine.proconfig)
    IS DISTINCT FROM ROW(before_routine.oid, before_routine.proowner, before_routine.proacl,
      before_routine.prosecdef, before_routine.proconfig) THEN
    RAISE EXCEPTION 'Runtime provisioner posture changed';
  END IF;
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'interdomestik_runtime_rls') THEN
    PERFORM public.interdomestik_apply_runtime_grants('interdomestik_runtime_rls');
  END IF;
END;
$wp18_runtime$;
