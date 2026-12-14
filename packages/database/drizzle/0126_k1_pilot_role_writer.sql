CREATE TABLE "pilot_role_binding" (
	"legacy_role_writers_closed" boolean PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"branch_id" text NOT NULL,
	CONSTRAINT "pilot_role_binding_closed_ck" CHECK ("pilot_role_binding"."legacy_role_writers_closed" IS TRUE)
);
--> statement-breakpoint
ALTER TABLE "pilot_role_binding" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pilot_role_delegations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"session_id" text NOT NULL,
	"purpose" text NOT NULL,
	"approval_ref" text NOT NULL,
	"issued_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "pilot_role_delegation_purpose_ck" CHECK ("pilot_role_delegations"."purpose" = 'pilot_role_management'),
	CONSTRAINT "pilot_role_delegation_window_ck" CHECK ("pilot_role_delegations"."expires_at" > "pilot_role_delegations"."issued_at" AND "pilot_role_delegations"."expires_at" <= "pilot_role_delegations"."issued_at" + interval '10 minutes'),
	CONSTRAINT "pilot_role_delegation_approval_ck" CHECK (length(btrim("pilot_role_delegations"."approval_ref")) > 0)
);
--> statement-breakpoint
ALTER TABLE "pilot_role_delegations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pilot_role_receipts" (
	"tenant_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"operation_key" uuid NOT NULL,
	"request_digest" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pilot_role_receipts_pk" PRIMARY KEY("tenant_id","actor_id","operation_key"),
	CONSTRAINT "pilot_role_receipt_digest_ck" CHECK ("pilot_role_receipts"."request_digest" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
ALTER TABLE "pilot_role_receipts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pilot_role_roster_approvals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"roster_id" text NOT NULL,
	"approval_ref" text NOT NULL,
	"tenant_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"user_id" text NOT NULL,
	"decision_digest" text NOT NULL,
	"consumed_at" timestamp with time zone,
	CONSTRAINT "pilot_role_roster_row_uq" UNIQUE("tenant_id","roster_id"),
	CONSTRAINT "pilot_role_roster_digest_ck" CHECK ("pilot_role_roster_approvals"."decision_digest" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "pilot_role_roster_approval_ck" CHECK (length(btrim("pilot_role_roster_approvals"."roster_id")) > 0 AND length(btrim("pilot_role_roster_approvals"."approval_ref")) > 0)
);
--> statement-breakpoint
ALTER TABLE "pilot_role_roster_approvals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pilot_role_binding" ADD CONSTRAINT "pilot_role_binding_branch_fk" FOREIGN KEY ("tenant_id","branch_id") REFERENCES "public"."branches"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pilot_role_roster_approvals" ADD CONSTRAINT "pilot_role_roster_branch_fk" FOREIGN KEY ("tenant_id","branch_id") REFERENCES "public"."branches"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
DO $roles$
DECLARE role_name name;
BEGIN
  FOREACH role_name IN ARRAY ARRAY[
    'interdomestik_k1_role_owner', 'interdomestik_k1_role_call',
    'interdomestik_k1_roster_call', 'interdomestik_k1_approval'
  ]::name[] LOOP
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOINHERIT NOBYPASSRLS', role_name);
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = role_name AND
      (rolcanlogin OR rolinherit OR rolbypassrls OR rolsuper OR rolcreaterole
       OR rolcreatedb OR rolreplication))
      OR EXISTS (SELECT FROM pg_auth_members WHERE member = role_name::regrole)
    THEN
      RAISE EXCEPTION 'K1 capability role posture rejected';
    END IF;
  END LOOP;
END;
$roles$;
--> statement-breakpoint
GRANT USAGE, CREATE ON SCHEMA public TO interdomestik_k1_role_owner;
GRANT USAGE ON SCHEMA public TO interdomestik_k1_role_call, interdomestik_k1_roster_call,
  interdomestik_k1_approval;

GRANT SELECT ON public.pilot_role_binding, public.pilot_role_delegations,
  public.pilot_role_receipts, public.pilot_role_roster_approvals TO interdomestik_k1_role_owner;
GRANT UPDATE (legacy_role_writers_closed) ON public.pilot_role_binding TO interdomestik_k1_role_owner;
GRANT UPDATE (revoked_at) ON public.pilot_role_delegations TO interdomestik_k1_role_owner;
GRANT UPDATE (consumed_at) ON public.pilot_role_roster_approvals TO interdomestik_k1_role_owner;
GRANT INSERT ON public.pilot_role_receipts TO interdomestik_k1_role_owner;
GRANT INSERT (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id, metadata)
  ON public.audit_log TO interdomestik_k1_role_owner;
GRANT SELECT (id, tenant_id, role, branch_id, tenant_classification_pending)
  ON public."user" TO interdomestik_k1_role_owner;
GRANT INSERT (id, tenant_id, branch_id, name, email, "emailVerified", role, "createdAt", "updatedAt"),
  UPDATE (role, branch_id, "updatedAt") ON public."user" TO interdomestik_k1_role_owner;
GRANT SELECT (id, tenant_id, user_id, role, branch_id), INSERT (id, tenant_id, user_id, role, branch_id),
  DELETE ON public.user_roles TO interdomestik_k1_role_owner;
GRANT SELECT (id, "userId", "expiresAt"), UPDATE ("expiresAt"), DELETE
  ON public."session" TO interdomestik_k1_role_owner;
GRANT SELECT (id, is_active), UPDATE (is_active) ON public.tenants TO interdomestik_k1_role_owner;
GRANT SELECT (tenant_id, id, is_active), UPDATE (is_active)
  ON public.branches TO interdomestik_k1_role_owner;
GRANT SELECT (tenant_id, id, is_active), UPDATE (is_active)
  ON public.legal_entities TO interdomestik_k1_role_owner;
GRANT SELECT (tenant_id, category, key, value), UPDATE (value)
  ON public.tenant_settings TO interdomestik_k1_role_owner;
GRANT SELECT (id, tenant_id, legal_entity_id, origin, contract_year_id, decision,
  digest, decided_digest, row_count), UPDATE (decision)
  ON public.membership_import_lists TO interdomestik_k1_role_owner;
GRANT SELECT (id, tenant_id, legal_entity_id, list_id, origin, contract_year_id,
  source_row, fulfillment_state, member_user_id, identity_released_at),
  UPDATE (member_user_id, member_verified_at)
  ON public.membership_import_rows TO interdomestik_k1_role_owner;
-- PostgreSQL checks the existing PUBLIC import policy's subquery privileges even when
-- K1's policy supplies admission. A restrictive policy below keeps assignment rows hidden.
GRANT SELECT (tenant_id, legal_entity_id, staff_user_id, capacity, source_key, sponsor_id,
  revoked_at, valid_from, valid_until) ON public.membership_import_assignments TO interdomestik_k1_role_owner;

GRANT SELECT, INSERT (id, tenant_id, actor_id, session_id, purpose, approval_ref, expires_at),
  UPDATE (revoked_at) ON public.pilot_role_delegations TO interdomestik_k1_approval;
GRANT SELECT, INSERT (id, roster_id, approval_ref, tenant_id, branch_id, user_id, decision_digest)
  ON public.pilot_role_roster_approvals TO interdomestik_k1_approval;
--> statement-breakpoint
CREATE POLICY k1_binding_owner_read ON public.pilot_role_binding FOR SELECT
  TO interdomestik_k1_role_owner USING (true);
CREATE POLICY k1_binding_owner_lock ON public.pilot_role_binding FOR UPDATE
  TO interdomestik_k1_role_owner USING (true) WITH CHECK (false);
CREATE POLICY k1_binding_release ON public.pilot_role_binding FOR INSERT TO CURRENT_USER WITH CHECK (true);
CREATE POLICY k1_binding_release_read ON public.pilot_role_binding FOR SELECT TO CURRENT_USER USING (true);

CREATE POLICY k1_delegation_read ON public.pilot_role_delegations FOR SELECT
  TO interdomestik_k1_role_owner, interdomestik_k1_approval USING (true);
CREATE POLICY k1_delegation_lock ON public.pilot_role_delegations FOR UPDATE
  TO interdomestik_k1_role_owner USING (true) WITH CHECK (false);
CREATE POLICY k1_delegation_issue ON public.pilot_role_delegations FOR INSERT
  TO interdomestik_k1_approval WITH CHECK (revoked_at IS NULL);
CREATE POLICY k1_delegation_revoke ON public.pilot_role_delegations FOR UPDATE
  TO interdomestik_k1_approval USING (revoked_at IS NULL) WITH CHECK (revoked_at IS NOT NULL);

CREATE POLICY k1_receipt_read ON public.pilot_role_receipts FOR SELECT
  TO interdomestik_k1_role_owner USING (true);
CREATE POLICY k1_receipt_append ON public.pilot_role_receipts FOR INSERT
  TO interdomestik_k1_role_owner WITH CHECK (true);
CREATE POLICY k1_role_audit_append ON public.audit_log FOR INSERT TO interdomestik_k1_role_owner
  WITH CHECK (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding) AND entity_type = 'user'
    AND action IN ('user.role_granted', 'user.role_revoked'));

