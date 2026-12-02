CREATE TABLE "membership_periods" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"member_user_id" text NOT NULL,
	"starts_on" date NOT NULL,
	"ends_before" date NOT NULL,
	CONSTRAINT "membership_periods_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "membership_periods_finite_window_ck" CHECK (isfinite("membership_periods"."starts_on") and isfinite("membership_periods"."ends_before") and "membership_periods"."starts_on" < "membership_periods"."ends_before")
);
--> statement-breakpoint
ALTER TABLE "membership_periods" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "membership_periods" ADD CONSTRAINT "membership_periods_tenant_member_fk" FOREIGN KEY ("tenant_id","member_user_id") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- Migration 0099 installs btree_gist for the equality components.
ALTER TABLE public.membership_periods
  ADD CONSTRAINT membership_periods_member_window_excl
  EXCLUDE USING gist (
    tenant_id WITH =,
    member_user_id WITH =,
    daterange(starts_on, ends_before, '[)') WITH &&
  );
--> statement-breakpoint
ALTER TABLE public.membership_periods FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE public.membership_periods FROM PUBLIC;
--> statement-breakpoint
-- This fresh table is dormant. Clear default grants, including grants carried by group roles.
DO $$
DECLARE
  membership_periods_oid CONSTANT pg_catalog.oid := 'public.membership_periods'::pg_catalog.regclass;
  target_role name;
BEGIN
  FOR target_role IN
    SELECT DISTINCT grantee_role.rolname
    FROM pg_catalog.pg_class AS relation
    CROSS JOIN LATERAL pg_catalog.aclexplode(relation.relacl) AS acl
    JOIN pg_catalog.pg_roles AS grantee_role ON grantee_role.oid = acl.grantee
    WHERE relation.oid = membership_periods_oid
      AND acl.grantee <> relation.relowner
  LOOP
    EXECUTE pg_catalog.format(
      'REVOKE ALL ON TABLE public.membership_periods FROM %I', target_role
    );
  END LOOP;

  -- A global privilege or inherited ownership cannot be revoked at the relation level.
  FOR target_role IN
    SELECT rolname FROM pg_catalog.pg_roles
    WHERE rolname IN ('anon', 'authenticated', 'service_role', 'interdomestik_runtime_rls')
  LOOP
    IF pg_catalog.has_table_privilege(
      target_role, membership_periods_oid,
      'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER'
    ) OR pg_catalog.has_any_column_privilege(
      target_role, membership_periods_oid, 'SELECT, INSERT, UPDATE, REFERENCES'
    ) THEN
      RAISE EXCEPTION 'Dormant membership_periods has effective privileges for %', target_role;
    END IF;
  END LOOP;
END;
$$;
