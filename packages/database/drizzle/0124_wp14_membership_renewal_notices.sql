-- WP-14: the delivery record of the 30-day membership renewal notice (R-11). Dormant: nothing
-- writes it until the closed communications/membership_renewal_notice tenant switch is opened.
CREATE TABLE "membership_renewal_notices" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"member_user_id" text NOT NULL,
	"subscription_id" text,
	"period_id" uuid,
	"period_end" date NOT NULL,
	"state" text DEFAULT 'queued' NOT NULL,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"finish_lease" uuid,
	"authorized_at" timestamp with time zone,
	"transport_deadline" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"terminal_at" timestamp with time zone,
	"last_error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "membership_renewal_notices_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "membership_renewal_notices_subscription_period_uq" UNIQUE("tenant_id","subscription_id","period_end"),
	CONSTRAINT "membership_renewal_notices_period_uq" UNIQUE("tenant_id","period_id"),
	CONSTRAINT "membership_renewal_notices_source_ck" CHECK (num_nonnulls("membership_renewal_notices"."subscription_id", "membership_renewal_notices"."period_id") = 1),
	CONSTRAINT "membership_renewal_notices_terminal_ck" CHECK (("membership_renewal_notices"."state" in ('sent', 'skipped', 'failed')) = ("membership_renewal_notices"."terminal_at" is not null)),
	CONSTRAINT "membership_renewal_notices_lease_ck" CHECK (("membership_renewal_notices"."state" = 'claimed') = ("membership_renewal_notices"."lease_token" is not null and "membership_renewal_notices"."lease_until" is not null)
        and ("membership_renewal_notices"."authorized_at" is null) = ("membership_renewal_notices"."transport_deadline" is null)
        and ("membership_renewal_notices"."authorized_at" is null or "membership_renewal_notices"."state" = 'claimed')),
	CONSTRAINT "membership_renewal_notices_state_ck" CHECK ("membership_renewal_notices"."state" in ('queued', 'claimed', 'sent', 'skipped', 'failed')),
	CONSTRAINT "membership_renewal_notices_attempts_ck" CHECK ("membership_renewal_notices"."attempts" between 0 and 8)
);
--> statement-breakpoint
ALTER TABLE "membership_renewal_notices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "membership_renewal_notices" ADD CONSTRAINT "membership_renewal_notices_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_renewal_notices" ADD CONSTRAINT "membership_renewal_notices_subscription_fk" FOREIGN KEY ("tenant_id","subscription_id","member_user_id") REFERENCES "public"."subscriptions"("tenant_id","id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_renewal_notices" ADD CONSTRAINT "membership_renewal_notices_period_fk" FOREIGN KEY ("tenant_id","period_id") REFERENCES "public"."membership_periods"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_renewal_notices" ADD CONSTRAINT "membership_renewal_notices_member_fk" FOREIGN KEY ("tenant_id","member_user_id") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "membership_renewal_notices_due_idx" ON "membership_renewal_notices" USING btree ("tenant_id","state","next_attempt_at");--> statement-breakpoint
CREATE POLICY "membership_renewal_notices_select" ON "membership_renewal_notices" AS PERMISSIVE FOR SELECT TO public USING ("membership_renewal_notices"."tenant_id" = (select current_setting('app.current_access_tenant_id', true))::text);--> statement-breakpoint
CREATE POLICY "membership_renewal_notices_insert" ON "membership_renewal_notices" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("membership_renewal_notices"."tenant_id" = (select current_setting('app.current_access_tenant_id', true))::text
        and "membership_renewal_notices"."period_id" is null
        and "membership_renewal_notices"."state" = 'queued' and "membership_renewal_notices"."attempts" = 0
        and "membership_renewal_notices"."lease_token" is null and "membership_renewal_notices"."lease_until" is null
        and "membership_renewal_notices"."authorized_at" is null and "membership_renewal_notices"."transport_deadline" is null
        and "membership_renewal_notices"."terminal_at" is null and "membership_renewal_notices"."last_error_code" is null);--> statement-breakpoint