CREATE POLICY k1_roster_read ON public.pilot_role_roster_approvals FOR SELECT
  TO interdomestik_k1_role_owner, interdomestik_k1_approval USING (true);
CREATE POLICY k1_roster_issue ON public.pilot_role_roster_approvals FOR INSERT
  TO interdomestik_k1_approval WITH CHECK (consumed_at IS NULL);
CREATE POLICY k1_roster_consume ON public.pilot_role_roster_approvals FOR UPDATE
  TO interdomestik_k1_role_owner USING (true) WITH CHECK (consumed_at IS NOT NULL);

CREATE POLICY k1_user_read ON public."user" FOR SELECT TO interdomestik_k1_role_owner USING (true);
CREATE POLICY k1_user_insert ON public."user" FOR INSERT TO interdomestik_k1_role_owner WITH CHECK (
  tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding) AND role = 'member'
);
CREATE POLICY k1_user_lock_and_write ON public."user" FOR UPDATE TO interdomestik_k1_role_owner
  USING (true) WITH CHECK (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding));
CREATE POLICY k1_grants_read ON public.user_roles FOR SELECT TO interdomestik_k1_role_owner USING (true);
CREATE POLICY k1_grants_insert ON public.user_roles FOR INSERT TO interdomestik_k1_role_owner
  WITH CHECK (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding));
CREATE POLICY k1_grants_delete ON public.user_roles FOR DELETE TO interdomestik_k1_role_owner
  USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding));

CREATE POLICY k1_session_read ON public."session" FOR SELECT
  TO interdomestik_k1_role_owner USING (true);
CREATE POLICY k1_session_lock ON public."session" FOR UPDATE
  TO interdomestik_k1_role_owner USING (true) WITH CHECK (false);
CREATE POLICY k1_session_delete ON public."session" FOR DELETE TO interdomestik_k1_role_owner USING (
  "userId" IN (SELECT u.id FROM public."user" u JOIN public.pilot_role_binding b USING (tenant_id))
);
CREATE POLICY k1_tenant_read ON public.tenants FOR SELECT TO interdomestik_k1_role_owner USING (true);
CREATE POLICY k1_tenant_lock ON public.tenants FOR UPDATE TO interdomestik_k1_role_owner
  USING (true) WITH CHECK (false);
CREATE POLICY k1_branch_read ON public.branches FOR SELECT TO interdomestik_k1_role_owner USING (true);
CREATE POLICY k1_branch_lock ON public.branches FOR UPDATE TO interdomestik_k1_role_owner
  USING (true) WITH CHECK (false);
CREATE POLICY k1_roster_entity_read ON public.legal_entities FOR SELECT TO interdomestik_k1_role_owner
  USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding));
CREATE POLICY k1_roster_entity_lock ON public.legal_entities FOR UPDATE TO interdomestik_k1_role_owner
  USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding)) WITH CHECK (false);
