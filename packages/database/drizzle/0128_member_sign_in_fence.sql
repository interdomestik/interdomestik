CREATE TABLE "member_sign_in_fences" (
	"user_id" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
ALTER TABLE "member_sign_in_fences" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.member_sign_in_fences FORCE ROW LEVEL SECURITY;
ALTER TABLE public.member_sign_in_fences ADD CONSTRAINT member_sign_in_fence_user_fk
  FOREIGN KEY (user_id) REFERENCES public."user"(id) DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
-- As in 0126, bind the read policy to the role applying the journal. FORCE RLS
-- still applies to a restricted owner, including inside SECURITY DEFINER.
CREATE POLICY member_sign_in_owner_read ON public.member_sign_in_fences
  FOR SELECT TO CURRENT_USER USING (true);
--> statement-breakpoint
CREATE FUNCTION public.member_sign_in_closed(subject_id text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
SET row_security = on
AS $$
BEGIN
  -- A missing or filtered owner policy must never turn an invisible fence into
  -- permission to sign in. Require the single unfiltered read policy under RLS.
  IF row_security_active('public.member_sign_in_fences'::regclass) AND (
    SELECT count(*) = 1 AND bool_and(polpermissive AND polcmd = 'r'
      AND polroles = ARRAY[current_user::regrole::oid]
      AND pg_get_expr(polqual, polrelid) = 'true')
    FROM pg_policy
    WHERE polrelid = 'public.member_sign_in_fences'::regclass AND polcmd IN ('r', '*')
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'Member sign-in fence visibility rejected' USING ERRCODE = '42501';
  END IF;
  RETURN subject_id IS NULL OR EXISTS (
    SELECT FROM public.member_sign_in_fences WHERE user_id = subject_id
  );
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.member_sign_in_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
SET row_security = off
AS $$
BEGIN
  IF TG_TABLE_NAME = 'user' THEN
    IF (OLD.id, OLD.email, OLD."emailVerified") IS DISTINCT FROM
       (NEW.id, NEW.email, NEW."emailVerified")
       AND (public.member_sign_in_closed(OLD.id) OR public.member_sign_in_closed(NEW.id)) THEN
      RAISE EXCEPTION 'Identity unavailable' USING ERRCODE = '42501';
    END IF;
  ELSE
    -- Require a visible parent. A concurrent insert must not slip through the
    -- guard with an older snapshot and then wait for the FK to become valid.
    IF NOT EXISTS (SELECT FROM public."user" WHERE id = NEW."userId")
       OR public.member_sign_in_closed(NEW."userId")
       OR (TG_OP = 'UPDATE' AND public.member_sign_in_closed(OLD."userId")) THEN
      RAISE EXCEPTION 'Identity unavailable' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER member_sign_in_account AFTER INSERT OR UPDATE ON public.account
  FOR EACH ROW EXECUTE FUNCTION public.member_sign_in_guard();
CREATE TRIGGER member_sign_in_session AFTER INSERT OR UPDATE ON public.session
  FOR EACH ROW EXECUTE FUNCTION public.member_sign_in_guard();
CREATE TRIGGER member_sign_in_mailbox AFTER UPDATE ON public."user"
  FOR EACH ROW EXECUTE FUNCTION public.member_sign_in_guard();
ALTER TABLE public.account ENABLE ALWAYS TRIGGER member_sign_in_account;
ALTER TABLE public.session ENABLE ALWAYS TRIGGER member_sign_in_session;
ALTER TABLE public."user" ENABLE ALWAYS TRIGGER member_sign_in_mailbox;
--> statement-breakpoint
REVOKE ALL ON TABLE public.member_sign_in_fences FROM PUBLIC;
REVOKE ALL ON FUNCTION public.member_sign_in_closed(text), public.member_sign_in_guard() FROM PUBLIC;
--> statement-breakpoint
DO $admission$
DECLARE
  fence constant regclass := 'public.member_sign_in_fences'::regclass;
  reader constant regprocedure := 'public.member_sign_in_closed(text)'::regprocedure;
  guard constant regprocedure := 'public.member_sign_in_guard()'::regprocedure;
  principal name;
BEGIN
  -- Remove provider and other creator defaults even on BYPASSRLS roles.
  FOR principal IN
    SELECT rolname FROM pg_roles WHERE oid <> current_user::regrole AND oid IN (
      SELECT a.grantee FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE c.oid = fence
      UNION
      SELECT a.grantee FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
        WHERE p.oid IN (reader, guard)
    )
  LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.member_sign_in_fences FROM %I', principal);
    EXECUTE format('REVOKE ALL ON FUNCTION public.member_sign_in_closed(text),
      public.member_sign_in_guard() FROM %I', principal);
  END LOOP;
  PERFORM public.member_sign_in_closed('');
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'interdomestik_runtime_rls') THEN
    PERFORM public.interdomestik_apply_runtime_grants('interdomestik_runtime_rls');
  END IF;
  IF EXISTS (
    SELECT FROM pg_roles r
    WHERE (r.rolname IN ('anon', 'authenticated', 'service_role')
      OR r.rolname::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
      AND (has_table_privilege(r.oid, fence, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR has_any_column_privilege(r.oid, fence, 'SELECT,INSERT,UPDATE,REFERENCES')
        OR has_function_privilege(r.oid, reader, 'EXECUTE')
        OR has_function_privilege(r.oid, guard, 'EXECUTE')
        OR pg_has_role(r.oid, current_user::regrole, 'SET'))
  ) THEN
    RAISE EXCEPTION 'Member sign-in fence privilege rejected';
  END IF;
END;
$admission$;