CREATE POLICY "membership_renewal_notices_update" ON "membership_renewal_notices" AS PERMISSIVE FOR UPDATE TO public USING ("membership_renewal_notices"."tenant_id" = (select current_setting('app.current_access_tenant_id', true))::text) WITH CHECK ("membership_renewal_notices"."tenant_id" = (select current_setting('app.current_access_tenant_id', true))::text);
--> statement-breakpoint
ALTER TABLE public.membership_renewal_notices FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE public.membership_renewal_notices FROM PUBLIC;
--> statement-breakpoint
-- The database, not the caller, owns identity, state and time. On insert every server-owned field
-- is set here whatever the caller sent. An update must be one of the listed transitions, each with
-- its exact column changes. The lease token is a capability the runtime role can write but never
-- read (column-scoped SELECT, no RETURNING): a claim that is live and authorized can be finished only
-- by presenting that token in the write-only finish_lease column, which is checked here and never
-- stored. Once an authorization is committed (the provider may already have the message) the runtime
-- role can move the notice only to sent or to held (a recorded outcome code, still claimed and
-- authorized, for reconciliation); it can never requeue or fail it, whatever token or code it
-- presents, and a held outcome is never replaced. The lease is checked against clock_timestamp()
-- inside the trigger, after the row lock was taken. The lease expiry, the retry time and the finish
-- time are the database's.
CREATE FUNCTION public.membership_renewal_notice_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $renewal_guard$
DECLARE
  clock constant timestamptz := statement_timestamp();
  skew constant interval := interval '2 minutes';
  lease constant interval := interval '10 minutes';
  max_attempts constant integer := 8;
  -- The provider did not accept, or the notice never reached it.
  definite constant text[] := ARRAY[
    'resend_rejected', 'resend_pre_acceptance', 'smtp_pre_acceptance', 'email_suppressed',
    'email_unconfigured', 'transport_deadline_elapsed', 'render_failed', 'recipient_missing',
    'recipient_unverified', 'recipient_locale_unavailable', 'recipient_changed', 'lease_expired'
  ];
  -- The provider may have accepted: never requeued, never failed, only reconciled.
  ambiguous constant text[] := ARRAY[
    'resend_ambiguous', 'resend_unknown', 'smtp_ambiguous', 'timeout', 'email_failed'
  ];
  no_longer_true constant text[] := ARRAY[
    'source_missing', 'sponsor_coverage', 'not_active', 'cancelled', 'period_changed', 'period_ended'
  ];
  backoff interval;
  unchanged_next boolean;
  cleared boolean;
  fresh_lease boolean;
  claimable_lease boolean;
  finish_ok boolean;
  live_finish boolean;
  ok boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.id := gen_random_uuid()::text;
    NEW.created_at := clock;
    NEW.state := 'queued';
    NEW.attempts := 0;
    NEW.next_attempt_at := clock;
    NEW.lease_token := NULL;
    NEW.lease_until := NULL;
    NEW.authorized_at := NULL;
    NEW.transport_deadline := NULL;
    NEW.terminal_at := NULL;
    NEW.last_error_code := NULL;
    NEW.finish_lease := NULL;
    RETURN NEW;
  END IF;

  IF ROW(NEW.id, NEW.tenant_id, NEW.member_user_id, NEW.subscription_id, NEW.period_id,
         NEW.period_end, NEW.created_at)
    IS DISTINCT FROM
     ROW(OLD.id, OLD.tenant_id, OLD.member_user_id, OLD.subscription_id, OLD.period_id,
         OLD.period_end, OLD.created_at)
    OR OLD.state IN ('sent', 'skipped', 'failed')
  THEN
    RAISE EXCEPTION 'Invalid membership renewal notice transition' USING ERRCODE = '23514';
  END IF;

  backoff := pg_catalog.make_interval(
    secs => least(86400, 900 * pg_catalog.power(2, greatest(NEW.attempts, 1) - 1))
  );
  unchanged_next := NEW.next_attempt_at = OLD.next_attempt_at;
  cleared := NEW.lease_token IS NULL AND NEW.lease_until IS NULL
    AND NEW.authorized_at IS NULL AND NEW.transport_deadline IS NULL;
  fresh_lease := NEW.lease_token IS NOT NULL AND NEW.lease_until IS NOT NULL
    AND NEW.authorized_at IS NULL AND NEW.transport_deadline IS NULL;
  -- Only an unauthorized claim whose lease has run out (by the database clock) may be taken over.
  claimable_lease := OLD.authorized_at IS NULL AND OLD.lease_until < clock;
  -- The caller presents the lease token of the claim it acts on; it is never stored. The lease must
  -- also still be live: an expired lease cannot finish, authorize or release a claim.
  finish_ok := coalesce(
    OLD.lease_token IS NOT NULL AND NEW.finish_lease = OLD.lease_token
      AND OLD.lease_until >= clock_timestamp(),
    false
  );
  -- Before authorization the holder may release its claim (requeue or fail). After it, never.
  live_finish := finish_ok AND OLD.authorized_at IS NULL;

  ok := CASE
    -- queued -> claimed: the claim (attempts +1, a fresh lease, nothing else).
    WHEN OLD.state = 'queued' AND NEW.state = 'claimed' THEN
      NEW.attempts = OLD.attempts + 1 AND OLD.next_attempt_at <= clock AND fresh_lease
      AND NEW.terminal_at IS NULL AND NEW.last_error_code IS NULL AND unchanged_next
    -- queued -> queued: a claim attempt that failed before a lease (attempts +1, backoff).
    WHEN OLD.state = 'queued' AND NEW.state = 'queued' THEN
      NEW.attempts = OLD.attempts + 1 AND NEW.attempts < max_attempts
      AND OLD.next_attempt_at <= clock AND cleared AND NEW.terminal_at IS NULL
      AND NEW.last_error_code = ANY (definite)
    -- queued -> failed: the last permitted claim attempt failed.
    WHEN OLD.state = 'queued' AND NEW.state = 'failed' THEN
      NEW.attempts = max_attempts AND OLD.attempts = max_attempts - 1
      AND OLD.next_attempt_at <= clock AND cleared AND NEW.last_error_code = ANY (definite)
      AND unchanged_next
    -- queued -> skipped: the notice is no longer true.
    WHEN OLD.state = 'queued' AND NEW.state = 'skipped' THEN
      NEW.attempts = OLD.attempts AND cleared AND NEW.last_error_code = ANY (no_longer_true)
      AND unchanged_next
    WHEN OLD.state = 'claimed' AND NEW.state = 'claimed' THEN (
      -- authorize: the holder of the live lease records the authorization; the deadline lies in
      -- the lease and in the future. The authorization time becomes the database clock below.
      (OLD.authorized_at IS NULL AND finish_ok AND OLD.lease_until > clock_timestamp()
        AND NEW.lease_token = OLD.lease_token
        AND NEW.lease_until = OLD.lease_until
        AND NEW.attempts = OLD.attempts AND NEW.authorized_at BETWEEN clock - skew AND clock + skew
        AND NEW.transport_deadline > clock AND NEW.transport_deadline <= OLD.lease_until
        AND NEW.terminal_at IS NULL AND NEW.last_error_code IS NOT DISTINCT FROM OLD.last_error_code
        AND unchanged_next)
      -- the provider's answer, whatever it was (a definite rejection included): the holder of the
      -- live lease holds the notice with the code, once; the authorization stays.
      OR (OLD.authorized_at IS NOT NULL AND OLD.last_error_code IS NULL AND finish_ok
        AND NEW.lease_token = OLD.lease_token
        AND NEW.lease_until = OLD.lease_until AND NEW.authorized_at = OLD.authorized_at
        AND NEW.transport_deadline = OLD.transport_deadline AND NEW.attempts = OLD.attempts
        AND NEW.terminal_at IS NULL AND NEW.last_error_code = ANY (ambiguous || definite)
        AND unchanged_next)
      -- take over an unauthorized claim whose lease has expired (attempts +1, new lease).
      OR (claimable_lease AND NEW.lease_token <> OLD.lease_token AND fresh_lease
        AND NEW.attempts = OLD.attempts + 1 AND NEW.terminal_at IS NULL
        AND NEW.last_error_code IS NULL AND unchanged_next))
    -- claimed -> queued: release of a live UNAUTHORIZED claim by its holder (attempts same), or a
    -- failed takeover of an expired unauthorized one (attempts +1). Never after authorization.
    WHEN OLD.state = 'claimed' AND NEW.state = 'queued' THEN
      cleared AND NEW.terminal_at IS NULL AND NEW.last_error_code = ANY (definite)
      AND NEW.attempts < max_attempts
      AND ((live_finish AND NEW.attempts = OLD.attempts)
        OR (claimable_lease AND NEW.attempts = OLD.attempts + 1))
    WHEN OLD.state = 'claimed' AND NEW.state = 'failed' THEN
      cleared AND NEW.last_error_code = ANY (definite) AND unchanged_next
      AND ((live_finish AND NEW.attempts = OLD.attempts)
        OR (claimable_lease AND NEW.attempts = least(OLD.attempts + 1, max_attempts)))
    -- claimed -> sent: only from a live authorized claim with no recorded outcome, with its token.
    WHEN OLD.state = 'claimed' AND NEW.state = 'sent' THEN
      OLD.authorized_at IS NOT NULL AND finish_ok AND OLD.last_error_code IS NULL
      AND NEW.attempts = OLD.attempts AND cleared
      AND NEW.last_error_code IS NULL AND unchanged_next
    -- claimed -> skipped: never over an authorization.
    WHEN OLD.state = 'claimed' AND NEW.state = 'skipped' THEN
      OLD.authorized_at IS NULL AND NEW.attempts = OLD.attempts AND cleared
      AND NEW.last_error_code = ANY (no_longer_true) AND unchanged_next
    ELSE false
  END;

  IF ok IS NOT TRUE THEN
    RAISE EXCEPTION 'Invalid membership renewal notice transition' USING ERRCODE = '23514';
  END IF;

  NEW.finish_lease := NULL;
  -- The database sets the times it owns, whatever the caller wrote.
  IF NEW.state = 'claimed' AND (OLD.state = 'queued' OR NEW.lease_token <> OLD.lease_token) THEN
    NEW.lease_until := clock + lease;
  END IF;
  IF NEW.state = 'claimed' AND OLD.authorized_at IS NULL AND NEW.authorized_at IS NOT NULL THEN
    NEW.authorized_at := clock;
  END IF;
  IF NEW.state = 'queued' THEN
    NEW.next_attempt_at := clock + backoff;
  END IF;
  IF NEW.state IN ('sent', 'skipped', 'failed') THEN
    NEW.terminal_at := clock;
  END IF;
  RETURN NEW;