CREATE POLICY k1_new_sales_read ON public.tenant_settings FOR SELECT TO interdomestik_k1_role_owner
  USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding)
    AND category = 'pilot' AND key = 'new_sales');
CREATE POLICY k1_new_sales_lock ON public.tenant_settings FOR UPDATE TO interdomestik_k1_role_owner
  USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding)
    AND category = 'pilot' AND key = 'new_sales') WITH CHECK (false);
CREATE POLICY k1_import_list_read ON public.membership_import_lists FOR SELECT TO interdomestik_k1_role_owner
  USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding));
CREATE POLICY k1_import_list_lock ON public.membership_import_lists FOR UPDATE TO interdomestik_k1_role_owner
  USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding)) WITH CHECK (false);
CREATE POLICY k1_import_row_read ON public.membership_import_rows FOR SELECT TO interdomestik_k1_role_owner
  USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding));
CREATE POLICY k1_import_row_bind ON public.membership_import_rows FOR UPDATE TO interdomestik_k1_role_owner
  USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding)
    AND fulfillment_state = 'pending' AND member_user_id IS NULL AND identity_released_at IS NULL)
  WITH CHECK (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding)
    AND fulfillment_state = 'pending' AND member_user_id IS NOT NULL AND identity_released_at IS NULL);
CREATE POLICY k1_import_assignment_hidden ON public.membership_import_assignments AS RESTRICTIVE
  FOR SELECT TO interdomestik_k1_role_owner USING (false);
--> statement-breakpoint
CREATE FUNCTION public.k1_role_needs_branch(role_code text) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog
AS $$ SELECT role_code IN ('agent', 'staff', 'branch_manager') $$;
--> statement-breakpoint
CREATE FUNCTION public.k1_role_allowed(role_code text) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog
AS $$ SELECT role_code IN ('member', 'agent', 'staff', 'branch_manager', 'tenant_admin') $$;
--> statement-breakpoint
-- Activation is an owner operation under an exclusive writer fence. Lock before the scan
-- so the transaction that records the exact tenant and branch also proves both role stores.
CREATE FUNCTION public.k1_activate_role_binding() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog SET row_security = off
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'K1 binding is permanent; use a reviewed forward migration' USING ERRCODE = 'PK101';
  END IF;
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'K1 activation requires a fresh READ COMMITTED scan' USING ERRCODE = 'PK102';
  END IF;
  LOCK TABLE public.tenants, public.branches, public.tenant_settings, public."user", public.user_roles
    IN SHARE ROW EXCLUSIVE MODE;
  IF NOT EXISTS (SELECT FROM public.tenants WHERE id = NEW.tenant_id AND is_active)
    OR NOT EXISTS (SELECT FROM public.branches WHERE tenant_id = NEW.tenant_id
                   AND id = NEW.branch_id AND is_active)
    OR EXISTS (SELECT FROM public.branches WHERE tenant_id = NEW.tenant_id
               AND id <> NEW.branch_id AND is_active)
    OR EXISTS (SELECT FROM public.tenant_settings WHERE tenant_id = NEW.tenant_id
                AND category = 'branches' AND key = 'multi_branch' AND value->'enabled' = 'true'::jsonb)
    OR EXISTS (SELECT FROM public."user" u WHERE u.tenant_id = NEW.tenant_id AND
                (NOT public.k1_role_allowed(u.role) OR u.tenant_classification_pending
                OR (u.branch_id IS NOT NULL AND u.branch_id <> NEW.branch_id)
                OR (public.k1_role_needs_branch(u.role) AND u.branch_id IS NULL)))
    OR EXISTS (
      SELECT FROM public.user_roles g LEFT JOIN public."user" u ON u.id = g.user_id
      WHERE (g.tenant_id = NEW.tenant_id OR u.tenant_id = NEW.tenant_id OR g.branch_id = NEW.branch_id)
        AND (g.tenant_id <> NEW.tenant_id OR u.tenant_id IS DISTINCT FROM NEW.tenant_id
          OR NOT public.k1_role_allowed(g.role)
          OR (public.k1_role_needs_branch(g.role) AND
              (g.branch_id IS DISTINCT FROM NEW.branch_id OR u.branch_id IS DISTINCT FROM g.branch_id))
          OR (NOT public.k1_role_needs_branch(g.role) AND g.branch_id IS NOT NULL))
    )
    OR EXISTS (
      SELECT FROM public.user_roles WHERE tenant_id = NEW.tenant_id
      GROUP BY user_id, role, branch_id HAVING count(*) > 1
    )
  THEN
    RAISE EXCEPTION 'K1 activation scan refused the binding' USING ERRCODE = 'PK102';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER k1_binding_activate BEFORE INSERT OR UPDATE OR DELETE ON public.pilot_role_binding
  FOR EACH ROW EXECUTE FUNCTION public.k1_activate_role_binding();
CREATE TRIGGER k1_binding_no_truncate BEFORE TRUNCATE ON public.pilot_role_binding
  FOR EACH STATEMENT EXECUTE FUNCTION public.k1_activate_role_binding();
--> statement-breakpoint
-- The legacy/owner selection is evaluated by each trigger's WHEN clause in the
-- original SQL caller, before SECURITY DEFINER changes the identity of this function.
CREATE FUNCTION public.k1_role_store_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog SET row_security = on
AS $$
DECLARE
  binding record;
  old_tenant text;
  new_tenant text;
  old_user text;
  new_user text;
  old_branch text;
  new_branch text;
  new_role text;
