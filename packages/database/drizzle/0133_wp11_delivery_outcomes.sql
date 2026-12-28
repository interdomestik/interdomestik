CREATE TABLE "notification_delivery_outcomes" (
	"tenant_id" text NOT NULL,
	"id" uuid NOT NULL,
	"kind" text NOT NULL,
	"channel" text NOT NULL,
	"state" text DEFAULT 'reserved' NOT NULL,
	"cause_code" text,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"finished_at" timestamp with time zone,
	"lease_token" uuid,
	"finish_lease" uuid,
	"lease_until" timestamp with time zone,
	CONSTRAINT "notification_delivery_outcomes_tenant_id_id_pk" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "notification_delivery_outcomes_identity_ck" CHECK ("notification_delivery_outcomes"."tenant_id" ~ '[^[:space:]]' and "notification_delivery_outcomes"."id" <> '00000000-0000-0000-0000-000000000000'::uuid),
	CONSTRAINT "notification_delivery_outcomes_kind_ck" CHECK ("notification_delivery_outcomes"."kind" in (
      'cash_needs_info', 'cash_rejected', 'password_reset', 'sign_in_code', 'activation',
      'recovery_current', 'recovery_replacement', 'inbox_write')),
	CONSTRAINT "notification_delivery_outcomes_channel_ck" CHECK ("notification_delivery_outcomes"."channel" =
      case when "notification_delivery_outcomes"."kind" = 'inbox_write' then 'in_app' else 'email' end),
	CONSTRAINT "notification_delivery_outcomes_cause_ck" CHECK ((case
      when "notification_delivery_outcomes"."state" = 'failed' and "notification_delivery_outcomes"."channel" = 'in_app'
        then "notification_delivery_outcomes"."cause_code" in ('inbox_write_failed', 'inbox_restriction_failed')
      when "notification_delivery_outcomes"."state" = 'failed'
        then "notification_delivery_outcomes"."cause_code" in ('schedule_failed', 'schedule_expired', 'locale_unavailable',
          'preparation_failed', 'transport_unavailable', 'provider_refused')
      when "notification_delivery_outcomes"."state" = 'skipped' then "notification_delivery_outcomes"."cause_code" in ('recipient_ineligible', 'suppressed', 'expired')
      when "notification_delivery_outcomes"."state" = 'unconfirmed' then "notification_delivery_outcomes"."cause_code" in ('acceptance_unknown', 'finish_missing')
      when "notification_delivery_outcomes"."state" in ('reserved', 'dispatching', 'sent') then "notification_delivery_outcomes"."cause_code" is null
      else false end) is true),
	CONSTRAINT "notification_delivery_outcomes_attempts_ck" CHECK ("notification_delivery_outcomes"."attempts" between 0 and 1
      and ("notification_delivery_outcomes"."channel" <> 'in_app' or "notification_delivery_outcomes"."attempts" = 0)
      and ("notification_delivery_outcomes"."state" <> 'reserved' or "notification_delivery_outcomes"."attempts" = 0)
      and ("notification_delivery_outcomes"."state" not in ('dispatching', 'unconfirmed') or "notification_delivery_outcomes"."attempts" = 1)),
	CONSTRAINT "notification_delivery_outcomes_clock_ck" CHECK ("notification_delivery_outcomes"."updated_at" >= "notification_delivery_outcomes"."created_at"
      and case when "notification_delivery_outcomes"."state" in ('reserved', 'dispatching') then "notification_delivery_outcomes"."finished_at" is null
        else "notification_delivery_outcomes"."finished_at" is not null and "notification_delivery_outcomes"."finished_at" = "notification_delivery_outcomes"."updated_at" end),
	CONSTRAINT "notification_delivery_outcomes_lease_ck" CHECK ("notification_delivery_outcomes"."finish_lease" is null and
      case when "notification_delivery_outcomes"."state" = 'dispatching'
        then "notification_delivery_outcomes"."lease_token" is not null and "notification_delivery_outcomes"."lease_token" <> '00000000-0000-0000-0000-000000000000'::uuid and "notification_delivery_outcomes"."lease_until" is not null
          and "notification_delivery_outcomes"."lease_until" = "notification_delivery_outcomes"."updated_at" + interval '2 minutes'
        else "notification_delivery_outcomes"."lease_token" is null and "notification_delivery_outcomes"."lease_until" is null end)
);
--> statement-breakpoint
ALTER TABLE "notification_delivery_outcomes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notification_deliveries" DROP CONSTRAINT "notification_deliveries_state_check";--> statement-breakpoint
ALTER TABLE "notification_deliveries" DROP CONSTRAINT "notification_deliveries_terminal_check";--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD COLUMN "dispatch_authorized_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notification_delivery_outcomes" ADD CONSTRAINT "notification_delivery_outcomes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_delivery_outcomes_list_idx" ON "notification_delivery_outcomes" USING btree ("tenant_id","state","created_at" DESC NULLS LAST,("id"::text) COLLATE "C" DESC);--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_dispatch_check" CHECK (
      ("notification_deliveries"."dispatch_authorized_at" is null or "notification_deliveries"."state" in ('claimed', 'sent', 'unconfirmed'))
      and ("notification_deliveries"."state" <> 'unconfirmed' or "notification_deliveries"."dispatch_authorized_at" is not null)
    );--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_state_check" CHECK ("notification_deliveries"."state" in ('queued', 'claimed', 'sent', 'skipped', 'failed', 'unconfirmed'));--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_terminal_check" CHECK (("notification_deliveries"."state" in ('sent', 'skipped', 'failed', 'unconfirmed')) = ("notification_deliveries"."terminal_at" is not null));--> statement-breakpoint