END;
$renewal_guard$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.membership_renewal_notice_guard() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER membership_renewal_notice_guard
BEFORE INSERT OR UPDATE ON public.membership_renewal_notices
FOR EACH ROW EXECUTE FUNCTION public.membership_renewal_notice_guard();

--> statement-breakpoint
DO $renewal_acl$
DECLARE
  grantee name;
BEGIN
  FOR grantee IN
    SELECT DISTINCT roles.rolname
    FROM pg_catalog.pg_class relation
    CROSS JOIN LATERAL pg_catalog.aclexplode(relation.relacl) acl
    JOIN pg_catalog.pg_roles roles ON roles.oid = acl.grantee
    WHERE relation.oid = 'public.membership_renewal_notices'::pg_catalog.regclass
      AND acl.grantee <> relation.relowner
  LOOP
    EXECUTE pg_catalog.format(
      'REVOKE ALL ON TABLE public.membership_renewal_notices FROM %I', grantee
    );
  END LOOP;
END;
$renewal_acl$;
--> statement-breakpoint
-- Extend the existing provisioner without replacing any unrelated grant or changing its
-- OID, owner, ACL, security or search-path posture. Each literal anchor must match once. The runtime
-- role reads every column but the two lease capabilities (lease_token, finish_lease), and writes
-- them without being able to read them back.
DO $renewal_runtime$
DECLARE
  before_routine pg_catalog.pg_proc%ROWTYPE;
  after_routine pg_catalog.pg_proc%ROWTYPE;
  definition text;
  forced_old constant text := $forced_old$    'membership_sale_channels', 'membership_sale_claims', 'membership_sale_kinds',$forced_old$;
  forced_new constant text := $forced_new$    'membership_renewal_notices', 'membership_sale_channels', 'membership_sale_claims',
    'membership_sale_kinds',$forced_new$;
  grant_old constant text := $grant_old$    'GRANT INSERT ON public.membership_cards TO %I',$grant_old$;
  grant_new constant text := $grant_new$    'GRANT INSERT ON public.membership_cards TO %I',
    'GRANT SELECT (id, tenant_id, member_user_id, subscription_id, period_id, period_end, state,
      lease_until, authorized_at, transport_deadline, attempts, next_attempt_at, terminal_at,
      last_error_code, created_at), INSERT,
      UPDATE (state, lease_token, lease_until, authorized_at, transport_deadline, attempts,
      next_attempt_at, terminal_at, last_error_code, finish_lease)
      ON public.membership_renewal_notices TO %I',$grant_new$;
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
  IF length(definition) - length(replace(definition, forced_old, '')) <> length(forced_old)
    OR length(definition) - length(replace(definition, grant_old, '')) <> length(grant_old) THEN
    RAISE EXCEPTION 'Runtime provisioner renewal notice preimage rejected';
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
$renewal_runtime$;