BEGIN
  SELECT tenant_id, branch_id INTO binding FROM public.pilot_role_binding
    WHERE legacy_role_writers_closed;
  IF NOT FOUND THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'K1 pilot role store is closed' USING ERRCODE = 'PK101';
  END IF;

  IF TG_OP <> 'INSERT' THEN
    old_tenant := OLD.tenant_id;
    IF TG_TABLE_NAME IN ('user', 'user_roles') THEN old_branch := OLD.branch_id; END IF;
    IF TG_TABLE_NAME = 'user_roles' THEN old_user := OLD.user_id; END IF;
    IF TG_TABLE_NAME = 'tenant_settings' THEN
      IF (OLD.category, OLD.key) <> ('branches', 'multi_branch') THEN old_tenant := NULL; END IF;
    END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    new_tenant := NEW.tenant_id;
    IF TG_TABLE_NAME IN ('user', 'user_roles') THEN
      new_branch := NEW.branch_id;
      new_role := NEW.role;
    END IF;
    IF TG_TABLE_NAME = 'user_roles' THEN new_user := NEW.user_id; END IF;
    IF TG_TABLE_NAME = 'tenant_settings' THEN
      IF (NEW.category, NEW.key) <> ('branches', 'multi_branch') THEN new_tenant := NULL; END IF;
    END IF;
  END IF;

  IF binding.tenant_id IN (old_tenant, new_tenant) OR binding.branch_id IN (old_branch, new_branch)
    OR EXISTS (SELECT FROM public."user" WHERE tenant_id = binding.tenant_id AND id IN (old_user, new_user))
  THEN
    IF TG_NARGS = 0 OR TG_TABLE_NAME NOT IN ('user', 'user_roles') OR
      (TG_TABLE_NAME = 'user' AND TG_OP = 'DELETE') THEN
      RAISE EXCEPTION 'K1 pilot role store is closed' USING ERRCODE = 'PK101';
    END IF;
    IF TG_OP <> 'DELETE' AND (
      new_tenant <> binding.tenant_id OR public.k1_role_allowed(new_role) IS NOT TRUE
      OR (new_branch IS NOT NULL AND new_branch <> binding.branch_id)
      OR (public.k1_role_needs_branch(new_role) AND new_branch IS NULL)
    ) THEN
      RAISE EXCEPTION 'K1 pilot role or branch refused' USING ERRCODE = 'PK103';
    END IF;
    IF TG_TABLE_NAME = 'user_roles' AND TG_OP <> 'DELETE' AND (
      (NOT public.k1_role_needs_branch(new_role) AND new_branch IS NOT NULL)
      OR NOT EXISTS (SELECT FROM public."user" WHERE (tenant_id, id) = (new_tenant, new_user)
                     AND (new_branch IS NULL OR branch_id = new_branch))
    ) THEN
      RAISE EXCEPTION 'K1 grant authority mismatch' USING ERRCODE = 'PK103';
    END IF;
    IF TG_TABLE_NAME = 'user' AND TG_OP <> 'DELETE' AND EXISTS (
      SELECT FROM public.user_roles WHERE (tenant_id, user_id) = (new_tenant, NEW.id)
        AND branch_id IS NOT NULL AND branch_id IS DISTINCT FROM new_branch
    ) THEN
      RAISE EXCEPTION 'K1 primary branch conflicts with grants' USING ERRCODE = 'PK103';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER k1_user_legacy_close BEFORE INSERT OR DELETE OR
  UPDATE OF id, tenant_id, role, branch_id, tenant_classification_pending ON public."user"
  FOR EACH ROW WHEN (CURRENT_USER <> 'interdomestik_k1_role_owner')
  EXECUTE FUNCTION public.k1_role_store_guard();
CREATE TRIGGER k1_user_owner_guard BEFORE INSERT OR DELETE OR
  UPDATE OF id, tenant_id, role, branch_id, tenant_classification_pending ON public."user"
  FOR EACH ROW WHEN (CURRENT_USER = 'interdomestik_k1_role_owner')
  EXECUTE FUNCTION public.k1_role_store_guard('owner');
CREATE TRIGGER k1_grants_legacy_close BEFORE INSERT OR UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW WHEN (CURRENT_USER <> 'interdomestik_k1_role_owner')
  EXECUTE FUNCTION public.k1_role_store_guard();
CREATE TRIGGER k1_grants_owner_guard BEFORE INSERT OR UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW WHEN (CURRENT_USER = 'interdomestik_k1_role_owner')
  EXECUTE FUNCTION public.k1_role_store_guard('owner');
CREATE TRIGGER k1_branch_topology_close BEFORE INSERT OR DELETE OR
  UPDATE OF id, tenant_id, is_active ON public.branches
  FOR EACH ROW EXECUTE FUNCTION public.k1_role_store_guard();
CREATE TRIGGER k1_multi_branch_close BEFORE INSERT OR UPDATE OR DELETE ON public.tenant_settings
  FOR EACH ROW EXECUTE FUNCTION public.k1_role_store_guard();

CREATE TRIGGER k1_user_no_truncate BEFORE TRUNCATE ON public."user"
  FOR EACH STATEMENT EXECUTE FUNCTION public.k1_role_store_guard();
CREATE TRIGGER k1_grants_no_truncate BEFORE TRUNCATE ON public.user_roles
  FOR EACH STATEMENT EXECUTE FUNCTION public.k1_role_store_guard();
CREATE TRIGGER k1_branch_no_truncate BEFORE TRUNCATE ON public.branches
  FOR EACH STATEMENT EXECUTE FUNCTION public.k1_role_store_guard();
CREATE TRIGGER k1_settings_no_truncate BEFORE TRUNCATE ON public.tenant_settings
  FOR EACH STATEMENT EXECUTE FUNCTION public.k1_role_store_guard();
--> statement-breakpoint
CREATE FUNCTION public.k1_delegation_times() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.issued_at := clock_timestamp();
    NEW.revoked_at := NULL;
  ELSIF OLD.revoked_at IS NULL THEN
    NEW.revoked_at := clock_timestamp();
  ELSE
    RAISE EXCEPTION 'K1 delegation was already revoked' USING ERRCODE = 'PK103';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER k1_delegation_times BEFORE INSERT OR UPDATE ON public.pilot_role_delegations
  FOR EACH ROW EXECUTE FUNCTION public.k1_delegation_times();