CREATE POLICY "notification_delivery_outcomes_tenant_policy" ON "notification_delivery_outcomes" AS PERMISSIVE FOR ALL TO public USING ("notification_delivery_outcomes"."tenant_id" = (select current_setting('app.current_access_tenant_id', true))::text) WITH CHECK ("notification_delivery_outcomes"."tenant_id" = (select current_setting('app.current_access_tenant_id', true))::text);
--> statement-breakpoint
-- Pause and drain claim dispatchers and redrive before applying this migration.
-- Old rows have no proof that the provider was never called. Keep fresh queued rows only.
DO $hold$
DECLARE original_row_security constant text := current_setting('row_security');
BEGIN
  PERFORM set_config('row_security', 'off', true);
  UPDATE public.notification_deliveries AS d
  SET state = 'unconfirmed', dispatch_authorized_at = clock_timestamp(), lease_until = NULL,
      terminal_at = coalesce(d.terminal_at, clock_timestamp()), last_error_code = 'acceptance_unknown',
      last_error_detail = NULL
  WHERE d.state IN ('claimed', 'failed')
     OR (d.state = 'queued' AND (d.attempts <> 0 OR d.transport IS NOT NULL
       OR d.last_error_code IS NOT NULL OR EXISTS (
         SELECT FROM public.audit_log a WHERE a.tenant_id = d.tenant_id AND a.entity_id = d.id
           AND a.action = 'notification.delivery_redriven'
       )));
  PERFORM set_config('row_security', original_row_security, true);
END;
$hold$;
--> statement-breakpoint
ALTER TABLE public.notification_delivery_outcomes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE FUNCTION public.guard_notification_delivery_outcome() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $guard$
DECLARE
  stamp timestamptz := clock_timestamp();
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := stamp;
    NEW.updated_at := stamp;
    NEW.state := 'reserved';
    NEW.cause_code := NULL;
    NEW.attempts := 0;
    NEW.finished_at := NULL;
    NEW.lease_token := NULL;
    NEW.finish_lease := NULL;
    NEW.lease_until := NULL;
    RETURN NEW;
  END IF;
  IF ROW(NEW.tenant_id, NEW.id, NEW.kind, NEW.channel, NEW.attempts,
         NEW.created_at, NEW.updated_at, NEW.finished_at, NEW.lease_until)
      IS DISTINCT FROM
     ROW(OLD.tenant_id, OLD.id, OLD.kind, OLD.channel, OLD.attempts,
         OLD.created_at, OLD.updated_at, OLD.finished_at, OLD.lease_until) THEN
    RAISE EXCEPTION 'Immutable outcome fields' USING ERRCODE = '23514';
  END IF;

  IF OLD.state = 'reserved' AND NEW.state = 'dispatching' AND OLD.channel = 'email'
     AND stamp < OLD.created_at + interval '5 minutes'
     AND NEW.lease_token IS NOT NULL AND NEW.finish_lease IS NULL THEN
    NEW.attempts := 1;
    NEW.lease_until := stamp + interval '2 minutes';
    NEW.updated_at := stamp;
    RETURN NEW;
  END IF;
  IF NEW.lease_token IS DISTINCT FROM OLD.lease_token THEN
    RAISE EXCEPTION 'Unexpected outcome token write' USING ERRCODE = '23514';
  END IF;

  IF OLD.state = 'reserved' AND NEW.finish_lease IS NULL AND (
    NEW.state = 'skipped' OR (NEW.state = 'failed' AND (
      NEW.cause_code IN ('schedule_failed', 'locale_unavailable', 'preparation_failed',
        'transport_unavailable', 'inbox_write_failed', 'inbox_restriction_failed')
      OR (NEW.cause_code = 'schedule_expired' AND stamp >= OLD.created_at + interval '5 minutes')
    ))
  ) THEN
    NULL;
  ELSIF OLD.state = 'dispatching' AND (
    (stamp < OLD.lease_until AND NEW.finish_lease = OLD.lease_token AND (
      NEW.state IN ('sent', 'skipped')
      OR (NEW.state = 'failed' AND NEW.cause_code IN ('provider_refused', 'transport_unavailable'))
      OR (NEW.state = 'unconfirmed' AND NEW.cause_code = 'acceptance_unknown')
    ))
    OR (stamp >= OLD.lease_until AND NEW.finish_lease IS NULL
      AND NEW.state = 'unconfirmed' AND NEW.cause_code = 'finish_missing')
  ) THEN
    NULL;
  ELSE
    RAISE EXCEPTION 'Invalid outcome transition or lease proof' USING ERRCODE = '23514';
  END IF;

  NEW.updated_at := stamp;
  NEW.finished_at := stamp;
  NEW.lease_token := NULL;
  NEW.finish_lease := NULL;
  NEW.lease_until := NULL;
  RETURN NEW;
