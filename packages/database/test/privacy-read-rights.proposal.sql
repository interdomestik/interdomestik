-- PROPOSED, NOT APPROVED (WP-13c questions.md, question 18). No migration applies this text. The
-- tests of slice 1 apply it to their own scratch database, so that the owner decides about rights
-- that were seen at work. It gives reading rights only, on named columns only.
--
-- interdomestik_privacy_owner: key columns, the columns of privacy_map_links and the foreign keys
-- between member tables, plus the identity columns below; one tenant at a time by a restrictive
-- policy. interdomestik_privacy_lookup: keys and file paths of all tenants, and the rows without a
-- tenant of one table.
DO $rights$
DECLARE
  t record;
  one_tenant constant text := 'tenant_id = (SELECT current_setting(''privacy.tenant'', true))';
  rule text;
BEGIN
  FOR t IN
    SELECT m.table_name, (SELECT string_agg(quote_ident(c), ', ' ORDER BY c COLLATE "C") FROM (
        SELECT unnest(m.key_columns) AS c
        UNION SELECT l.column_name FROM public.privacy_map_links l WHERE l.table_name = m.table_name
        UNION SELECT l.type_column FROM public.privacy_map_links l WHERE l.table_name = m.table_name
        UNION SELECT f.column_name FROM public.privacy_foreign_keys() f WHERE f.table_name = m.table_name
        UNION SELECT i.c FROM (VALUES
          ('user', 'email'), ('user', 'name'), ('user', 'role'), ('user', 'createdAt'),
          ('claim', 'case_lifecycle_state'),
          ('member_leads', 'first_name'), ('member_leads', 'last_name'), ('member_leads', 'email'),
          ('member_leads', 'phone'), ('member_leads', 'created_at'),
          ('crm_leads', 'full_name'), ('crm_leads', 'email'), ('crm_leads', 'phone'), ('crm_leads', 'created_at'),
          ('lead_downloads', 'email'), ('lead_downloads', 'downloaded_at'),
          ('sponsor_roster_entries', 'first_name'), ('sponsor_roster_entries', 'last_name'),
          ('sponsor_roster_entries', 'email_normalized'), ('sponsor_roster_entries', 'added_at'),
          ('office_registrations', 'member_name'), ('office_registrations', 'member_email'),
          ('office_registrations', 'updated_at'),
          ('membership_family_members', 'name'), ('membership_family_members', 'created_at'),
          ('verification', 'identifier'), ('verification', 'value'), ('verification', 'createdAt')
        ) AS i(t, c) WHERE i.t = m.table_name
        UNION SELECT a.attname::text FROM pg_attribute a WHERE a.attname = 'tenant_id'
          AND a.attrelid = to_regclass(format('public.%I', m.table_name))
      ) named WHERE c IS NOT NULL) AS columns
    FROM public.privacy_map m WHERE m.readable
  LOOP
    EXECUTE format('GRANT SELECT (%s) ON public.%I TO interdomestik_privacy_owner', t.columns, t.table_name);
    rule := CASE
      WHEN t.table_name IN ('account', 'session') THEN '"userId" IN (SELECT id FROM public."user")'
      WHEN t.table_name = 'verification' THEN 'true'
      ELSE one_tenant END;
    EXECUTE format('CREATE POLICY privacy_owner_read ON public.%I FOR SELECT
      TO interdomestik_privacy_owner USING (%s)', t.table_name, rule);
    EXECUTE format('CREATE POLICY privacy_owner_only ON public.%I AS RESTRICTIVE FOR SELECT
      TO interdomestik_privacy_owner USING (%s)', t.table_name, rule);
  END LOOP;
END;
$rights$;

-- PostgreSQL checks the privileges of an existing PUBLIC policy also when our own policy admits the
-- row (as for K1 in 0126). So each role gets the columns that those policies name; a table that is
-- needed for nothing else stays hidden behind a restrictive policy.
DO $existing$
DECLARE t record;
BEGIN
  FOR t IN
    WITH RECURSIVE role_table AS (
      SELECT 'interdomestik_privacy_owner'::regrole AS role, to_regclass(format('public.%I', table_name)) AS oid
      FROM public.privacy_map WHERE readable
      UNION ALL
      SELECT 'interdomestik_privacy_lookup'::regrole, table_oid FROM unnest(ARRAY['public.claim_authorities',
        'public.claim_correspondence_documents', 'public.claim_documents', 'public.documents',
        'public.claim_correspondence_received_documents', 'public.policies', 'public.ai_runs',
        'public.commercial_action_idempotency']::regclass[]) table_oid
    ), named AS (
      SELECT p.polrelid, d.refobjid, d.refobjsubid FROM pg_policy p JOIN pg_depend d
        ON d.classid = 'pg_policy'::regclass AND d.objid = p.oid AND d.refclassid = 'pg_class'::regclass
      WHERE 0 = ANY (p.polroles) AND p.polcmd IN ('r', '*') AND d.refobjsubid > 0
    ), needed AS (
      SELECT r.role, r.oid FROM role_table r
      UNION SELECT e.role, n.refobjid FROM needed e JOIN named n ON n.polrelid = e.oid
    )
    SELECT e.role, n.refobjid::regclass AS relation,
      string_agg(DISTINCT quote_ident(a.attname), ', ') AS columns,
      NOT EXISTS (SELECT FROM role_table r WHERE r.role = e.role AND r.oid = n.refobjid) AS hidden
    FROM needed e JOIN named n ON n.polrelid = e.oid
    JOIN pg_attribute a ON a.attrelid = n.refobjid AND a.attnum = n.refobjsubid
    GROUP BY e.role, n.refobjid
  LOOP
    EXECUTE format('GRANT SELECT (%s) ON %s TO %s', t.columns, t.relation, t.role);
    IF t.hidden THEN
      EXECUTE format('CREATE POLICY %I ON %s AS RESTRICTIVE FOR SELECT TO %s USING (false)',
        t.role || '_hidden', t.relation, t.role);
    END IF;
  END LOOP;
END;
$existing$;

GRANT SELECT (id, tenant_id, storage_path) ON public.documents TO interdomestik_privacy_lookup;
GRANT SELECT (id, tenant_id, file_path) ON public.claim_documents TO interdomestik_privacy_lookup;
GRANT SELECT (id, tenant_id, file_url) ON public.policies TO interdomestik_privacy_lookup;
GRANT SELECT (id, tenant_id, evidence_file_path) ON public.claim_authorities TO interdomestik_privacy_lookup;
GRANT SELECT (tenant_id, correspondence_id, claim_document_id, document_file_path)
  ON public.claim_correspondence_documents TO interdomestik_privacy_lookup;
GRANT SELECT (tenant_id, correspondence_id, claim_document_id)
  ON public.claim_correspondence_received_documents TO interdomestik_privacy_lookup;
GRANT SELECT (id, tenant_id, entity_type, entity_id, document_id, request_json)
  ON public.ai_runs TO interdomestik_privacy_lookup;
GRANT SELECT (id, tenant_id, actor_user_id)
  ON public.commercial_action_idempotency TO interdomestik_privacy_lookup;
CREATE POLICY privacy_lookup_read ON public.documents FOR SELECT TO interdomestik_privacy_lookup USING (true);
CREATE POLICY privacy_lookup_read ON public.claim_documents FOR SELECT TO interdomestik_privacy_lookup USING (true);
CREATE POLICY privacy_lookup_read ON public.policies FOR SELECT TO interdomestik_privacy_lookup USING (true);
CREATE POLICY privacy_lookup_read ON public.claim_authorities FOR SELECT TO interdomestik_privacy_lookup USING (true);
CREATE POLICY privacy_lookup_read ON public.claim_correspondence_documents FOR SELECT
  TO interdomestik_privacy_lookup USING (true);
CREATE POLICY privacy_lookup_read ON public.claim_correspondence_received_documents FOR SELECT
  TO interdomestik_privacy_lookup USING (true);
CREATE POLICY privacy_lookup_read ON public.ai_runs FOR SELECT TO interdomestik_privacy_lookup USING (true);
CREATE POLICY privacy_lookup_unassigned ON public.commercial_action_idempotency FOR SELECT
  TO interdomestik_privacy_lookup USING (tenant_id IS NULL);
