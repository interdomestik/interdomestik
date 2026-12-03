ALTER TABLE "membership_import_lists" ADD CONSTRAINT "membership_import_lists_tenant_entity_origin_digest_uq" UNIQUE("tenant_id","legal_entity_id","id","origin","digest");
--> statement-breakpoint
CREATE TABLE "membership_prior_paid_list_revisions" (
	"tenant_id" text NOT NULL,
	"legal_entity_id" text NOT NULL,
	"list_id" text NOT NULL,
	"origin" text NOT NULL,
	"digest" text NOT NULL,
	"revision" integer NOT NULL,
	"event_kind" text NOT NULL,
	"predecessor_revision" integer,
	"actor_user_id" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"reason_code" text,
	CONSTRAINT "membership_prior_paid_list_revision_pk" PRIMARY KEY("tenant_id","legal_entity_id","list_id","revision"),
	CONSTRAINT "membership_prior_paid_list_revision_predecessor_uq" UNIQUE("tenant_id","legal_entity_id","list_id","origin","digest","revision"),
	CONSTRAINT "membership_prior_paid_list_revision_origin_ck" CHECK ("membership_prior_paid_list_revisions"."origin" in ('prior_paid_individual', 'prior_paid_company')),
	CONSTRAINT "membership_prior_paid_list_revision_time_ck" CHECK (isfinite("membership_prior_paid_list_revisions"."occurred_at")),
	CONSTRAINT "membership_prior_paid_list_revision_event_ck" CHECK (("membership_prior_paid_list_revisions"."revision" = 1 and "membership_prior_paid_list_revisions"."event_kind" = 'approved'
        and "membership_prior_paid_list_revisions"."predecessor_revision" is null and "membership_prior_paid_list_revisions"."reason_code" is null)
      or ("membership_prior_paid_list_revisions"."revision" = 2 and "membership_prior_paid_list_revisions"."event_kind" = 'revoked'
        and "membership_prior_paid_list_revisions"."predecessor_revision" is not null and "membership_prior_paid_list_revisions"."predecessor_revision" = 1
        and "membership_prior_paid_list_revisions"."reason_code" is not null and "membership_prior_paid_list_revisions"."reason_code" ~ '^[a-z][a-z0-9_]{0,31}$'))
);
--> statement-breakpoint
ALTER TABLE "membership_prior_paid_list_revisions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "membership_prior_paid_list_revisions" ADD CONSTRAINT "membership_prior_paid_list_revision_list_fk" FOREIGN KEY ("tenant_id","legal_entity_id","list_id","origin","digest") REFERENCES "public"."membership_import_lists"("tenant_id","legal_entity_id","id","origin","digest") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_prior_paid_list_revisions" ADD CONSTRAINT "membership_prior_paid_list_revision_actor_fk" FOREIGN KEY ("tenant_id","actor_user_id") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_prior_paid_list_revisions" ADD CONSTRAINT "membership_prior_paid_list_revision_predecessor_fk" FOREIGN KEY ("tenant_id","legal_entity_id","list_id","origin","digest","predecessor_revision") REFERENCES "public"."membership_prior_paid_list_revisions"("tenant_id","legal_entity_id","list_id","origin","digest","revision") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE public.membership_prior_paid_list_revisions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE public.membership_prior_paid_list_revisions FROM PUBLIC;
--> statement-breakpoint
-- Keep this new relation dormant even when the creator has default table privileges.
DO $$
DECLARE
  revision_table CONSTANT pg_catalog.oid := 'public.membership_prior_paid_list_revisions'::pg_catalog.regclass;
  table_privileges CONSTANT text := 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER'
    || CASE WHEN pg_catalog.current_setting('server_version_num')::int >= 170000
      THEN ', MAINTAIN' ELSE '' END;
  table_owner pg_catalog.oid;
  target_role name;
BEGIN
  SELECT relowner INTO STRICT table_owner FROM pg_catalog.pg_class WHERE oid = revision_table;

  FOR target_role IN
    SELECT DISTINCT grantee_role.rolname
    FROM pg_catalog.pg_class AS relation
    CROSS JOIN LATERAL pg_catalog.aclexplode(relation.relacl) AS acl
    JOIN pg_catalog.pg_roles AS grantee_role ON grantee_role.oid = acl.grantee
    WHERE relation.oid = revision_table AND acl.grantee <> table_owner
  LOOP
    EXECUTE pg_catalog.format(
      'REVOKE ALL ON TABLE public.membership_prior_paid_list_revisions FROM %I', target_role
    );
  END LOOP;

  FOR target_role IN
    WITH RECURSIVE application_roles(role_oid) AS (
      SELECT oid FROM pg_catalog.pg_roles
      WHERE rolname IN ('anon', 'authenticated', 'service_role', 'interdomestik_runtime_rls')
      UNION
      SELECT membership.member
      FROM pg_catalog.pg_auth_members AS membership
      JOIN application_roles AS parent ON parent.role_oid = membership.roleid
      -- A CREATEROLE owner's automatic ADMIN-only membership conveys no role access.
      WHERE membership.inherit_option OR membership.set_option
    ), settable_roles(role_oid) AS (
      SELECT role_oid FROM application_roles
      UNION
      SELECT membership.roleid
      FROM pg_catalog.pg_auth_members AS membership
      JOIN settable_roles AS member ON member.role_oid = membership.member
      WHERE membership.set_option
    )
    SELECT roles.rolname
    FROM settable_roles JOIN pg_catalog.pg_roles AS roles ON roles.oid = settable_roles.role_oid
  LOOP
    IF pg_catalog.has_table_privilege(target_role, revision_table, table_privileges)
      OR pg_catalog.has_any_column_privilege(
      target_role, revision_table, 'SELECT, INSERT, UPDATE, REFERENCES'
    ) OR pg_catalog.pg_has_role(target_role, table_owner, 'USAGE') THEN
      RAISE EXCEPTION 'Dormant prior-paid list revisions has effective privileges for %', target_role;
    END IF;
  END LOOP;
END;
$$;