--> statement-breakpoint
ALTER TABLE public.pilot_role_binding ENABLE ALWAYS TRIGGER k1_binding_activate;
ALTER TABLE public.pilot_role_binding ENABLE ALWAYS TRIGGER k1_binding_no_truncate;
ALTER TABLE public."user" ENABLE ALWAYS TRIGGER k1_user_legacy_close;
ALTER TABLE public."user" ENABLE ALWAYS TRIGGER k1_user_owner_guard;
ALTER TABLE public."user" ENABLE ALWAYS TRIGGER k1_user_no_truncate;
ALTER TABLE public.user_roles ENABLE ALWAYS TRIGGER k1_grants_legacy_close;
ALTER TABLE public.user_roles ENABLE ALWAYS TRIGGER k1_grants_owner_guard;
ALTER TABLE public.user_roles ENABLE ALWAYS TRIGGER k1_grants_no_truncate;
ALTER TABLE public.branches ENABLE ALWAYS TRIGGER k1_branch_topology_close;
ALTER TABLE public.branches ENABLE ALWAYS TRIGGER k1_branch_no_truncate;
ALTER TABLE public.tenant_settings ENABLE ALWAYS TRIGGER k1_multi_branch_close;
ALTER TABLE public.tenant_settings ENABLE ALWAYS TRIGGER k1_settings_no_truncate;
ALTER TABLE public.pilot_role_delegations ENABLE ALWAYS TRIGGER k1_delegation_times;
--> statement-breakpoint
CREATE FUNCTION public.k1_live_role_actor(actor_id text, session_id text, pilot_tenant text)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE actor_role text;
DECLARE actor_tenant text;
DECLARE expires_at timestamp;
BEGIN
  SELECT role, tenant_id INTO actor_role, actor_tenant FROM public."user"
    WHERE id = actor_id AND NOT tenant_classification_pending FOR SHARE;
  IF NOT FOUND OR NOT (actor_role = 'super_admin' OR
      (actor_role = 'tenant_admin' AND actor_tenant = pilot_tenant)) THEN
    RAISE EXCEPTION 'K1 actor not authorized' USING ERRCODE = 'PK103';
  END IF;
  SELECT s."expiresAt" INTO expires_at FROM public."session" s
    WHERE s.id = session_id AND s."userId" = actor_id FOR SHARE;
  IF NOT FOUND OR expires_at <= clock_timestamp() AT TIME ZONE 'UTC' THEN
    RAISE EXCEPTION 'K1 live session required' USING ERRCODE = 'PK103';
  END IF;
  RETURN actor_role;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.k1_role_request_digest(
  target_id text, operation text, role_code text, branch_id text, delegation_id uuid
) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog
AS $$
  SELECT encode(sha256(convert_to(
    jsonb_build_array(target_id, operation, role_code, branch_id, delegation_id)::text, 'UTF8'
  )), 'hex')