END;
$guard$;
--> statement-breakpoint
CREATE TRIGGER notification_delivery_outcomes_guard
BEFORE INSERT OR UPDATE ON public.notification_delivery_outcomes
FOR EACH ROW EXECUTE FUNCTION public.guard_notification_delivery_outcome();
--> statement-breakpoint
REVOKE ALL ON public.notification_delivery_outcomes FROM PUBLIC;
REVOKE ALL ON FUNCTION public.guard_notification_delivery_outcome() FROM PUBLIC;
--> statement-breakpoint
DO $revoke$
DECLARE target name;
BEGIN
  FOR target IN SELECT rolname FROM pg_roles
    WHERE rolname IN ('anon', 'authenticated', 'service_role', 'interdomestik_runtime_rls',
      'interdomestik_privacy_owner', 'interdomestik_privacy_lookup',
      'interdomestik_privacy_operator', 'interdomestik_privacy_approver')
      OR rolname ~ '^interdomestik_e2e_runtime(_[a-z0-9]{1,24})?$'
  LOOP
    EXECUTE format('REVOKE ALL ON public.notification_delivery_outcomes FROM %I', target);
    EXECUTE format('REVOKE ALL ON FUNCTION public.guard_notification_delivery_outcome() FROM %I', target);
  END LOOP;
END;
$revoke$;
--> statement-breakpoint
DO $runtime$
DECLARE
  provisioner constant regprocedure := 'public.interdomestik_apply_runtime_grants(name)';
  forced_anchor constant text := $a$    'claim_authorities', 'claim_case_fields', 'claim_correspondence',$a$;
  grant_anchor constant text := $a$    'GRANT SELECT, INSERT ON public.audit_log TO %I',$a$;
  new_forced constant text := $a$
    'notification_delivery_outcomes',$a$;
  new_grants constant text := $a$
    'GRANT SELECT (tenant_id, id, kind, channel, state, cause_code, attempts, created_at, updated_at, finished_at)
      ON public.notification_delivery_outcomes TO %I',
    'GRANT INSERT (tenant_id, id, kind, channel) ON public.notification_delivery_outcomes TO %I',
    'GRANT UPDATE (state, cause_code, lease_token, finish_lease)
      ON public.notification_delivery_outcomes TO %I',$a$;
  before_routine pg_proc%ROWTYPE;
  after_routine pg_proc%ROWTYPE;
  definition text;
  grant_offset integer;
  declarations text;
BEGIN
  SELECT * INTO STRICT before_routine FROM pg_proc WHERE oid = provisioner;
  IF before_routine.proowner <> current_user::regrole OR before_routine.prosecdef
    OR before_routine.prokind <> 'f'
    OR before_routine.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, pg_temp']
    OR EXISTS (
      SELECT FROM aclexplode(coalesce(before_routine.proacl, acldefault('f', before_routine.proowner))) a
      WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
    ) OR EXISTS (
      SELECT FROM pg_roles r WHERE (r.rolname IN ('anon', 'authenticated', 'service_role')
        OR r.rolname ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
        AND has_function_privilege(r.oid, provisioner, 'EXECUTE')
    ) THEN
    RAISE EXCEPTION 'Existing runtime provisioner posture rejected';
  END IF;
  definition := pg_get_functiondef(provisioner);
  IF length(definition) - length(replace(definition, grant_anchor, '')) <> length(grant_anchor) THEN
    RAISE EXCEPTION 'Outcome runtime provisioner preimage rejected';
  END IF;
  -- WP-18 repeats the declarations in its audience validator after the grant block.
  grant_offset := strpos(definition, grant_anchor);
  declarations := left(definition, grant_offset - 1);
  IF length(declarations) - length(replace(declarations, forced_anchor, '')) <> length(forced_anchor) THEN
    RAISE EXCEPTION 'Outcome runtime provisioner preimage rejected';
  END IF;
  definition := replace(declarations, forced_anchor, forced_anchor || new_forced)
    || grant_anchor || new_grants || substring(definition FROM grant_offset + length(grant_anchor));
  EXECUTE definition;
  SELECT * INTO STRICT after_routine FROM pg_proc WHERE oid = provisioner;
  IF ROW(after_routine.oid, after_routine.proowner, after_routine.proacl,
      after_routine.prosecdef, after_routine.proconfig)
    IS DISTINCT FROM ROW(before_routine.oid, before_routine.proowner, before_routine.proacl,
      before_routine.prosecdef, before_routine.proconfig) THEN
    RAISE EXCEPTION 'Runtime provisioner posture changed';
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'interdomestik_runtime_rls') THEN
    PERFORM public.interdomestik_apply_runtime_grants('interdomestik_runtime_rls');
  END IF;
