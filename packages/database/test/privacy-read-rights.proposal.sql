-- PROPOSED, NOT APPROVED (WP-13c questions.md, question 18). No migration applies this text. The
-- tests of slice 1 apply it to their own scratch database, so that the owner decides about rights
-- that were seen at work. It gives reading rights only, on named columns only.
--
-- interdomestik_privacy_owner: key columns, the columns of privacy_map_links and the foreign keys
-- between member tables, plus the identity columns below, under a restrictive tenant policy.
-- interdomestik_privacy_lookup: verification keys, file holders, policy run keys and the keys
-- of unassigned commercial action records.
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
          ('user', 'email'),                    -- Verify the request proof and find address candidates.
          ('user', 'name'),                     -- Compare candidate names to the account name.
          ('user', 'role'),                     -- Stop if the account has a staff role.
          ('user', 'createdAt'),                -- Flag candidates created before the account.
          ('claim', 'case_lifecycle_state'),    -- Check that a named case can be erased.
          ('member_leads', 'first_name'),       -- Compare the first part of the candidate name.
          ('member_leads', 'last_name'),        -- Compare the last part of the candidate name.
          ('member_leads', 'email'),            -- Find candidate leads by address.
          ('member_leads', 'phone'),            -- Compare candidate phones with known leads.
          ('member_leads', 'created_at'),       -- Flag a lead created before the account.
          ('crm_leads', 'full_name'),           -- Compare the CRM candidate name.
          ('crm_leads', 'email'),               -- Find CRM lead candidates by address.
          ('crm_leads', 'phone'),               -- Compare the CRM candidate phone with known leads.
          ('crm_leads', 'created_at'),          -- Flag a CRM lead created before the account.
          ('lead_downloads', 'email'),          -- Find download candidates by address.
          ('lead_downloads', 'downloaded_at'),  -- Flag downloads that predate the account.
          ('sponsor_roster_entries', 'first_name'),       -- Compare the first part of the roster name.
          ('sponsor_roster_entries', 'last_name'),        -- Compare the last part of the roster name.
          ('sponsor_roster_entries', 'email_normalized'), -- Find roster candidates by address.
          ('sponsor_roster_entries', 'added_at'),         -- Flag a roster row that predates the account.
          ('office_registrations', 'member_name'),        -- Compare the office registration name.
          ('office_registrations', 'member_email'),       -- Find registrations by address.
          ('office_registrations', 'updated_at'),         -- Compare the registration timestamp to account creation.
          ('membership_family_members', 'name'),          -- Compare the family member name.
          ('membership_family_members', 'created_at'),    -- Flag a family record that predates the account.
          ('verification', 'identifier'),      -- Find exact address-based OTP candidates.
          ('verification', 'createdAt')        -- Flag an address candidate that predates the account.
        ) AS i(t, c) WHERE i.t = m.table_name
        UNION SELECT a.attname::text FROM pg_attribute a WHERE a.attname = 'tenant_id'
          AND a.attrelid = to_regclass(format('public.%I', m.table_name))
      ) named WHERE c IS NOT NULL) AS columns
    FROM public.privacy_map m WHERE m.readable
      -- Slice 1a only reports a no_key notice for these two tables.
      AND m.table_name NOT IN ('leads', 'webhook_events')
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

-- Cross-table references in existing PUBLIC SELECT policy expressions are evaluated with the
-- querying role's rights. These are the columns used in those subqueries. Restrictive policies
-- keep tables used solely by those subqueries closed to the command.
GRANT SELECT (id, tenant_id, is_active) ON public.branches TO interdomestik_privacy_owner;
GRANT SELECT (
  branch_id -- Match the actor's branch in the office contact and payment policies.
) ON public."user" TO interdomestik_privacy_owner;
GRANT SELECT (
  access_tenant_id, branch_id,
  "staffId", -- Match the assigned staff member in the office contact policy.
  recovery_lifecycle_state -- Match the open/closed case posture in the office contact policy.
) ON public.claim TO interdomestik_privacy_owner;
GRANT SELECT (
  status -- Match active agent attribution in the office contact policy.
) ON public.agent_clients TO interdomestik_privacy_owner;
GRANT SELECT (id, tenant_id, legal_entity_id) ON public.membership_import_lists
  TO interdomestik_privacy_owner;
GRANT SELECT (
  tenant_id, legal_entity_id, staff_user_id, sponsor_id, valid_from, valid_until, revoked_at,
  capacity, -- Check which action the assignment permits in the import list policy.
  source_key -- Match the assignment to the source of the list in that policy.
) ON public.membership_import_assignments TO interdomestik_privacy_owner;
GRANT SELECT (legal_entity_id) ON public.membership_import_rows TO interdomestik_privacy_owner;
GRANT SELECT (legal_entity_id) ON public.membership_payments TO interdomestik_privacy_owner;
GRANT SELECT (tenant_id, legal_entity_id, office_id, business_date)
  ON public.membership_office_cash_closes TO interdomestik_privacy_owner;
CREATE POLICY privacy_owner_hidden ON public.branches AS RESTRICTIVE FOR SELECT
  TO interdomestik_privacy_owner USING (false);
CREATE POLICY privacy_owner_hidden ON public.membership_import_lists AS RESTRICTIVE FOR SELECT
  TO interdomestik_privacy_owner USING (false);
CREATE POLICY privacy_owner_hidden ON public.membership_import_assignments AS RESTRICTIVE FOR SELECT
  TO interdomestik_privacy_owner USING (false);
CREATE POLICY privacy_owner_hidden ON public.membership_office_cash_closes AS RESTRICTIVE FOR SELECT
  TO interdomestik_privacy_owner USING (false);

GRANT SELECT (
  id, tenant_id,
  storage_path -- Group all holders of one stored file.
) ON public.documents TO interdomestik_privacy_lookup;
GRANT SELECT (
  id, tenant_id,
  file_path -- Match case evidence and received correspondence to the stored file.
) ON public.claim_documents TO interdomestik_privacy_lookup;
GRANT SELECT (
  id, tenant_id,
  file_url -- Match policy files to their holders and to the path actually read by each run.
) ON public.policies TO interdomestik_privacy_lookup;
GRANT SELECT (
  id, tenant_id,
  evidence_file_path -- Identify authorities that name the same stored file.
) ON public.claim_authorities TO interdomestik_privacy_lookup;
GRANT SELECT (
  tenant_id, correspondence_id, claim_document_id,
  document_file_path -- Identify correspondence that names the same stored file.
) ON public.claim_correspondence_documents TO interdomestik_privacy_lookup;
GRANT SELECT (tenant_id, correspondence_id, claim_document_id)
  ON public.claim_correspondence_received_documents TO interdomestik_privacy_lookup;
GRANT SELECT (
  id, tenant_id, entity_id, document_id,
  entity_type, -- Select the runs that produced a policy's values.
  request_json -- Read fileUrl and storagePath for holder and policy-path comparisons.
) ON public.ai_runs TO interdomestik_privacy_lookup;
GRANT SELECT (
  id,
  identifier, -- Recognize the exact verification kind and account identifier.
  value -- Match the account in a password reset or its mailbox binding.
) ON public.verification TO interdomestik_privacy_lookup;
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
CREATE POLICY privacy_lookup_read ON public.verification FOR SELECT TO interdomestik_privacy_lookup USING (true);