$$;
--> statement-breakpoint
CREATE FUNCTION public.k1_pilot_role_receipt(
  pilot_tenant text, actor_id text, session_id text, op_key uuid,
  target_id text, operation text, role_code text, requested_branch text, delegation_id uuid
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog SET row_security = on SET lock_timeout = '2s'
AS $$
DECLARE saved_digest text;
BEGIN
  IF delegation_id IS NOT NULL THEN
    SELECT d.tenant_id INTO pilot_tenant FROM public.pilot_role_delegations d
      WHERE (d.id, d.actor_id, d.session_id, d.purpose) =
        (delegation_id, k1_pilot_role_receipt.actor_id, k1_pilot_role_receipt.session_id, 'pilot_role_management')
        AND d.revoked_at IS NULL AND clock_timestamp() >= d.issued_at AND clock_timestamp() < d.expires_at;
    IF NOT FOUND THEN RAISE EXCEPTION 'K1 live delegation required' USING ERRCODE = 'PK103'; END IF;
  END IF;
  IF NOT EXISTS (
    SELECT FROM public.pilot_role_binding b JOIN public.tenants t ON t.id = b.tenant_id
    JOIN public."user" u ON u.id = k1_pilot_role_receipt.actor_id
    JOIN public."session" s ON s."userId" = u.id AND s.id = session_id
    WHERE b.tenant_id = pilot_tenant AND t.is_active AND NOT u.tenant_classification_pending
      AND ((u.role = 'super_admin' AND delegation_id IS NOT NULL)
        OR (u.role = 'tenant_admin' AND u.tenant_id = b.tenant_id AND delegation_id IS NULL))
      AND s."expiresAt" > clock_timestamp() AT TIME ZONE 'UTC'
  ) THEN RAISE EXCEPTION 'K1 receipt authority refused' USING ERRCODE = 'PK103'; END IF;
  SELECT r.request_digest INTO saved_digest FROM public.pilot_role_receipts r
    WHERE (r.tenant_id, r.actor_id, r.operation_key) = (pilot_tenant, k1_pilot_role_receipt.actor_id, op_key);
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF saved_digest <> public.k1_role_request_digest(target_id, operation, role_code, requested_branch, delegation_id) THEN
    RAISE EXCEPTION 'K1 operation key names a different request' USING ERRCODE = 'PK105';
  END IF;
  RETURN true;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.k1_pilot_role_mutation(
  pilot_tenant text, actor_id text, session_id text, op_key uuid,
  target_id text, operation text, role_code text, requested_branch text, delegation_id uuid
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog SET row_security = on SET lock_timeout = '2s'
AS $$
DECLARE
  pilot_branch text;
  live_role text;
  target_role text;
  target_branch text;
  primary_match boolean;
  explicit_id text;
  previous_assignment_branch text;
  next_role text;
  next_branch text;
  branch_grant boolean;
  request_hash text;
  affected integer;
BEGIN
  IF actor_id IS NULL OR target_id IS NULL OR actor_id = target_id OR op_key IS NULL
    OR operation IS NULL OR operation NOT IN ('grant', 'revoke') THEN
    RAISE EXCEPTION 'K1 invalid role request' USING ERRCODE = 'PK103';
  END IF;
  -- Discover the operating tenant first. The authoritative delegation check takes
  -- its lock below, after the binding, tenant, user and session locks.
  IF delegation_id IS NOT NULL THEN
    SELECT d.tenant_id INTO pilot_tenant FROM public.pilot_role_delegations d
      WHERE (d.id, d.actor_id, d.session_id, d.purpose) =
        (delegation_id, k1_pilot_role_mutation.actor_id, k1_pilot_role_mutation.session_id, 'pilot_role_management');
    IF NOT FOUND THEN RAISE EXCEPTION 'K1 delegation refused' USING ERRCODE = 'PK103'; END IF;
  END IF;
  SELECT b.branch_id INTO pilot_branch FROM public.pilot_role_binding b
    WHERE b.tenant_id = pilot_tenant AND b.legacy_role_writers_closed FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'K1 pilot writer is closed' USING ERRCODE = 'PK104';
  END IF;
  PERFORM FROM public.tenants WHERE id = pilot_tenant AND is_active FOR SHARE;
  IF NOT FOUND OR (public.k1_role_needs_branch(role_code) AND requested_branch IS DISTINCT FROM pilot_branch)
    OR (NOT public.k1_role_needs_branch(role_code) AND requested_branch IS NOT NULL) THEN
    RAISE EXCEPTION 'K1 tenant or branch refused' USING ERRCODE = 'PK103';
  END IF;

  -- Lock only the target for update. Acquire the two user locks in ascending ID order.
  IF actor_id COLLATE "C" < target_id COLLATE "C" THEN
    PERFORM FROM public."user" WHERE id = actor_id FOR SHARE;
  END IF;
  SELECT u.role, u.branch_id INTO target_role, target_branch FROM public."user" u
    WHERE (u.tenant_id, u.id) = (pilot_tenant, target_id) AND NOT u.tenant_classification_pending
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'K1 target refused' USING ERRCODE = 'PK103'; END IF;
  live_role := public.k1_live_role_actor(actor_id, session_id, pilot_tenant);
  IF public.k1_role_allowed(role_code) IS NOT TRUE THEN
    RAISE EXCEPTION 'K1 invalid role request' USING ERRCODE = 'PK103';
  END IF;

  IF live_role = 'super_admin' THEN
    PERFORM FROM public.pilot_role_delegations d
      WHERE (d.id, d.tenant_id, d.actor_id, d.session_id, d.purpose) =
            (delegation_id, pilot_tenant, k1_pilot_role_mutation.actor_id,
             k1_pilot_role_mutation.session_id, 'pilot_role_management')
      FOR SHARE;
    IF NOT FOUND OR NOT EXISTS (SELECT FROM public.pilot_role_delegations d
       WHERE d.id = delegation_id AND d.revoked_at IS NULL
         AND clock_timestamp() >= d.issued_at AND clock_timestamp() < d.expires_at) THEN
      RAISE EXCEPTION 'K1 live delegation required' USING ERRCODE = 'PK103';
    END IF;
  END IF;
  IF public.k1_pilot_role_receipt(
    pilot_tenant, actor_id, session_id, op_key, target_id, operation, role_code, requested_branch, delegation_id
  ) IS TRUE THEN RETURN true; END IF;
  IF live_role = 'tenant_admin' AND (role_code IN ('tenant_admin', 'branch_manager')
    OR target_role IN ('tenant_admin', 'branch_manager')
    OR EXISTS (SELECT FROM public.user_roles g WHERE (g.tenant_id, g.user_id) = (pilot_tenant, target_id)
               AND g.role IN ('tenant_admin', 'branch_manager'))) THEN
    RAISE EXCEPTION 'K1 protected role or target' USING ERRCODE = 'PK103';
  END IF;
  PERFORM FROM public.branches WHERE (tenant_id, id) = (pilot_tenant, pilot_branch) AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'K1 branch inactive' USING ERRCODE = 'PK103'; END IF;

  -- The receipt arbitrates duplicate keys even when the requests name different targets.
  request_hash := public.k1_role_request_digest(target_id, operation, role_code, requested_branch, delegation_id);
  INSERT INTO public.pilot_role_receipts (tenant_id, actor_id, operation_key, request_digest)
    VALUES (pilot_tenant, actor_id, op_key, request_hash) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    RETURN public.k1_pilot_role_receipt(
      pilot_tenant, actor_id, session_id, op_key, target_id, operation, role_code, requested_branch, delegation_id
    );
  END IF;
  -- A uniqueness wait can outlive the session or delegation, even though both rows are locked.
  PERFORM public.k1_live_role_actor(actor_id, session_id, pilot_tenant);
  IF live_role = 'super_admin' AND NOT EXISTS (SELECT FROM public.pilot_role_delegations d
    WHERE d.id = delegation_id AND d.expires_at > clock_timestamp()) THEN
    RAISE EXCEPTION 'K1 delegation expired while waiting' USING ERRCODE = 'PK103';
  END IF;

  primary_match := target_role = role_code AND
    (NOT public.k1_role_needs_branch(role_code) OR target_branch IS NOT DISTINCT FROM requested_branch);
  SELECT g.id INTO explicit_id FROM public.user_roles g
    WHERE (g.tenant_id, g.user_id, g.role) = (pilot_tenant, target_id, role_code)
      AND g.branch_id IS NOT DISTINCT FROM requested_branch;
  IF operation = 'grant' AND primary_match AND explicit_id IS NOT NULL THEN RETURN true; END IF;
  IF operation = 'revoke' AND ((NOT primary_match AND explicit_id IS NULL)
    OR (role_code = 'member' AND primary_match)) THEN
    RAISE EXCEPTION 'K1 assignment absent or base membership protected' USING ERRCODE = 'PK103';
  END IF;

  INSERT INTO public.audit_log (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (gen_random_uuid()::text, pilot_tenant, actor_id, live_role,
    CASE WHEN operation = 'grant' THEN 'user.role_granted' ELSE 'user.role_revoked' END,
    'user', target_id, jsonb_build_object('role', role_code, 'branchId', requested_branch, 'operationKey', op_key));

  IF operation = 'grant' THEN
    IF NOT primary_match THEN
      -- Preserve the locked primary as an assignment before replacing it.
      previous_assignment_branch := CASE WHEN public.k1_role_needs_branch(target_role) THEN target_branch END;
      INSERT INTO public.user_roles (id, tenant_id, user_id, role, branch_id)
        SELECT gen_random_uuid()::text, pilot_tenant, target_id, target_role, previous_assignment_branch
        WHERE NOT EXISTS (SELECT FROM public.user_roles g
          WHERE (g.tenant_id, g.user_id, g.role) = (pilot_tenant, target_id, target_role)
            AND g.branch_id IS NOT DISTINCT FROM previous_assignment_branch);

      next_branch := requested_branch;
      -- A retained branch-scoped assignment still requires the bound branch on the user.
      IF next_branch IS NULL AND EXISTS (SELECT FROM public.user_roles g
        WHERE (g.tenant_id, g.user_id, g.branch_id) = (pilot_tenant, target_id, pilot_branch)) THEN
        next_branch := pilot_branch;
      END IF;
      UPDATE public."user" SET role = role_code, branch_id = next_branch, "updatedAt" = clock_timestamp() AT TIME ZONE 'UTC'
        WHERE (tenant_id, id, role) = (pilot_tenant, target_id, target_role)
          AND branch_id IS NOT DISTINCT FROM target_branch;
      IF NOT FOUND THEN RAISE EXCEPTION 'K1 primary assignment conflict' USING ERRCODE = 'PK105'; END IF;
    END IF;
    IF explicit_id IS NULL THEN
      INSERT INTO public.user_roles (id, tenant_id, user_id, role, branch_id)
        VALUES (gen_random_uuid()::text, pilot_tenant, target_id, role_code, requested_branch);
    END IF;
    IF NOT primary_match THEN
      DELETE FROM public."session" WHERE "userId" = target_id;
    END IF;
    RETURN true;
  END IF;

  IF explicit_id IS NOT NULL THEN
    DELETE FROM public.user_roles WHERE (tenant_id, user_id, id) = (pilot_tenant, target_id, explicit_id);
    IF NOT FOUND THEN RAISE EXCEPTION 'K1 role disappeared' USING ERRCODE = 'PK105'; END IF;
  END IF;
  IF primary_match THEN
    -- Base membership is the fallback when no other assignment remains.
    SELECT count(*)::int, min(g.role), min(g.branch_id) INTO affected, next_role, next_branch
      FROM public.user_roles g WHERE (g.tenant_id, g.user_id) = (pilot_tenant, target_id)
        AND g.role <> 'member';
    IF affected > 1 THEN RAISE EXCEPTION 'K1 fallback ambiguous' USING ERRCODE = 'PK105'; END IF;
    next_role := coalesce(next_role, 'member');
  ELSE
    next_role := target_role;
    IF public.k1_role_needs_branch(next_role) THEN next_branch := target_branch; END IF;
  END IF;
  SELECT EXISTS (SELECT FROM public.user_roles g
    WHERE (g.tenant_id, g.user_id, g.branch_id) = (pilot_tenant, target_id, pilot_branch)) INTO branch_grant;
  IF branch_grant THEN next_branch := pilot_branch; END IF;
  -- A tenant-wide revoke does not clear a member's existing branch attribution.
  IF NOT public.k1_role_needs_branch(role_code) AND NOT primary_match THEN next_branch := target_branch; END IF;

  IF (target_role, target_branch) IS DISTINCT FROM (next_role, next_branch) THEN
    UPDATE public."user" SET role = next_role, branch_id = next_branch, "updatedAt" = clock_timestamp() AT TIME ZONE 'UTC'
      WHERE (tenant_id, id, role) = (pilot_tenant, target_id, target_role)
        AND branch_id IS NOT DISTINCT FROM target_branch;
    IF NOT FOUND THEN RAISE EXCEPTION 'K1 primary assignment conflict' USING ERRCODE = 'PK105'; END IF;
  END IF;
  DELETE FROM public."session" WHERE "userId" = target_id;
  RETURN true;
END;
$$;
--> statement-breakpoint
-- Run as the existing migration principal. A non-bypassing principal sees no
-- rows through WP-07's forced RLS and returns false, leaving the approval unspent.
CREATE FUNCTION public.k1_prior_paid_roster_approved(
  list_tenant text, list_entity text, list_id text, list_origin text, list_digest text
) RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog SET row_security = on
AS $$
  SELECT COALESCE((SELECT j.event_kind = 'approved'
    FROM public.membership_prior_paid_list_revisions j
    WHERE (j.tenant_id, j.legal_entity_id, j.list_id, j.origin, j.digest) = ($1, $2, $3, $4, $5)
    ORDER BY j.revision DESC LIMIT 1), false);
$$;
--> statement-breakpoint
CREATE FUNCTION public.k1_provision_roster_member(
  pilot_tenant text, roster_id text, approval_id uuid, target_id text, member_name text, member_email text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog SET row_security = on SET lock_timeout = '2s'
AS $$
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

  -- The revision foreign key takes a key-share lock on the list. Lock the list first,
  -- then read the journal with a fresh Read Committed snapshot after any wait.
  SELECT l.id, l.legal_entity_id, l.origin, l.contract_year_id, l.decided_digest, l.row_count
    INTO approved_list FROM public.membership_import_lists l
    WHERE l.tenant_id = pilot_tenant AND l.decision = 'approved' AND l.decided_digest = l.digest
      AND l.id = (SELECT r.list_id FROM public.membership_import_rows r
                  WHERE (r.tenant_id, r.id) = (pilot_tenant, roster_id))
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'K1 approved roster list required' USING ERRCODE = 'PK103'; END IF;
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
      (approval_id, pilot_tenant, pilot_branch, k1_provision_roster_member.roster_id, target_id, decision_hash)
      AND consumed_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'K1 roster approval absent, mismatched or consumed' USING ERRCODE = 'PK103'; END IF;
  INSERT INTO public."user" (id, tenant_id, branch_id, name, email, "emailVerified", role, "createdAt", "updatedAt")
    VALUES (target_id, pilot_tenant, pilot_branch, member_name, member_email, false, 'member',
      clock_timestamp() AT TIME ZONE 'UTC', clock_timestamp() AT TIME ZONE 'UTC');
  UPDATE public.membership_import_rows r SET member_user_id = target_id, member_verified_at = clock_timestamp()
    WHERE (r.tenant_id, r.id) = (pilot_tenant, k1_provision_roster_member.roster_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'K1 roster row refused' USING ERRCODE = 'PK103'; END IF;
  RETURN target_id;
END;
$$;
--> statement-breakpoint
DO $ownership$
DECLARE
  owner_role constant regrole := 'interdomestik_k1_role_owner'::regrole;
  routine regprocedure;
  granted_role name;
  temporary_set boolean := NOT pg_has_role(CURRENT_USER, owner_role, 'SET');
BEGIN
  IF EXISTS (SELECT FROM pg_auth_members m WHERE m.roleid = owner_role
    AND (m.set_option OR m.inherit_option) AND m.member <> CURRENT_USER::regrole) THEN
    RAISE EXCEPTION 'K1 command owner has a privileged member';
  END IF;
  IF temporary_set THEN GRANT interdomestik_k1_role_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE; END IF;
  FOREACH routine IN ARRAY ARRAY[
    'public.k1_activate_role_binding()'::regprocedure,
    'public.k1_delegation_times()'::regprocedure,
    'public.k1_role_allowed(text)'::regprocedure,
    'public.k1_role_needs_branch(text)'::regprocedure,
    'public.k1_role_store_guard()'::regprocedure,
    'public.k1_live_role_actor(text,text,text)'::regprocedure,
    'public.k1_role_request_digest(text,text,text,text,uuid)'::regprocedure,
    'public.k1_pilot_role_receipt(text,text,text,uuid,text,text,text,text,uuid)'::regprocedure,
    'public.k1_pilot_role_mutation(text,text,text,uuid,text,text,text,text,uuid)'::regprocedure,
    'public.k1_prior_paid_roster_approved(text,text,text,text,text)'::regprocedure,
    'public.k1_provision_roster_member(text,text,uuid,text,text,text)'::regprocedure
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', routine);
    FOR granted_role IN SELECT DISTINCT r.rolname FROM pg_proc p
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      JOIN pg_roles r ON r.oid = a.grantee WHERE p.oid = routine AND a.grantee <> p.proowner
    LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', routine, granted_role);
    END LOOP;
    IF routine = 'public.k1_pilot_role_mutation(text,text,text,uuid,text,text,text,text,uuid)'::regprocedure
      OR routine = 'public.k1_pilot_role_receipt(text,text,text,uuid,text,text,text,text,uuid)'::regprocedure THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO interdomestik_k1_role_call', routine);
    ELSIF routine = 'public.k1_provision_roster_member(text,text,uuid,text,text,text)'::regprocedure THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO interdomestik_k1_roster_call', routine);
    END IF;
    IF routine IN (
      'public.k1_role_store_guard()'::regprocedure,
      'public.k1_pilot_role_mutation(text,text,text,uuid,text,text,text,text,uuid)'::regprocedure,
      'public.k1_pilot_role_receipt(text,text,text,uuid,text,text,text,text,uuid)'::regprocedure,
      'public.k1_provision_roster_member(text,text,uuid,text,text,text)'::regprocedure
    ) THEN
      EXECUTE format('ALTER FUNCTION %s OWNER TO %s', routine, owner_role);
    END IF;
  END LOOP;
  GRANT EXECUTE ON FUNCTION public.k1_role_allowed(text), public.k1_role_needs_branch(text),
    public.k1_live_role_actor(text,text,text), public.k1_role_request_digest(text,text,text,text,uuid),
    public.k1_prior_paid_roster_approved(text,text,text,text,text)
    TO interdomestik_k1_role_owner;
  IF temporary_set THEN REVOKE interdomestik_k1_role_owner FROM CURRENT_USER GRANTED BY CURRENT_USER; END IF;
END;
$ownership$;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA public FROM interdomestik_k1_role_owner;
--> statement-breakpoint
-- Reprovisioning retains predecessor ACLs on both role stores, but protects K1 relations on
-- any generic runtime login. The provisioner's own ACL, OID and security mode are unchanged.
DO $runtime$
DECLARE
  routine constant regprocedure := 'public.interdomestik_apply_runtime_grants(name)'::regprocedure;
  source text;
  anchor constant text := '    ''membership_sale_kinds'', ''membership_payments'', ''membership_cash_hand_ins'',';
  replacement constant text := '    ''pilot_role_binding'', ''pilot_role_delegations'', ''pilot_role_receipts'', ''pilot_role_roster_approvals'',
    ''membership_sale_kinds'', ''membership_payments'', ''membership_cash_hand_ins'',';
BEGIN
  SELECT pg_get_functiondef(oid) INTO STRICT source FROM pg_proc WHERE oid = routine
    AND proowner = CURRENT_USER::regrole AND NOT prosecdef
    AND proconfig = ARRAY['search_path=pg_catalog, pg_temp'];
  IF (length(source) - length(replace(source, anchor, ''))) <> length(anchor) THEN
    RAISE EXCEPTION 'K1 runtime grant anchor missing or ambiguous';
  END IF;
  EXECUTE replace(source, anchor, replacement);
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'interdomestik_runtime_rls') THEN
    PERFORM public.interdomestik_apply_runtime_grants('interdomestik_runtime_rls');
  END IF;
END;
$runtime$;
--> statement-breakpoint
-- Keep provider default grants off every protected relation. FORCE RLS also applies when
-- an ordinary table owner accidentally attempts to use an application connection.
DO $protected$
DECLARE relation_name name;
DECLARE granted_role name;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY[
    'pilot_role_binding', 'pilot_role_delegations', 'pilot_role_receipts', 'pilot_role_roster_approvals'
  ]::name[] LOOP
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', relation_name);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', relation_name);
    FOR granted_role IN
      SELECT DISTINCT r.rolname FROM pg_class c
      CROSS JOIN LATERAL aclexplode(c.relacl) a JOIN pg_roles r ON r.oid = a.grantee
      WHERE c.oid = format('public.%I', relation_name)::regclass AND a.grantee <> c.relowner
        AND r.rolname NOT IN ('interdomestik_k1_role_owner', 'interdomestik_k1_approval')
    LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', relation_name, granted_role);
    END LOOP;
  END LOOP;
END;
$protected$;