END;
$runtime$;
--> statement-breakpoint
DO $policy$ BEGIN
  EXECUTE format('CREATE POLICY privacy_outcomes_map_install ON public.privacy_map FOR INSERT TO %I WITH CHECK (true)', current_user);
END; $policy$;
--> statement-breakpoint
INSERT INTO public.privacy_map (table_name, holds, action, readable, no_key, step, key_columns, entity_names, text_columns) VALUES
  ('notification_delivery_outcomes', 'none', 'keep', false, false, 0, '{}', '{}', '{tenant_id,kind,channel,state,cause_code}');
--> statement-breakpoint
DROP POLICY privacy_outcomes_map_install ON public.privacy_map;
--> statement-breakpoint
DO $map$
DECLARE
  owner_name constant name := 'interdomestik_privacy_owner';
  routine constant regprocedure := 'public.privacy_map_gaps()';
  before_routine pg_proc%ROWTYPE;
  after_routine pg_proc%ROWTYPE;
  definition text;
  migration_owner constant name := current_user;
  caller_row_security constant text := current_setting('row_security');
  temporary_member constant boolean := NOT pg_has_role(current_user, owner_name, 'SET');
  anchor constant text := $anchor$      ('claim_counters', '{tenant_id}', 'tenants', '{id}'),$anchor$;
  new_keys constant text := $keys$
      ('notification_delivery_outcomes','{tenant_id}','tenants','{id}'),$keys$;
BEGIN
  SELECT * INTO STRICT before_routine FROM pg_proc WHERE oid = routine;
  definition := pg_get_functiondef(routine);
  IF before_routine.proowner <> owner_name::regrole OR before_routine.prosecdef
    OR before_routine.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, pg_temp']
    OR md5(definition) <> '4800cb033f2ce5dddb3cf89ebb80acac'
    OR length(definition) - length(replace(definition, anchor, '')) <> length(anchor)
    OR has_schema_privilege(owner_name, 'public', 'CREATE') THEN
    RAISE EXCEPTION 'Privacy map gap classifier preimage rejected';
  END IF;

  -- Restore the classifier owner and its prior effective rights before commit.
  IF temporary_member THEN GRANT interdomestik_privacy_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE; END IF;
  GRANT CREATE ON SCHEMA public TO interdomestik_privacy_owner;
  SET LOCAL ROLE interdomestik_privacy_owner;
  -- The reset uses row_security=off. Run the classifier with the privacy owner's SELECT policies.
  SET LOCAL row_security = on;
  EXECUTE replace(definition, anchor, anchor || new_keys);
  IF EXISTS (SELECT FROM public.privacy_map_gaps()) THEN
    RAISE EXCEPTION 'Outcome privacy map is incomplete';
  END IF;
  EXECUTE format('SET LOCAL ROLE %I', migration_owner);
  PERFORM set_config('row_security', caller_row_security, true);
  REVOKE CREATE ON SCHEMA public FROM interdomestik_privacy_owner;
  IF temporary_member THEN REVOKE interdomestik_privacy_owner FROM CURRENT_USER GRANTED BY CURRENT_USER; END IF;
  SELECT * INTO STRICT after_routine FROM pg_proc WHERE oid = routine;
  IF ROW(after_routine.oid, after_routine.proowner, after_routine.proacl,
      after_routine.prosecdef, after_routine.proconfig)
    IS DISTINCT FROM ROW(before_routine.oid, before_routine.proowner, before_routine.proacl,
      before_routine.prosecdef, before_routine.proconfig) THEN
    RAISE EXCEPTION 'Privacy map gap classifier posture changed';
  END IF;
END;
$map$;
