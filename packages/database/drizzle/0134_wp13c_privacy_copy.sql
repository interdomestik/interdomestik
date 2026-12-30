-- WP-13c slice 1. Approval and copy, owner item 224. The release migrator applies this in one transaction.
-- Pin the original column rights before the table's row type grows.
REVOKE SELECT, INSERT ON public.privacy_requests FROM interdomestik_privacy_owner;
REVOKE SELECT ON public.privacy_requests FROM interdomestik_privacy_lookup;
GRANT SELECT (id, tenant_id, user_id, kind, proof, opened_by, opened_at, scope_run, roles_checked_by, roles_checked_at, roles_found, roles_checked_run),
  INSERT (id, tenant_id, user_id, kind, proof, opened_by, opened_at, scope_run, roles_checked_by, roles_checked_at, roles_found, roles_checked_run) ON public.privacy_requests TO interdomestik_privacy_owner;
GRANT SELECT (id, tenant_id, user_id, kind, proof, opened_by, opened_at, scope_run, roles_checked_by, roles_checked_at, roles_found, roles_checked_run) ON public.privacy_requests TO interdomestik_privacy_lookup;
--> statement-breakpoint
CREATE TABLE public."privacy_confirmations" (
	"tenant_id" text NOT NULL,
	"request_id" text NOT NULL,
	"scope_run" integer NOT NULL,
	"kind" text NOT NULL,
	"item_key" text NOT NULL,
	"digest" text NOT NULL,
	CONSTRAINT "privacy_confirmations_pk" PRIMARY KEY("tenant_id","request_id","scope_run","kind","item_key"),
	CONSTRAINT "privacy_confirmations_kind_ck" CHECK ("privacy_confirmations"."kind" in ('row', 'file', 'policy_values'))
);

--> statement-breakpoint
ALTER TABLE public."privacy_confirmations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."privacy_requests" ADD COLUMN "roles_checked_binding" text;
--> statement-breakpoint
ALTER TABLE public."privacy_requests" ADD COLUMN "state" text DEFAULT 'open' NOT NULL;
--> statement-breakpoint
ALTER TABLE public."privacy_requests" ADD COLUMN "approved_by" text;
--> statement-breakpoint
ALTER TABLE public."privacy_requests" ADD COLUMN "approved_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE public."privacy_requests" ADD COLUMN "expires_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE public."privacy_requests" ADD COLUMN "approved_scope_run" integer;
--> statement-breakpoint
ALTER TABLE public."privacy_requests" ADD COLUMN "approved_digest" text;
--> statement-breakpoint
ALTER TABLE public."privacy_requests" ADD COLUMN "export_audit_id" text;
--> statement-breakpoint
ALTER TABLE public."privacy_confirmations" ADD CONSTRAINT "privacy_confirmations_request_fk" FOREIGN KEY ("tenant_id","request_id") REFERENCES "public"."privacy_requests"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE public."privacy_requests" ADD CONSTRAINT "privacy_requests_role_binding_ck" CHECK ("privacy_requests"."roles_checked_binding" ~ '^[0-9a-f]{64}$');
--> statement-breakpoint
ALTER TABLE public.privacy_confirmations FORCE ROW LEVEL SECURITY;
GRANT SELECT (state, approved_by, approved_at, expires_at, approved_scope_run, approved_digest, export_audit_id, roles_checked_binding), UPDATE (state, approved_by, approved_at, expires_at, approved_scope_run, approved_digest, export_audit_id, roles_checked_binding)
  ON public.privacy_requests TO interdomestik_privacy_owner;
GRANT SELECT (tenant_id, request_id, scope_run, kind, item_key, digest),
  INSERT (tenant_id, request_id, scope_run, kind, item_key, digest), DELETE
  ON public.privacy_confirmations TO interdomestik_privacy_owner;
GRANT INSERT (id, tenant_id, action, entity_type, entity_id, metadata) ON public.audit_log TO interdomestik_privacy_owner;

DO $acl$
DECLARE
  installation record;
BEGIN
  FOR installation IN
    SELECT coalesce(role.rolname, 'PUBLIC') AS grantee
    FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
    LEFT JOIN pg_roles role ON role.oid = a.grantee
    WHERE c.oid = 'public.privacy_confirmations'::regclass
      AND a.grantee NOT IN (c.relowner, 'interdomestik_privacy_owner'::regrole)
  LOOP
    EXECUTE format('REVOKE ALL ON public.privacy_confirmations FROM %s',
      CASE WHEN installation.grantee = 'PUBLIC' THEN 'PUBLIC' ELSE quote_ident(installation.grantee) END);
  END LOOP;
END;
$acl$;
--> statement-breakpoint
-- One approved column and lock matrix. The whole reviewed key is used for visibility,
-- even where PostgreSQL needs UPDATE on just its first column to take a row lock.
DO $product$
DECLARE
  entry record;
  projected_columns text;
  row_key text;
  rule text;
  tenant constant text := $predicate$(SELECT current_setting('privacy.tenant', true))$predicate$;
  target constant text := $predicate$(SELECT current_setting('privacy.request', true))$predicate$;
  audit_subject constant text := $predicate$
    EXISTS (SELECT FROM public.privacy_requests r
      WHERE r.id = current_setting('privacy.request', true)
        AND audit_log.tenant_id = r.tenant_id
        AND audit_log.actor_id = r.user_id
        AND audit_log.action = 'privacy.data_deletion_requested'
        AND audit_log.entity_type = 'user' AND audit_log.entity_id = r.user_id)
  $predicate$;
BEGIN
  FOR entry IN SELECT * FROM (VALUES
      ('user', '{id}', 'S', '{consent_at,emailVerified,marketing_opt_in,member_number,referral_code,residence_country}'),
      ('account', '{id}', 'U', '{createdAt,providerId}'),
      ('session', '{id}', 'U', '{createdAt,expiresAt,ipAddress,userAgent}'),
      ('legal_acceptances', '{id}', 'T', '{accepted_at,document_kind,document_version,locale}'),
      ('subscriptions', '{id}', 'T', '{cancel_at_period_end,canceled_at,created_at,current_period_end,current_period_start,plan_key,status}'),
      ('membership_periods', '{id}', 'T', '{ends_before,starts_on}'),
      ('membership_cards', '{id}', 'T', '{card_number,expires_at,issued_at,revoked_at,status}'),
      ('membership_sales', '{id}', 'TC', '{amount_mkd_minor,channel,due_on,kind,plan_members_included,plan_tier,price_currency,price_minor,sold_at,sold_on,voided_at}'),
      ('membership_payments', '{id}', 'TC', '{amount_mkd_minor,channel,document_number,document_series,document_type,fiscal_number,fiscal_series,issued_at}'),
      ('billing_invoices', '{id}', 'T', '{amount_total,created_at,currency_code,provider,status}'),
      ('membership_renewal_notices', '{id}', 'T', '{period_end,state,terminal_at}'),
      ('membership_import_rows', '{id}', 'T', '{evidence_class,member_verified_at,origin,source_paid_through}'),
      ('office_registrations', '{id}', 'TC', '{state}'),
      ('sponsor_roster_entries', '{id}', 'TC', '{left_company_at,opted_out_at}'),
      ('member_leads', '{id}', 'TC', '{company_name,lead_kind,notes,status,updated_at}'),
      ('crm_leads', '{id}', 'TC', '{company_name,notes,stage,type,updated_at}'),
      ('lead_downloads', '{id}', 'TC', '{marketing_opt_in,resource_code}'),
      ('membership_family_members', '{id}', 'T', '{relationship}'),
      ('user_notification_preferences', '{id}', 'T', '{email_claim_updates,email_marketing,email_newsletter,in_app_all,push_claim_updates,push_messages}'),
      ('user_locale_preferences', '{tenant_id,user_id}', 'T', '{locale}'),
      ('push_subscriptions', '{id}', 'T', '{created_at,user_agent}'),
      ('notifications', '{id}', 'T', '{content,created_at,is_read,title,type}'),
      ('nps_survey_responses', '{id}', 'T', '{comment,created_at,score}'),
      ('engagement_email_sends', '{id}', 'T', '{sent_at,status,template_key}'),
      ('email_campaign_logs', '{id}', 'T', '{campaign_id,sent_at}'),
      ('notification_deliveries', '{id}', 'T', '{channel,kind,sent_at,state}'),
      ('free_start_drafts', '{id}', 'T', '{category,counterparty,created_at,desired_outcome,incident_date,issue_type,summary,updated_at}'),
      ('claim', '{id}', 'T', '{amount,category,claim_number,companyName,createdAt,currency,description,incident_country_code,title,updatedAt}'),
      ('claim_case_fields', '{tenant_id,claim_id}', 'T', '{case_follow_up_at,coverage_verification_status,insurance_proof_reference,other_vehicle_country_code,outside_handling_party}'),
      ('claim_messages', '{id}', 'T', '{content,created_at,is_internal}'),
      ('claim_stage_history', '{id}', 'T', '{created_at,from_status,is_public,to_status}'),
      ('claim_documents', '{id}', 'TF', '{bucket,file_path,file_size,file_type,name}'),
      ('claim_information_requests', '{id}', 'T', '{due_at,explanation_for_member,requested_information}'),
      ('claim_authorities', '{id}', 'T', '{expires_at,granted_at,kind,purpose,revoked_at,scope}'),
      ('claim_correspondence', '{id}', 'T', '{body,channel,direction,occurred_at,party_organisation}'),
      ('claim_escalation_agreements', '{id}', 'T', '{accepted_at,created_at,decision_type,decline_reason_code,signed_at,terms_version}'),
      ('claim_document_ai_extraction_consents', '{id}', 'T', '{consent_type,granted_at,locale,privacy_version,processing_purpose,recorded_at,status,withdrawn_at}'),
      ('policies', '{id}', 'TF', '{analysis_json,created_at,file_url,policy_number,provider}'),
      ('support_handoffs', '{id}', 'T', '{close_reason,created_at,member_reply,message,public_response,reassign_reason,status,subject}'),
      ('office_agent_contact_requests', '{id}', 'T', '{created_at,outcome}'),
      ('service_requests', '{id}', 'T', '{requested_at,service_code,status}'),
      ('service_usage', '{id}', 'T', '{service_code,used_at}'),
      ('partner_discount_usage', '{id}', 'T', '{partner_name,used_at}'),
      ('referrals', '{id}', 'T', '{created_at,status}'),
      ('member_referral_rewards', '{id}', 'T', '{currency_code,reward_cents,status}'),
      ('document_access_log', '{id}', 'T', '{access_type,accessed_at,ip_address}'),
      ('audit_log', '{id}', 'H', '{action,created_at,metadata}'),
      ('member_notes', '{id}', 'T', '{content,created_at,type}'),
      ('member_activities', '{id}', 'T', '{description,subject,type}'),
      ('documents', '{id}', 'TF', '{deleted_at,file_name,file_size,mime_type,storage_path}'),
      ('lead_payment_attempts', '{id}', 'TC', '{amount,currency,method,status,updated_at,verification_note}')
  ) AS approved(relation, keys, predicate, columns)
  LOOP
    IF NOT EXISTS (SELECT FROM pg_class c
      WHERE c.oid = to_regclass(format('public.%I', entry.relation)) AND c.relrowsecurity
        AND c.relowner <> 'interdomestik_privacy_owner'::regrole) THEN
      RAISE EXCEPTION 'Privacy copy product posture rejected';
    END IF;
    SELECT string_agg(quote_ident(k), ', ' ORDER BY ord) INTO projected_columns
      FROM unnest(entry.columns::text[]) WITH ORDINALITY AS fields(k, ord);
    SELECT string_agg(format('%I.%I::text', entry.relation, k), ', ' ORDER BY ord) INTO row_key
      FROM unnest(entry.keys::text[]) WITH ORDINALITY AS fields(k, ord);
    EXECUTE format('GRANT SELECT (%s), UPDATE (%I) ON public.%I TO interdomestik_privacy_owner',
      projected_columns, (entry.keys::text[])[1], entry.relation);
    rule := CASE left(entry.predicate, 1)
      WHEN 'S' THEN format('EXISTS (SELECT FROM public.privacy_requests r
        WHERE r.id = %s AND r.tenant_id = %s AND ("user".tenant_id, "user".id) = (r.tenant_id, r.user_id))',
        target, tenant)
      ELSE format('EXISTS (SELECT FROM public.privacy_scope_rows s
        WHERE s.tenant_id = %s AND s.request_id = %s AND s.table_name = %L
          AND s.row_key = ARRAY[%s] AND (s.own %s))',
        tenant, target, entry.relation, row_key,
        CASE WHEN right(entry.predicate, 1) = 'C' OR entry.relation = 'membership_family_members'
          THEN 'OR s.action = ''confirm'' ' ELSE '' END)
    END;
    IF entry.predicate = 'U' THEN
      rule := rule || format(' AND EXISTS (SELECT FROM public.privacy_requests r
        JOIN public."user" u ON (u.tenant_id, u.id) = (r.tenant_id, r.user_id)
        WHERE r.id = %s AND r.tenant_id = %s AND %I."userId" = r.user_id)',
        target, tenant, entry.relation);
    ELSIF entry.predicate <> 'S' THEN
      rule := rule || format(' AND %I.tenant_id = %s', entry.relation, tenant);
    END IF;
    IF entry.relation = 'claim' THEN
      rule := rule || format(' AND EXISTS (SELECT FROM public.privacy_request_cases k
        WHERE (k.tenant_id, k.request_id, k.claim_id) = (claim.tenant_id, %s, claim.id))', target);
    END IF;
    IF entry.predicate = 'H' THEN rule := rule || ' AND ' || audit_subject; END IF;
    EXECUTE format('CREATE POLICY privacy_owner_lock ON public.%I FOR UPDATE
      TO interdomestik_privacy_owner USING (%s) WITH CHECK (false)', entry.relation, rule);
    EXECUTE format('CREATE POLICY privacy_owner_lock_only ON public.%I AS RESTRICTIVE FOR UPDATE
      TO interdomestik_privacy_owner USING (%s) WITH CHECK (false)', entry.relation, rule);
  END LOOP;
  EXECUTE format('CREATE POLICY privacy_owner_audit_subject ON public.audit_log AS RESTRICTIVE FOR SELECT
    TO interdomestik_privacy_owner USING (%s)', audit_subject);
END;
$product$;
--> statement-breakpoint
CREATE POLICY privacy_confirmation_read ON public.privacy_confirmations FOR SELECT
  TO interdomestik_privacy_owner USING (EXISTS (
    SELECT FROM public.privacy_requests r WHERE (r.tenant_id, r.id, r.scope_run) =
      (privacy_confirmations.tenant_id, privacy_confirmations.request_id, privacy_confirmations.scope_run)
      AND r.tenant_id = current_setting('privacy.tenant', true)
      AND r.id = current_setting('privacy.request', true)
  ));
CREATE POLICY privacy_confirmation_write ON public.privacy_confirmations FOR INSERT
  TO interdomestik_privacy_owner WITH CHECK (EXISTS (
    SELECT FROM public.privacy_requests r WHERE (r.tenant_id, r.id, r.approved_scope_run) =
      (privacy_confirmations.tenant_id, privacy_confirmations.request_id, privacy_confirmations.scope_run)
      AND r.tenant_id = current_setting('privacy.tenant', true)
      AND r.id = current_setting('privacy.request', true)
      AND r.scope_run = r.approved_scope_run AND r.state = 'approved' AND r.approved_by = session_user
  ));
CREATE POLICY privacy_confirmation_replace ON public.privacy_confirmations FOR DELETE
  TO interdomestik_privacy_owner USING (EXISTS (
    SELECT FROM public.privacy_requests r WHERE (r.tenant_id, r.id) =
      (privacy_confirmations.tenant_id, privacy_confirmations.request_id)
      AND r.tenant_id = current_setting('privacy.tenant', true)
      AND r.id = current_setting('privacy.request', true)
  ));
--> statement-breakpoint
DO $audit$
DECLARE
  rule constant text := $predicate$
    EXISTS (SELECT FROM public.privacy_requests r
      WHERE r.id = current_setting('privacy.request', true)
        AND r.tenant_id = current_setting('privacy.tenant', true)
        AND audit_log.tenant_id = r.tenant_id AND audit_log.entity_id = r.user_id
        AND audit_log.entity_type = 'user' AND audit_log.action = 'privacy.export_executed'
        AND r.state = 'exported' AND audit_log.id = r.export_audit_id
        AND jsonb_typeof(audit_log.metadata) = 'object'
        AND audit_log.metadata - ARRAY['request','method','counts'] = '{}'::jsonb
        AND audit_log.metadata -> 'request' = to_jsonb(r.id)
        AND audit_log.metadata -> 'method' = '"command"'::jsonb
        AND jsonb_typeof(audit_log.metadata -> 'counts') = 'object'
        AND CASE WHEN jsonb_typeof(audit_log.metadata -> 'counts') = 'object' THEN
          (SELECT count(*) = 55 AND bool_and(name = ANY (ARRAY[
      'account', 'sign_in_methods', 'sessions', 'legal_acceptances', 'subscriptions', 'membership_periods',
      'membership_cards', 'membership_sales', 'membership_payments', 'invoices', 'renewal_notices', 'imported_membership',
      'office_registration', 'company_list', 'first_contact', 'sales_contact', 'downloads', 'family_members',
      'notification_settings', 'language', 'push_devices', 'notifications', 'survey_answers', 'service_emails',
      'campaign_emails', 'deliveries', 'saved_drafts', 'cases', 'case_facts', 'case_messages',
      'case_history', 'case_documents', 'case_requests', 'case_authorities', 'case_correspondence', 'case_agreements',
      'document_reading_consents', 'policies', 'help_requests', 'contact_requests', 'service_requests', 'services_used',
      'partner_discounts', 'referrals', 'referral_rewards', 'document_views', 'own_actions', 'notes_for_review',
      'activities_for_review', 'documents', 'first_payments', 'help_reasons_for_review', 'contact_notes_for_review', 'files',
      'notices'
          ]) AND jsonb_typeof(value) = 'number' AND value::text ~ '^(0|[1-9][0-9]*)$')
            FROM jsonb_each(audit_log.metadata -> 'counts') AS part(name, value))
          ELSE false END)
  $predicate$;
BEGIN
  EXECUTE format('CREATE POLICY privacy_owner_export_receipt ON public.audit_log FOR INSERT
    TO interdomestik_privacy_owner WITH CHECK (%s)', rule);
  EXECUTE format('CREATE POLICY privacy_owner_export_receipt_only ON public.audit_log AS RESTRICTIVE FOR INSERT
    TO interdomestik_privacy_owner WITH CHECK (%s)', rule);
END;
$audit$;
--> statement-breakpoint
-- The update names no source column. Its temporary UPDATE policy is the row selector,
-- so a forced-RLS migration owner does not need a separate SELECT policy.
DO $inventory$
DECLARE
  previous_row_security constant text := current_setting('row_security');
  changed bigint;
BEGIN
  PERFORM set_config('row_security', 'on', true);
  EXECUTE format('CREATE POLICY privacy_copy_map_update ON public.privacy_map FOR UPDATE
    TO %I USING (table_name = ''privacy_requests'') WITH CHECK (table_name = ''privacy_requests'')', current_user);
  EXECUTE format('CREATE POLICY privacy_copy_map_insert ON public.privacy_map FOR INSERT
    TO %I WITH CHECK (table_name = ''privacy_confirmations'')', current_user);
  -- The first-build reader applies this exact replacement too.
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    UPDATE public.privacy_map SET text_columns = ARRAY['id','tenant_id','user_id','kind','proof','opened_by',
      'roles_checked_by','roles_checked_binding','state','approved_by','approved_digest','export_audit_id']
    WHERE table_name = 'privacy_requests';
  ELSE
    UPDATE public.privacy_map SET text_columns = ARRAY['id','tenant_id','user_id','kind','proof','opened_by',
      'roles_checked_by','roles_checked_binding','state','approved_by','approved_digest','export_audit_id'];
  END IF;
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 1 THEN RAISE EXCEPTION 'Privacy request inventory update rejected'; END IF;
  PERFORM set_config('privacy.copy_map_row_security', previous_row_security, true);
END;
$inventory$;
--> statement-breakpoint
INSERT INTO public.privacy_map (table_name, holds, action, readable, no_key, step, key_columns, entity_names, text_columns) VALUES
  ('privacy_confirmations', 'command', 'keep', false, false, 0, '{}', '{}', '{tenant_id,request_id,kind,item_key,digest}');
--> statement-breakpoint
DO $inventory_cleanup$
DECLARE
  previous_row_security constant text := current_setting('privacy.copy_map_row_security', true);
BEGIN
  IF previous_row_security IS NULL OR previous_row_security NOT IN ('on', 'off') THEN
    RAISE EXCEPTION 'WP-13c privacy inventory must run in one transaction';
  END IF;
  DROP POLICY privacy_copy_map_update ON public.privacy_map;
  DROP POLICY privacy_copy_map_insert ON public.privacy_map;
  IF EXISTS (SELECT FROM pg_policy WHERE polrelid = 'public.privacy_map'::regclass
    AND polname IN ('privacy_copy_map_update', 'privacy_copy_map_insert')) THEN
    RAISE EXCEPTION 'WP-13c privacy inventory left a temporary policy';
  END IF;
  PERFORM set_config('row_security', previous_row_security, true);
  PERFORM set_config('privacy.copy_map_row_security', '', true);
END;
$inventory_cleanup$;
--> statement-breakpoint
-- Expand the lookup's private path binding before installing the owner routines.
DO $file_holders$
DECLARE
  routine constant regprocedure := 'public.privacy_file_holders(text)';
  definition constant text := pg_get_functiondef(routine);
  migration_owner constant name := current_user;
  lookup constant name := 'interdomestik_privacy_lookup';
  temporary_member constant boolean := NOT pg_has_role(migration_owner, lookup, 'SET');
  temporary_create constant boolean := NOT has_schema_privilege(lookup, 'public', 'CREATE');
  prior_acl constant aclitem[] := (SELECT proacl FROM pg_proc WHERE oid = routine);
  anchor constant text := $anchor$    SELECT path FROM classified WHERE in_scope OR (source = 'ai_runs' AND folder = 'account')$anchor$;
  replacement constant text := $path$    SELECT c.path FROM classified c
    WHERE c.in_scope
       OR (c.source = 'ai_runs' AND c.folder = 'account')
       OR (c.source = 'documents' AND c.tenant_id = c.home
           AND EXISTS (
             SELECT FROM public.privacy_scope_rows w
             WHERE (w.tenant_id,w.request_id,w.table_name,w.row_key)
                 = (c.home,c.request_id,'documents',c.key)
               AND NOT w.own AND w.action = 'confirm'
               AND w.parent_table = 'lead_payment_attempts'))$path$;
BEGIN
  IF md5(definition) IS DISTINCT FROM 'd811f60c4a683593d71f9939717d4da8'
    OR length(definition) - length(replace(definition, anchor, '')) <> length(anchor)
    OR NOT EXISTS (SELECT FROM pg_proc WHERE oid = routine AND proowner = lookup::regrole
      AND prosecdef AND provolatile = 's' AND proconfig = ARRAY['search_path=pg_catalog, pg_temp', 'row_security=on'])
  THEN RAISE EXCEPTION 'Privacy file holders preimage rejected'; END IF;
  IF temporary_member THEN
    IF EXISTS (SELECT FROM pg_auth_members WHERE roleid = lookup::regrole
      AND member = migration_owner::regrole AND grantor = migration_owner::regrole)
    THEN RAISE EXCEPTION 'Privacy file holders membership preimage rejected'; END IF;
    GRANT interdomestik_privacy_lookup TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
  END IF;
  IF temporary_create THEN GRANT CREATE ON SCHEMA public TO interdomestik_privacy_lookup; END IF;
  SET LOCAL ROLE interdomestik_privacy_lookup;
  EXECUTE replace(definition, anchor, replacement);
  EXECUTE format('SET LOCAL ROLE %I', migration_owner);
  IF temporary_create THEN REVOKE CREATE ON SCHEMA public FROM interdomestik_privacy_lookup; END IF;
  IF temporary_member THEN
    REVOKE interdomestik_privacy_lookup FROM CURRENT_USER GRANTED BY CURRENT_USER;
  END IF;
  IF (NOT temporary_create) IS DISTINCT FROM has_schema_privilege(lookup, 'public', 'CREATE')
    OR (NOT temporary_member) IS DISTINCT FROM pg_has_role(migration_owner, lookup, 'SET')
    OR NOT EXISTS (SELECT FROM pg_proc WHERE oid = routine AND proowner = lookup::regrole
      AND proacl IS NOT DISTINCT FROM prior_acl AND prosecdef AND provolatile = 's'
      AND proconfig = ARRAY['search_path=pg_catalog, pg_temp', 'row_security=on'])
    OR pg_get_functiondef(routine) IS DISTINCT FROM replace(definition, anchor, replacement)
  THEN RAISE EXCEPTION 'Privacy file holders posture changed'; END IF;
END;
$file_holders$;
--> statement-breakpoint
-- Limit routine installation to the privacy owner and restore the migration principal's posture.
DO $owner_install$
DECLARE
  temporary_member constant boolean := NOT pg_has_role(current_user, 'interdomestik_privacy_owner', 'SET');
BEGIN
  IF has_schema_privilege('interdomestik_privacy_owner', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'Privacy copy owner preimage rejected';
  END IF;
  PERFORM set_config('privacy.copy_migration_owner', current_user, true);
  PERFORM set_config('privacy.copy_temporary_member', temporary_member::text, true);
  PERFORM set_config('privacy.copy_migration_row_security', current_setting('row_security'), true);
  IF temporary_member THEN
    GRANT interdomestik_privacy_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
  END IF;
  GRANT CREATE ON SCHEMA public TO interdomestik_privacy_owner;
  -- Inside the block: the release migrator refuses session commands between statements.
  SET LOCAL ROLE interdomestik_privacy_owner;
  SET LOCAL row_security = on;
END;
$owner_install$;
--> statement-breakpoint
DO $classifier$
DECLARE
  routine constant regprocedure := 'public.privacy_map_gaps()';
  definition constant text := pg_get_functiondef(routine);
  anchor constant text := $anchor$      ('claim_counters', '{tenant_id}', 'tenants', '{id}'),$anchor$;
  classification constant text := $key$
      ('privacy_confirmations', '{tenant_id,request_id}', 'privacy_requests', '{tenant_id,id}'),$key$;
  prior_acl constant aclitem[] := (SELECT proacl FROM pg_proc WHERE oid = routine);
BEGIN
  IF md5(definition) IS DISTINCT FROM 'f5f0c7ac2e0aaf0335f15649fa1789c6'
    OR NOT EXISTS (SELECT FROM pg_proc WHERE oid = routine AND proowner = current_user::regrole
      AND NOT prosecdef AND proconfig = ARRAY['search_path=pg_catalog, pg_temp'])
    OR length(definition) - length(replace(definition, anchor, '')) <> length(anchor) THEN
    RAISE EXCEPTION 'Privacy map gap classifier preimage rejected';
  END IF;
  EXECUTE replace(definition, anchor, anchor || classification);
  IF EXISTS (SELECT FROM public.privacy_map_gaps()) THEN
    RAISE EXCEPTION 'MAP_INCOMPLETE';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_proc WHERE oid = routine AND proowner = current_user::regrole
    AND proacl IS NOT DISTINCT FROM prior_acl AND NOT prosecdef
    AND proconfig = ARRAY['search_path=pg_catalog, pg_temp']) THEN
    RAISE EXCEPTION 'Privacy map gap classifier posture changed';
  END IF;
END;
$classifier$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.privacy_entry_failure(p_code text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  refusal text := CASE p_code
    WHEN 'P1301' THEN 'REQUEST_STATE'
    WHEN 'P1303' THEN 'ISOLATION'
    WHEN 'P1304' THEN 'OPEN_TRANSACTION'
    WHEN 'P1305' THEN 'LOGGING'
    WHEN 'P1306' THEN 'IDENTITY'
    WHEN 'P1307' THEN 'STAFF_ACCOUNT'
    WHEN 'P1309' THEN 'CASE_NOT_CLOSED_OR_NOT_THEIRS'
    WHEN 'P1314' THEN 'MAP_INCOMPLETE'
    WHEN 'P1315' THEN 'ROLE_CHECK_OPEN'
    WHEN 'P1316' THEN 'SCOPE_LIMIT'
    WHEN 'P1317' THEN 'SAME_LOGIN'
    WHEN 'P1318' THEN 'RESULT_CHANGED'
  END;
BEGIN
  IF refusal IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE = refusal, ERRCODE = p_code;
  END IF;
  RAISE EXCEPTION 'FAILED %', p_code USING ERRCODE = 'P1399';
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.privacy_scope(p_request text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on
AS $$
DECLARE
  request public.privacy_requests;
  link record;
  changed_rows bigint;
  changed_in_pass boolean;
  named_only boolean := false;
  pass integer := 0;
BEGIN
  -- A new scope: a hand check of an earlier one no longer counts. Two scopes wait for each other.
  UPDATE public.privacy_requests SET scope_run = scope_run + 1, roles_checked_run = NULL, roles_checked_binding = NULL
    WHERE id = p_request RETURNING * INTO STRICT request;
  DELETE FROM public.privacy_scope_rows WHERE request_id = request.id;
  INSERT INTO public.privacy_scope_rows
    VALUES (request.tenant_id, request.id, 'user', ARRAY[request.user_id], 'erase', true, 'id', 'user');
  INSERT INTO public.privacy_scope_rows
    SELECT request.tenant_id, request.id, 'verification', ARRAY[v.id], 'delete', true, 'identifier', 'user'
    FROM public.privacy_verification_keys(request.user_id) v;
  INSERT INTO public.privacy_scope_rows
    SELECT request.tenant_id, request.id, u.table_name, u.row_key, 'keep', true, 'actor_user_id', 'user'
    FROM public.privacy_unassigned(request.user_id) u;

  LOOP
    pass := pass + 1;
    changed_in_pass := false;
    FOR link IN
      SELECT l.table_name, l.column_name, l.parent_table, l.type_column, l.mode, m.step, m.action, m.key_columns
      FROM public.privacy_map_links l JOIN public.privacy_map m USING (table_name)
      WHERE NOT named_only
      UNION ALL
      SELECT f.table_name, f.column_name, f.parent_table, NULL, 'named', 32767, 'keep', m.key_columns
      FROM public.privacy_foreign_keys() f JOIN public.privacy_map m USING (table_name)
      WHERE named_only
      ORDER BY step, table_name, column_name, parent_table
    LOOP
      EXECUTE format($select$
        INSERT INTO public.privacy_scope_rows AS kept
        SELECT DISTINCT ON (4) $1, $2, %1$L, ARRAY[%2$s], CASE WHEN %3$s THEN %4$L ELSE 'keep' END,
          %5$L::boolean, %6$L, parent.table_name
        FROM public.%1$I child
        JOIN public.privacy_scope_rows parent ON parent.tenant_id = $1 AND parent.request_id = $2 AND parent.own
          AND parent.row_key[1] = child.%6$I::text AND %7$s
        WHERE %8$s
        ORDER BY 4, CASE WHEN %3$s THEN 0 ELSE 1 END
        ON CONFLICT (tenant_id, request_id, table_name, row_key) DO UPDATE
          SET action = EXCLUDED.action, key_column = EXCLUDED.key_column, parent_table = EXCLUDED.parent_table
          WHERE EXCLUDED.own AND kept.action = 'keep' AND EXCLUDED.action <> 'keep'
      $select$,
        link.table_name,
        (SELECT string_agg(format('child.%I::text', k), ', ' ORDER BY n)
          FROM unnest(link.key_columns) WITH ORDINALITY AS keys(k, n)),
        CASE link.mode
          WHEN 'row' THEN 'true'
          WHEN 'inherit' THEN 'parent.action <> ''keep'''
          WHEN 'case' THEN 'parent.table_name = ''claim'' AND parent.action <> ''keep'''
          WHEN 'person' THEN '''user'' IN (parent.table_name, parent.parent_table)'
          WHEN 'approved' THEN 'EXISTS (SELECT FROM public.privacy_request_cases a
            WHERE (a.tenant_id, a.request_id, a.claim_id) = ($1, $2, child.id))'
          ELSE 'false' END,
        link.action, link.mode <> 'named', link.column_name,
        CASE WHEN link.type_column IS NULL THEN format('parent.table_name = %L', link.parent_table)
          ELSE format('EXISTS (SELECT FROM public.privacy_map m WHERE m.table_name = parent.table_name
            AND child.%I::text = ANY (m.entity_names))', link.type_column) END,
        CASE WHEN EXISTS (SELECT FROM pg_attribute WHERE attname = 'tenant_id' AND NOT attisdropped
          AND attrelid = to_regclass(format('public.%I', link.table_name)))
          THEN 'child.tenant_id = $1' ELSE 'true' END
      ) USING request.tenant_id, request.id;
      GET DIAGNOSTICS changed_rows = ROW_COUNT;
      changed_in_pass := changed_in_pass OR changed_rows > 0;
    END LOOP;
    EXIT WHEN named_only;
    IF NOT changed_in_pass THEN
      INSERT INTO public.privacy_scope_rows
        SELECT request.tenant_id, request.id, u.table_name, u.row_key, 'confirm', false, 'address', 'user'
        FROM public.privacy_unproven(request.id) u WHERE NOT u.other_account
        ON CONFLICT DO NOTHING;
      -- Record eligible children as candidates. Only a valid lead confirmation releases
      -- the money records. File rows record withholding and never qualify as proven.
      INSERT INTO public.privacy_scope_rows
        SELECT request.tenant_id, request.id, 'lead_payment_attempts', ARRAY[a.id],
          'confirm', false, 'lead_id', 'member_leads'
        FROM public.lead_payment_attempts a JOIN public.privacy_scope_rows parent
          ON (parent.tenant_id, parent.request_id, parent.table_name, parent.row_key, parent.action)
            = (a.tenant_id, request.id, 'member_leads', ARRAY[a.lead_id], 'confirm')
        WHERE a.tenant_id = request.tenant_id
        ON CONFLICT DO NOTHING;
      INSERT INTO public.privacy_scope_rows
        SELECT request.tenant_id, request.id, 'membership_sales', ARRAY[a.id],
          'confirm', false, 'lead_id', 'member_leads'
        FROM public.membership_sales a JOIN public.privacy_scope_rows parent
          ON (parent.tenant_id, parent.request_id, parent.table_name, parent.row_key, parent.action)
            = (a.tenant_id, request.id, 'member_leads', ARRAY[a.lead_id], 'confirm')
        WHERE a.tenant_id = request.tenant_id AND a.member_user_id IS NULL
        ON CONFLICT DO NOTHING;
      INSERT INTO public.privacy_scope_rows
        SELECT request.tenant_id, request.id, 'membership_payments', ARRAY[a.id::text],
          'confirm', false, 'sale_id', 'membership_sales'
        FROM public.membership_payments a JOIN public.privacy_scope_rows parent
          ON (parent.tenant_id, parent.request_id, parent.table_name, parent.row_key, parent.action)
            = (a.tenant_id, request.id, 'membership_sales', ARRAY[a.sale_id], 'confirm')
        WHERE a.tenant_id = request.tenant_id
        ON CONFLICT DO NOTHING;
      INSERT INTO public.privacy_scope_rows
        SELECT request.tenant_id, request.id, 'documents', ARRAY[d.id],
          'confirm', false, 'entity_id', 'lead_payment_attempts'
        FROM public.documents d JOIN public.privacy_scope_rows parent
          ON (parent.tenant_id, parent.request_id, parent.table_name, parent.row_key, parent.action)
            = (d.tenant_id, request.id, 'lead_payment_attempts', ARRAY[d.entity_id], 'confirm')
        WHERE d.tenant_id = request.tenant_id AND d.entity_type = 'payment_attempt' AND d.deleted_at IS NULL
        ON CONFLICT DO NOTHING;
      named_only := true;
    ELSIF pass = 64 THEN
      RAISE EXCEPTION 'SCOPE_LIMIT' USING ERRCODE = 'P1316';
    END IF;
  END LOOP;
END;
$$;
--> statement-breakpoint
DROP FUNCTION public.privacy_use_role_check(text);
CREATE FUNCTION public.privacy_use_role_check(p_request text, p_scope_run integer, p_step text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on SET lock_timeout = '5s'
AS $$
DECLARE
  initial_request public.privacy_requests;
  checked_request public.privacy_requests;
  challenge uuid;
  expected_binding text;
  deadline timestamptz;
  account_role text;
  account_proof text;
BEGIN
  IF current_setting('log_parameter_max_length') <> '0'
    OR current_setting('log_parameter_max_length_on_error') <> '0'
    OR current_setting('log_min_messages') NOT IN ('warning', 'error', 'log', 'fatal', 'panic')
    OR coalesce(nullif(current_setting('auto_explain.log_nested_statements', true), ''), 'off') <> 'off'
    OR (coalesce(nullif(current_setting('auto_explain.log_min_duration', true), ''), '-1') <> '-1'
      AND coalesce(nullif(current_setting('auto_explain.log_parameter_max_length', true), ''), '-1') <> '0')
  THEN RAISE EXCEPTION 'LOGGING' USING ERRCODE = 'P1305'; END IF;
  IF NOT EXISTS (SELECT FROM pg_settings WHERE name = 'statement_timeout'
    AND setting::integer BETWEEN 1 AND 180000) THEN
    RAISE EXCEPTION 'REQUEST_STATE' USING ERRCODE = 'P1301';
  END IF;
  SELECT * INTO initial_request FROM public.privacy_requests WHERE id = p_request;
  IF NOT FOUND OR initial_request.kind <> 'export' OR p_step IS NULL OR p_step NOT IN ('approve', 'export') THEN
    RAISE EXCEPTION 'REQUEST_STATE' USING ERRCODE = 'P1301';
  END IF;
  IF p_scope_run IS DISTINCT FROM initial_request.scope_run OR p_scope_run <= 0 THEN
    RAISE EXCEPTION 'ROLE_CHECK_OPEN' USING ERRCODE = 'P1315';
  END IF;

  SELECT u.role, encode(sha256(convert_to(initial_request.id || ':' || lower(btrim(u.email)), 'UTF8')), 'hex')
    INTO account_role, account_proof FROM public."user" u
    WHERE (u.tenant_id, u.id) = (initial_request.tenant_id, initial_request.user_id)
    FOR UPDATE OF u;
  IF NOT FOUND OR account_proof IS DISTINCT FROM initial_request.proof THEN
    RAISE EXCEPTION 'IDENTITY' USING ERRCODE = 'P1306';
  END IF;
  IF account_role IS NULL OR account_role NOT IN ('member', 'user') THEN
    RAISE EXCEPTION 'STAFF_ACCOUNT' USING ERRCODE = 'P1307';
  END IF;
  PERFORM public.privacy_stops(p_request);

  challenge := gen_random_uuid();
  expected_binding := encode(sha256(convert_to(jsonb_build_array('wp13c-role-v1',
    initial_request.tenant_id, initial_request.user_id, initial_request.id,
    p_scope_run, p_step, challenge)::text, 'UTF8')), 'hex');
  deadline := clock_timestamp() + interval '120 seconds';
  RAISE INFO 'PRIVACY_ROLE_CHALLENGE %', challenge;
  LOOP
    IF clock_timestamp() >= deadline THEN
      RAISE EXCEPTION 'ROLE_CHECK_OPEN' USING ERRCODE = 'P1315';
    END IF;
    -- VOLATILE takes a fresh snapshot on each iteration. Do not lock the request while waiting.
    SELECT * INTO checked_request FROM public.privacy_requests WHERE id = p_request;
    IF NOT FOUND OR checked_request.scope_run IS DISTINCT FROM p_scope_run
      OR (checked_request.tenant_id, checked_request.user_id, checked_request.kind, checked_request.proof)
        IS DISTINCT FROM (initial_request.tenant_id, initial_request.user_id, initial_request.kind, initial_request.proof)
    THEN RAISE EXCEPTION 'ROLE_CHECK_OPEN' USING ERRCODE = 'P1315'; END IF;
    EXIT WHEN checked_request.roles_checked_binding = expected_binding;
    IF checked_request.roles_checked_at >= deadline - interval '120 seconds'
      AND checked_request.roles_found IS DISTINCT FROM 0 THEN
      RAISE EXCEPTION 'STAFF_ACCOUNT' USING ERRCODE = 'P1307';
    END IF;
    PERFORM pg_sleep(0.05);
  END LOOP;

  SELECT * INTO checked_request FROM public.privacy_requests WHERE id = p_request FOR UPDATE;
  IF NOT FOUND OR clock_timestamp() >= deadline OR checked_request.scope_run IS DISTINCT FROM p_scope_run
    OR checked_request.roles_checked_run IS DISTINCT FROM p_scope_run
    OR checked_request.roles_found IS DISTINCT FROM 0
    OR checked_request.roles_checked_binding IS DISTINCT FROM expected_binding
    OR checked_request.roles_checked_at IS NULL
    OR checked_request.roles_checked_at < deadline - interval '120 seconds'
    OR checked_request.roles_checked_at >= deadline
    OR checked_request.roles_checked_by IS NULL
    OR checked_request.roles_checked_by = checked_request.opened_by
    OR (p_step = 'approve' AND checked_request.roles_checked_by <> session_user)
    OR (p_step = 'export' AND checked_request.roles_checked_by = session_user)
    OR NOT EXISTS (SELECT FROM pg_roles r WHERE r.rolname = checked_request.roles_checked_by
      AND r.rolcanlogin AND pg_has_role(r.oid, 'interdomestik_privacy_approver', 'USAGE'))
    OR (checked_request.tenant_id, checked_request.user_id, checked_request.kind, checked_request.proof)
      IS DISTINCT FROM (initial_request.tenant_id, initial_request.user_id, initial_request.kind, initial_request.proof)
  THEN RAISE EXCEPTION 'ROLE_CHECK_OPEN' USING ERRCODE = 'P1315'; END IF;
  UPDATE public.privacy_requests SET roles_checked_binding = NULL, roles_checked_run = NULL
    WHERE (id, tenant_id, scope_run, roles_checked_binding) =
      (p_request, checked_request.tenant_id, p_scope_run, expected_binding);
  IF NOT FOUND THEN RAISE EXCEPTION 'ROLE_CHECK_OPEN' USING ERRCODE = 'P1315'; END IF;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.privacy_record_role_check(p_request text, p_scope_run integer, p_found integer)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on
SET lock_timeout = '5s'
AS $$
DECLARE
  request public.privacy_requests;
  clears boolean;
BEGIN
  PERFORM public.privacy_session(p_request);
  PERFORM set_config('privacy.tenant',
    (SELECT r.tenant_id FROM public.privacy_requests r WHERE r.id = p_request), true);
  -- A finding must outlast a review's lock, including when that review rolls back.
  IF p_found IS DISTINCT FROM 0 THEN
    PERFORM set_config('lock_timeout', '0', true);
  END IF;
  SELECT * INTO request FROM public.privacy_requests WHERE id = p_request FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REQUEST_STATE' USING ERRCODE = 'P1301'; END IF;
  clears := p_found IS NOT DISTINCT FROM 0 AND p_scope_run IS NOT DISTINCT FROM request.scope_run
    AND request.scope_run > 0 AND request.opened_by <> session_user;
  UPDATE public.privacy_requests SET roles_checked_by = session_user, roles_checked_at = clock_timestamp(),
    roles_found = p_found, roles_checked_binding = NULL, roles_checked_run = CASE WHEN clears THEN request.scope_run END
    WHERE id = p_request;
  RETURN CASE WHEN clears THEN 'ROLE_CHECK_CLEAR' WHEN p_found IS DISTINCT FROM 0 THEN 'STAFF_ACCOUNT'
    WHEN request.opened_by = session_user THEN 'SAME_LOGIN' ELSE 'SCOPE_CHANGED' END;
EXCEPTION WHEN OTHERS OR query_canceled OR assert_failure THEN
  PERFORM public.privacy_entry_failure(SQLSTATE);
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.privacy_record_role_check(
  p_request text, p_scope_run integer, p_found integer, p_step text, p_nonce uuid
) RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on SET lock_timeout = '5s'
AS $$
DECLARE
  request public.privacy_requests;
  binding text;
BEGIN
  PERFORM public.privacy_session(p_request);
  IF current_setting('log_parameter_max_length') <> '0'
    OR current_setting('log_parameter_max_length_on_error') <> '0'
    OR current_setting('log_min_messages') NOT IN ('warning', 'error', 'log', 'fatal', 'panic')
    OR coalesce(nullif(current_setting('auto_explain.log_nested_statements', true), ''), 'off') <> 'off'
    OR (coalesce(nullif(current_setting('auto_explain.log_min_duration', true), ''), '-1') <> '-1'
      AND coalesce(nullif(current_setting('auto_explain.log_parameter_max_length', true), ''), '-1') <> '0')
  THEN RAISE EXCEPTION 'LOGGING' USING ERRCODE = 'P1305'; END IF;
  IF p_found IS DISTINCT FROM 0 THEN
    -- Findings invalidate even when the presented generation or challenge is obsolete.
    RETURN public.privacy_record_role_check(p_request, p_scope_run, p_found);
  END IF;
  IF p_step IS NULL OR p_step NOT IN ('approve', 'export') OR p_nonce IS NULL THEN
    RAISE EXCEPTION 'ROLE_CHECK_OPEN' USING ERRCODE = 'P1315';
  END IF;
  PERFORM set_config('privacy.tenant',
    (SELECT r.tenant_id FROM public.privacy_requests r WHERE r.id = p_request), true);
  SELECT * INTO request FROM public.privacy_requests WHERE id = p_request FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REQUEST_STATE' USING ERRCODE = 'P1301'; END IF;
  IF request.opened_by = session_user THEN RETURN 'SAME_LOGIN'; END IF;
  IF request.kind <> 'export' OR request.scope_run <= 0 OR request.scope_run IS DISTINCT FROM p_scope_run THEN
    RETURN 'SCOPE_CHANGED';
  END IF;
  binding := encode(sha256(convert_to(jsonb_build_array('wp13c-role-v1',
    request.tenant_id, request.user_id, request.id, p_scope_run, p_step, p_nonce)::text, 'UTF8')), 'hex');
  UPDATE public.privacy_requests SET roles_checked_by = session_user, roles_checked_at = clock_timestamp(),
    roles_found = 0, roles_checked_run = p_scope_run, roles_checked_binding = binding WHERE id = p_request;
  RETURN 'ROLE_CHECK_CLEAR';
EXCEPTION WHEN OTHERS OR query_canceled OR assert_failure THEN
  PERFORM public.privacy_entry_failure(SQLSTATE);
END;
$$;
--> statement-breakpoint
-- Review, approval and export share the canonical candidate and approved projections.
-- Expand the private SQL fragments at installation so there is no additional callable routine.
DO $commands$
DECLARE
  read_scope constant text := $scope$@INDENT@  SELECT coalesce(jsonb_agg(jsonb_build_array(s.table_name, s.row_key, s.action, s.own,
@INDENT@      s.key_column, s.parent_table) ORDER BY s.table_name COLLATE "C", s.row_key COLLATE "C"), '[]')
@INDENT@    INTO @SCOPE@ FROM public.privacy_scope_rows s
@INDENT@    WHERE (s.tenant_id, s.request_id) = (request.tenant_id, request.id);
$scope$;
  compare_scope constant text := replace(replace($compare$@PUBLISHED@  -- Rebuild on a fresh snapshot and roll back only that rebuild. Approval binds the published
  -- scope generation. The already-held product and request locks are outside this subtransaction.
  BEGIN
    PERFORM public.privacy_scope(p_request);
@FRESH@    RAISE SQLSTATE 'P1398';
  EXCEPTION WHEN SQLSTATE 'P1398' THEN NULL;
  END;
  IF fresh_scope IS DISTINCT FROM published_scope THEN
    RAISE EXCEPTION 'RESULT_CHANGED' USING ERRCODE = 'P1318';
  END IF;
$compare$, '@PUBLISHED@', replace(replace(read_scope, '@INDENT@', ''), '@SCOPE@', 'published_scope')),
  '@FRESH@', replace(replace(read_scope, '@INDENT@', '  '), '@SCOPE@', 'fresh_scope'));
  lock_and_scope constant text := replace($locks$
  -- The locks authorize no writes. Keep the published keys and lock in writer order.
  FOR locked IN
    SELECT s.table_name, s.row_key, m.key_columns,
      s.table_name IN ('claim', 'subscriptions', 'support_handoffs', 'membership_renewal_notices') AS no_wait
    FROM public.privacy_scope_rows s JOIN public.privacy_map m USING (table_name)
    WHERE (s.tenant_id, s.request_id) = (request.tenant_id, request.id)
      AND (s.own OR (s.action = 'confirm' AND s.table_name = ANY (ARRAY[
        'member_leads','crm_leads','lead_downloads','office_registrations','sponsor_roster_entries',
        'membership_family_members','lead_payment_attempts','membership_sales','membership_payments'
      ])))
      AND s.table_name = ANY (ARRAY[
        'claim','subscriptions','membership_periods','support_handoffs','member_leads','crm_leads',
        'lead_downloads','office_registrations','office_agent_contact_requests','sponsor_roster_entries',
        'policies','account','session','legal_acceptances','membership_cards','membership_sales',
        'membership_payments','billing_invoices','membership_renewal_notices','membership_import_rows',
        'membership_family_members','user_notification_preferences','user_locale_preferences',
        'push_subscriptions','notifications','nps_survey_responses','engagement_email_sends',
        'email_campaign_logs','notification_deliveries','free_start_drafts','claim_case_fields',
        'claim_messages','claim_stage_history','claim_documents','claim_information_requests',
        'claim_authorities','claim_correspondence','claim_escalation_agreements',
        'claim_document_ai_extraction_consents','service_requests','service_usage',
        'partner_discount_usage','referrals','member_referral_rewards','document_access_log',
        'audit_log','member_notes','member_activities','documents','lead_payment_attempts'
      ])
      AND (s.table_name <> 'audit_log' OR EXISTS (SELECT FROM public.audit_log a
        WHERE (a.tenant_id, a.id) = (s.tenant_id, s.row_key[1])))
      AND (s.table_name <> 'claim' OR EXISTS (SELECT FROM public.privacy_request_cases k
        WHERE (k.tenant_id, k.request_id, k.claim_id) = (s.tenant_id, s.request_id, s.row_key[1])))
    ORDER BY CASE s.table_name
      WHEN 'claim' THEN 1 WHEN 'subscriptions' THEN 2 WHEN 'membership_periods' THEN 3
      WHEN 'support_handoffs' THEN 4 WHEN 'member_leads' THEN 5 WHEN 'crm_leads' THEN 5
      WHEN 'lead_downloads' THEN 5 WHEN 'office_registrations' THEN 5
      WHEN 'office_agent_contact_requests' THEN 5 WHEN 'sponsor_roster_entries' THEN 5
      WHEN 'policies' THEN 6 ELSE 7 END, s.table_name COLLATE "C", s.row_key COLLATE "C"
  LOOP
    IF locked.key_columns IS DISTINCT FROM (CASE locked.table_name
      WHEN 'user_locale_preferences' THEN ARRAY['tenant_id','user_id']
      WHEN 'claim_case_fields' THEN ARRAY['tenant_id','claim_id'] ELSE ARRAY['id'] END)
    THEN RAISE EXCEPTION 'MAP_INCOMPLETE' USING ERRCODE = 'P1314'; END IF;
    BEGIN
      EXECUTE format('SELECT 1 FROM public.%I AS product WHERE ARRAY[%s] = $1 AND %s FOR UPDATE%s',
        locked.table_name,
        (SELECT string_agg(format('product.%I::text', k), ', ' ORDER BY ord)
          FROM unnest(locked.key_columns) WITH ORDINALITY AS fields(k, ord)),
        CASE WHEN locked.table_name IN ('account', 'session')
          THEN 'product."userId" = $2' ELSE 'product.tenant_id = $3' END,
        CASE WHEN locked.no_wait THEN ' NOWAIT' ELSE '' END)
        INTO locked_row USING locked.row_key, request.user_id, request.tenant_id;
    EXCEPTION WHEN lock_not_available THEN
      IF NOT locked.no_wait THEN RAISE; END IF;
      RAISE EXCEPTION 'RESULT_CHANGED' USING ERRCODE = 'P1318';
    END;
    IF locked_row IS NULL THEN RAISE EXCEPTION 'RESULT_CHANGED' USING ERRCODE = 'P1318'; END IF;
  END LOOP;

  PERFORM public.privacy_stops(p_request);
@COMPARE_SCOPE@  PERFORM public.privacy_stops(p_request);
$locks$, '@COMPARE_SCOPE@', compare_scope);
  projection constant text := $projection$
  WITH scoped AS MATERIALIZED (
    SELECT s.table_name, s.row_key, s.own, s.action, s.key_column, s.parent_table FROM public.privacy_scope_rows s
    WHERE (s.tenant_id, s.request_id) = (subject_request.tenant_id, subject_request.id)
  ),
  account_data AS (SELECT a.consent_at, a."emailVerified", a.marketing_opt_in, a.member_number, a.referral_code, a.residence_country, a."createdAt", a.email, a.id, a.name, a.role, a.tenant_id
    FROM public.user a JOIN scoped s ON s.table_name = 'user' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.id = subject_request.user_id),
  sign_in_data AS (SELECT a."createdAt", a."providerId", a.id, a."userId"
    FROM public.account a JOIN scoped s ON s.table_name = 'account' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a."userId" = subject_request.user_id AND s.own),
  session_data AS (SELECT a."createdAt", a."expiresAt", a."ipAddress", a."userAgent", a.id, a."userId"
    FROM public.session a JOIN scoped s ON s.table_name = 'session' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a."userId" = subject_request.user_id AND s.own),
  acceptance_data AS (SELECT a.accepted_at, a.document_kind, a.document_version, a.locale, a.id, a.subject_user_id, a.tenant_id
    FROM public.legal_acceptances a JOIN scoped s ON s.table_name = 'legal_acceptances' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.subject_user_id = subject_request.user_id),
  subscription_data AS (SELECT a.cancel_at_period_end, a.canceled_at, a.created_at, a.current_period_end, a.current_period_start, a.plan_key, a.status, a.id, a.tenant_id, a.user_id
    FROM public.subscriptions a JOIN scoped s ON s.table_name = 'subscriptions' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.user_id = subject_request.user_id),
  period_data AS (SELECT a.ends_before, a.starts_on, a.id, a.member_user_id, a.tenant_id
    FROM public.membership_periods a JOIN scoped s ON s.table_name = 'membership_periods' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.member_user_id = subject_request.user_id),
  card_data AS (SELECT a.card_number, a.expires_at, a.issued_at, a.revoked_at, a.status, a.id, a.tenant_id, a.user_id
    FROM public.membership_cards a JOIN scoped s ON s.table_name = 'membership_cards' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.user_id = subject_request.user_id),
  sale_data AS (SELECT a.amount_mkd_minor, a.channel, a.due_on, a.kind, a.plan_members_included, a.plan_tier, a.price_currency, a.price_minor, a.sold_at, a.sold_on, a.voided_at, a.id, a.lead_id, a.member_user_id, a.tenant_id, s.action
    FROM public.membership_sales a JOIN scoped s ON s.table_name = 'membership_sales' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND
      (s.own OR (s.action = 'confirm' AND a.member_user_id IS NULL))),
  payment_data AS (SELECT a.amount_mkd_minor, a.channel, a.document_number, a.document_series, a.document_type, a.fiscal_number, a.fiscal_series, a.issued_at, a.id, a.sale_id, a.tenant_id, s.action
    FROM public.membership_payments a JOIN scoped s ON s.table_name = 'membership_payments' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND (s.own OR s.action = 'confirm')),
  invoice_data AS (SELECT a.amount_total, a.created_at, a.currency_code, a.provider, a.status, a.id, a.subscription_id, a.tenant_id
    FROM public.billing_invoices a JOIN scoped s ON s.table_name = 'billing_invoices' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own),
  renewal_data AS (SELECT a.period_end, a.state, a.terminal_at, a.id, a.member_user_id, a.tenant_id
    FROM public.membership_renewal_notices a JOIN scoped s ON s.table_name = 'membership_renewal_notices' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.member_user_id = subject_request.user_id),
  import_data AS (SELECT a.evidence_class, a.member_verified_at, a.origin, a.source_paid_through, a.id, a.member_user_id, a.tenant_id
    FROM public.membership_import_rows a JOIN scoped s ON s.table_name = 'membership_import_rows' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.member_user_id = subject_request.user_id),
  registration_data AS (SELECT a.state, a.id, a.member_email, a.member_name, a.member_user_id, a.tenant_id, a.updated_at, s.own AS proven
    FROM public.office_registrations a JOIN scoped s ON s.table_name = 'office_registrations' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND (s.own OR s.action = 'confirm') AND (a.member_user_id IS NULL OR a.member_user_id = subject_request.user_id)),
  roster_data AS (SELECT a.left_company_at, a.opted_out_at, a.added_at, a.email_normalized, a.first_name, a.id, a.last_name, a.tenant_id, a.user_id, s.own AS proven
    FROM public.sponsor_roster_entries a JOIN scoped s ON s.table_name = 'sponsor_roster_entries' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND (s.own OR s.action = 'confirm') AND (a.user_id IS NULL OR a.user_id = subject_request.user_id)),
  first_contact_data AS (SELECT a.company_name, a.lead_kind, a.notes, a.status, a.updated_at, a.converted_user_id, a.created_at, a.email, a.first_name, a.id, a.last_name, a.phone, a.tenant_id, s.own AS proven
    FROM public.member_leads a JOIN scoped s ON s.table_name = 'member_leads' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND (s.own OR s.action = 'confirm') AND (a.converted_user_id IS NULL OR a.converted_user_id = subject_request.user_id)),
  sales_contact_data AS (SELECT a.company_name, a.notes, a.stage, a.type, a.updated_at, a.created_at, a.email, a.full_name, a.id, a.phone, a.tenant_id, s.own AS proven
    FROM public.crm_leads a JOIN scoped s ON s.table_name = 'crm_leads' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND (s.own OR s.action = 'confirm')),
  download_data AS (SELECT a.marketing_opt_in, a.resource_code, a.downloaded_at, a.email, a.id, a.tenant_id, s.own AS proven
    FROM public.lead_downloads a JOIN scoped s ON s.table_name = 'lead_downloads' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND (s.own OR s.action = 'confirm')),
  family_data AS (SELECT a.relationship, a.id, a.name, a.subscription_id, a.tenant_id, a.user_id, s.own AS proven
    FROM public.membership_family_members a JOIN scoped s ON s.table_name = 'membership_family_members' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND (s.own OR s.action = 'confirm')),
  settings_data AS (SELECT a.email_claim_updates, a.email_marketing, a.email_newsletter, a.in_app_all, a.push_claim_updates, a.push_messages, a.id, a.tenant_id, a.user_id
    FROM public.user_notification_preferences a JOIN scoped s ON s.table_name = 'user_notification_preferences' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.user_id = subject_request.user_id),
  locale_data AS (SELECT a.locale, a.tenant_id, a.user_id
    FROM public.user_locale_preferences a JOIN scoped s ON s.table_name = 'user_locale_preferences' AND s.row_key = ARRAY[a.tenant_id, a.user_id]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.user_id = subject_request.user_id),
  push_data AS (SELECT a.created_at, a.user_agent, a.id, a.tenant_id, a.user_id
    FROM public.push_subscriptions a JOIN scoped s ON s.table_name = 'push_subscriptions' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.user_id = subject_request.user_id),
  notification_data AS (SELECT a.content, a.created_at, a.is_read, a.title, a.type, a.id, a.tenant_id, a.user_id
    FROM public.notifications a JOIN scoped s ON s.table_name = 'notifications' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.user_id = subject_request.user_id),
  survey_data AS (SELECT a.comment, a.created_at, a.score, a.id, a.tenant_id, a.user_id
    FROM public.nps_survey_responses a JOIN scoped s ON s.table_name = 'nps_survey_responses' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.user_id = subject_request.user_id),
  service_email_data AS (SELECT a.sent_at, a.status, a.template_key, a.id, a.tenant_id, a.user_id
    FROM public.engagement_email_sends a JOIN scoped s ON s.table_name = 'engagement_email_sends' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.user_id = subject_request.user_id),
  campaign_data AS (SELECT a.campaign_id, a.sent_at, a.id, a.tenant_id, a.user_id
    FROM public.email_campaign_logs a JOIN scoped s ON s.table_name = 'email_campaign_logs' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.user_id = subject_request.user_id),
  delivery_data AS (SELECT a.channel, a.kind, a.sent_at, a.state, a.id, a.recipient_user_id, a.tenant_id
    FROM public.notification_deliveries a JOIN scoped s ON s.table_name = 'notification_deliveries' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.recipient_user_id = subject_request.user_id),
  draft_data AS (SELECT a.category, a.counterparty, a.created_at, a.desired_outcome, a.incident_date, a.issue_type, a.summary, a.updated_at, a.id, a.owner_user_id, a.tenant_id
    FROM public.free_start_drafts a JOIN scoped s ON s.table_name = 'free_start_drafts' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.owner_user_id = subject_request.user_id),
  case_data AS (SELECT a.amount, a.category, a.claim_number, a."companyName", a."createdAt", a.currency, a.description, a.incident_country_code, a.title, a."updatedAt", a.case_lifecycle_state, a.id, a.recovery_lifecycle_state, a.tenant_id, a."userId"
    FROM public.claim a JOIN scoped s ON s.table_name = 'claim' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND EXISTS (SELECT FROM public.privacy_request_cases k
      WHERE (k.tenant_id, k.request_id, k.claim_id) = (a.tenant_id, subject_request.id, a.id))),
  case_fact_data AS (SELECT a.case_follow_up_at, a.coverage_verification_status, a.insurance_proof_reference, a.other_vehicle_country_code, a.outside_handling_party, a.claim_id, a.tenant_id
    FROM public.claim_case_fields a JOIN scoped s ON s.table_name = 'claim_case_fields' AND s.row_key = ARRAY[a.tenant_id, a.claim_id]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own),
  message_data AS (SELECT a.content, a.created_at, a.is_internal, a.claim_id, a.id, a.sender_id, a.tenant_id
    FROM public.claim_messages a JOIN scoped s ON s.table_name = 'claim_messages' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.is_internal IS NOT TRUE),
  stage_data AS (SELECT a.created_at, a.from_status, a.is_public, a.to_status, a.claim_id, a.id, a.tenant_id
    FROM public.claim_stage_history a JOIN scoped s ON s.table_name = 'claim_stage_history' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.is_public IS TRUE),
  claim_document_data AS (SELECT a.file_size, a.file_type, a.claim_id, a.tenant_id, a.id
    FROM public.claim_documents a JOIN scoped s ON s.table_name = 'claim_documents' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own),
  information_data AS (SELECT a.due_at, a.explanation_for_member, a.requested_information, a.claim_id, a.id, a.tenant_id
    FROM public.claim_information_requests a JOIN scoped s ON s.table_name = 'claim_information_requests' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own),
  authority_data AS (SELECT a.expires_at, a.granted_at, a.kind, a.purpose, a.revoked_at, a.scope, a.claim_id, a.id, a.tenant_id
    FROM public.claim_authorities a JOIN scoped s ON s.table_name = 'claim_authorities' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own),
  correspondence_data AS (SELECT a.body, a.channel, a.direction, a.occurred_at, a.party_organisation, a.claim_id, a.id, a.tenant_id
    FROM public.claim_correspondence a JOIN scoped s ON s.table_name = 'claim_correspondence' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own),
  agreement_data AS (SELECT a.accepted_at, a.created_at, a.decision_type, a.decline_reason_code, a.signed_at, a.terms_version, a.claim_id, a.id, a.tenant_id
    FROM public.claim_escalation_agreements a JOIN scoped s ON s.table_name = 'claim_escalation_agreements' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own),
  ai_consent_data AS (SELECT a.consent_type, a.granted_at, a.locale, a.privacy_version, a.processing_purpose, a.recorded_at, a.status, a.withdrawn_at, a.claim_id, a.document_id, a.id, a.subject_id, a.tenant_id
    FROM public.claim_document_ai_extraction_consents a JOIN scoped s ON s.table_name = 'claim_document_ai_extraction_consents' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.subject_id = subject_request.user_id),
  policy_data AS (SELECT a.id, a.tenant_id, a.user_id, a.created_at
    FROM public.policies a JOIN scoped s ON s.table_name = 'policies' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.user_id = subject_request.user_id),
  help_data AS (SELECT a.close_reason, a.created_at, a.member_reply, a.message, a.public_response, a.reassign_reason, a.status, a.subject, a.id, a.member_id, a.tenant_id
    FROM public.support_handoffs a JOIN scoped s ON s.table_name = 'support_handoffs' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.member_id = subject_request.user_id),
  contact_request_data AS (SELECT a.created_at, a.outcome, a.id, a.member_id, a.tenant_id
    FROM public.office_agent_contact_requests a JOIN scoped s ON s.table_name = 'office_agent_contact_requests' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.member_id = subject_request.user_id),
  service_request_data AS (SELECT a.requested_at, a.service_code, a.status, a.id, a.tenant_id, a.user_id
    FROM public.service_requests a JOIN scoped s ON s.table_name = 'service_requests' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.user_id = subject_request.user_id),
  service_use_data AS (SELECT a.service_code, a.used_at, a.id, a.tenant_id, a.user_id
    FROM public.service_usage a JOIN scoped s ON s.table_name = 'service_usage' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.user_id = subject_request.user_id),
  discount_data AS (SELECT a.partner_name, a.used_at, a.id, a.tenant_id, a.user_id
    FROM public.partner_discount_usage a JOIN scoped s ON s.table_name = 'partner_discount_usage' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.user_id = subject_request.user_id),
  referral_data AS (SELECT a.created_at, a.status, a.id, a.referred_id, a.referrer_id, a.tenant_id
    FROM public.referrals a JOIN scoped s ON s.table_name = 'referrals' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND subject_request.user_id IN (a.referrer_id, a.referred_id)),
  reward_data AS (SELECT a.currency_code, a.reward_cents, a.status, a.id, a.referrer_member_id, a.tenant_id
    FROM public.member_referral_rewards a JOIN scoped s ON s.table_name = 'member_referral_rewards' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.referrer_member_id = subject_request.user_id),
  view_data AS (SELECT a.access_type, a.accessed_at, a.ip_address, a.accessed_by, a.id, a.tenant_id
    FROM public.document_access_log a JOIN scoped s ON s.table_name = 'document_access_log' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.accessed_by = subject_request.user_id),
  audit_data AS (SELECT a.action, a.created_at, a.metadata, a.actor_id, a.entity_id, a.entity_type, a.id, a.tenant_id
    FROM public.audit_log a JOIN scoped s ON s.table_name = 'audit_log' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.actor_id = subject_request.user_id AND a.entity_id = subject_request.user_id AND a.entity_type = 'user' AND a.action = 'privacy.data_deletion_requested'),
  note_data AS (SELECT a.content, a.created_at, a.type, a.id, a.member_id, a.tenant_id
    FROM public.member_notes a JOIN scoped s ON s.table_name = 'member_notes' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.member_id = subject_request.user_id),
  activity_data AS (SELECT a.description, a.subject, a.type, a.id, a.member_id, a.tenant_id
    FROM public.member_activities a JOIN scoped s ON s.table_name = 'member_activities' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND a.member_id = subject_request.user_id),
  document_data AS (SELECT a.id, a.tenant_id, a.entity_type, a.entity_id, a.mime_type, a.file_size
    FROM public.documents a JOIN scoped s ON s.table_name = 'documents' AND s.row_key = ARRAY[a.id]
    WHERE a.tenant_id = subject_request.tenant_id AND s.own AND s.action <> 'keep' AND a.deleted_at IS NULL),
  attempt_data AS (SELECT a.amount, a.currency, a.method, a.status, a.updated_at, a.verification_note, a.id, a.lead_id, a.tenant_id, s.action
    FROM public.lead_payment_attempts a JOIN scoped s ON s.table_name = 'lead_payment_attempts' AND s.row_key = ARRAY[a.id::text]::text[]
    WHERE a.tenant_id = subject_request.tenant_id AND (s.own OR s.action = 'confirm')),
  withheld_contact_files AS (
    SELECT d.id, d.entity_id, encode(sha256(convert_to(d.storage_path, 'UTF8')), 'hex') AS digest
    FROM public.documents d JOIN scoped s ON s.table_name = 'documents' AND s.row_key = ARRAY[d.id]
    JOIN attempt_data a ON (a.tenant_id, a.id) = (d.tenant_id, d.entity_id)
    WHERE d.tenant_id = subject_request.tenant_id AND d.deleted_at IS NULL
      AND d.entity_type = 'payment_attempt' AND s.action = 'confirm' AND a.action = 'confirm'
  ),
  edit_stamps AS (
    SELECT 'office_registrations' AS relation, d.id::text AS key, to_jsonb(d.updated_at) AS value FROM registration_data d
    UNION ALL SELECT 'member_leads', d.id, to_jsonb(d.updated_at) FROM first_contact_data d
    UNION ALL SELECT 'crm_leads', d.id, to_jsonb(d.updated_at) FROM sales_contact_data d
    UNION ALL SELECT 'free_start_drafts', d.id::text, to_jsonb(d.updated_at) FROM draft_data d
    UNION ALL SELECT 'claim', d.id, to_jsonb(d."updatedAt") FROM case_data d
    UNION ALL SELECT 'lead_payment_attempts', d.id, jsonb_build_array(d.lead_id, d.updated_at) FROM attempt_data d
    UNION ALL SELECT 'membership_sales', d.id,
      jsonb_build_array(d.lead_id, d.member_user_id, d.sold_at, d.voided_at) FROM sale_data d
    UNION ALL SELECT 'membership_payments', d.id::text, jsonb_build_array(d.sale_id, d.issued_at) FROM payment_data d
    UNION ALL SELECT 'documents', d.id, jsonb_build_array(d.entity_id, d.digest) FROM withheld_contact_files d
  ),
  row_candidates AS (
    SELECT jsonb_build_array('office_registrations', jsonb_build_array(d.id::text))::text AS item_key,
      jsonb_build_array('office_registrations', jsonb_build_object('state', d.state,'id', d.id,'member_email', d.member_email,'member_name', d.member_name,'member_user_id', d.member_user_id,'tenant_id', d.tenant_id,'updated_at', d.updated_at)) AS bytes
      FROM registration_data d WHERE NOT d.proven AND d.member_user_id IS NULL
    UNION ALL
    SELECT jsonb_build_array('sponsor_roster_entries', jsonb_build_array(d.id::text))::text AS item_key,
      jsonb_build_array('sponsor_roster_entries', jsonb_build_object('left_company_at', d.left_company_at,'opted_out_at', d.opted_out_at,'added_at', d.added_at,'email_normalized', d.email_normalized,'first_name', d.first_name,'id', d.id,'last_name', d.last_name,'tenant_id', d.tenant_id,'user_id', d.user_id)) AS bytes
      FROM roster_data d WHERE NOT d.proven AND d.user_id IS NULL
    UNION ALL
    SELECT jsonb_build_array('member_leads', jsonb_build_array(d.id::text))::text AS item_key,
      jsonb_build_array('member_leads', jsonb_build_object('company_name', d.company_name,'lead_kind', d.lead_kind,'notes', d.notes,'status', d.status,'updated_at', d.updated_at,'converted_user_id', d.converted_user_id,'created_at', d.created_at,'email', d.email,'first_name', d.first_name,'id', d.id,'last_name', d.last_name,'phone', d.phone,'tenant_id', d.tenant_id)) AS bytes
      FROM first_contact_data d WHERE NOT d.proven AND d.converted_user_id IS NULL
    UNION ALL
    SELECT jsonb_build_array('crm_leads', jsonb_build_array(d.id::text))::text AS item_key,
      jsonb_build_array('crm_leads', jsonb_build_object('company_name', d.company_name,'notes', d.notes,'stage', d.stage,'type', d.type,'updated_at', d.updated_at,'created_at', d.created_at,'email', d.email,'full_name', d.full_name,'id', d.id,'phone', d.phone,'tenant_id', d.tenant_id)) AS bytes
      FROM sales_contact_data d WHERE NOT d.proven
    UNION ALL
    SELECT jsonb_build_array('lead_downloads', jsonb_build_array(d.id::text))::text AS item_key,
      jsonb_build_array('lead_downloads', jsonb_build_object('marketing_opt_in', d.marketing_opt_in,'resource_code', d.resource_code,'downloaded_at', d.downloaded_at,'email', d.email,'id', d.id,'tenant_id', d.tenant_id)) AS bytes
      FROM download_data d WHERE NOT d.proven
  ), holders AS MATERIALIZED (
    SELECT * FROM public.privacy_file_holders(p_request)
  ), policy_runs AS MATERIALIZED (
    SELECT * FROM public.privacy_policy_runs(p_request)
  ), unproven AS MATERIALIZED (
    SELECT * FROM public.privacy_unproven(p_request)
  ), binding AS (
    SELECT jsonb_build_array(subject_request.tenant_id, subject_request.user_id,
      subject_request.id, subject_request.kind, subject_request.proof, subject_request.scope_run,
      (SELECT coalesce(jsonb_agg(k.claim_id ORDER BY k.claim_id COLLATE "C"), '[]')
        FROM public.privacy_request_cases k
        WHERE (k.tenant_id, k.request_id) = (subject_request.tenant_id, subject_request.id)),
      (SELECT coalesce(jsonb_agg(jsonb_build_array(s.table_name, s.row_key, s.action,
        s.own, s.key_column, s.parent_table) ORDER BY s.table_name COLLATE "C", s.row_key COLLATE "C"), '[]')
        FROM scoped s),
      (SELECT coalesce(jsonb_agg(jsonb_build_array(e.relation, e.key, e.value)
        ORDER BY e.relation COLLATE "C", e.key COLLATE "C"), '[]') FROM edit_stamps e),
      (SELECT coalesce(jsonb_agg(h.fact ORDER BY h.fact::text COLLATE "C"), '[]')
        FROM (SELECT jsonb_build_array(f.digest, f.family, f.folder_of, f.table_name,
          f.row_key, f.same_tenant, f.in_scope) AS fact FROM holders f) h),
      (SELECT coalesce(jsonb_agg(p.fact ORDER BY p.fact::text COLLATE "C"), '[]')
        FROM (SELECT jsonb_build_array(r.policy_id, r.run_id, r.reads_policy_file) AS fact
          FROM policy_runs r) p)
    ) AS facts
  ), supplied_rows AS (
    SELECT candidate.item_key FROM row_candidates candidate
    JOIN jsonb_to_recordset(confirmations) AS supplied(kind text, item_key text)
      ON supplied.kind = 'row' AND supplied.item_key = candidate.item_key
  ), part_rows AS (
    -- Both modes execute the same projection. Actual rows cannot be returned until all
    -- of their supplied confirmations have been validated against the candidate digest.
    SELECT mode.candidates, parts.*
    FROM (VALUES (true), (false)) mode(candidates)
    CROSS JOIN LATERAL (
      WITH confirmed_rows AS (
        SELECT candidate.item_key FROM row_candidates candidate WHERE mode.candidates
        UNION ALL
        SELECT supplied.item_key FROM supplied_rows supplied WHERE NOT mode.candidates
      ), member_contacts AS (
        SELECT d.id FROM first_contact_data d
          WHERE d.converted_user_id = subject_request.user_id OR EXISTS (SELECT FROM confirmed_rows c
            WHERE c.item_key = jsonb_build_array('member_leads', jsonb_build_array(d.id::text))::text)
      ), sales_contacts AS (
        SELECT d.id FROM sales_contact_data d WHERE EXISTS (SELECT FROM confirmed_rows c
            WHERE c.item_key = jsonb_build_array('crm_leads', jsonb_build_array(d.id::text))::text)
      ), member_sales AS (
        SELECT d.id FROM sale_data d WHERE d.member_user_id = subject_request.user_id
          OR (d.member_user_id IS NULL AND d.lead_id IN (SELECT id FROM member_contacts))
      )
        SELECT 1, 'account', ARRAY[d.id::text], jsonb_build_object('name', d.name, 'email', d.email, 'emailVerified', d."emailVerified", 'residenceCountry', d.residence_country, 'memberNumber', d.member_number, 'marketingOptIn', d.marketing_opt_in, 'consentAt', d.consent_at, 'referralCode', d.referral_code, 'createdAt', d."createdAt")
         FROM account_data d
        UNION ALL
        SELECT 2, 'sign_in_methods', ARRAY[d.id::text], jsonb_build_object('provider', d."providerId", 'createdAt', d."createdAt")
         FROM sign_in_data d
        UNION ALL
        SELECT 3, 'sessions', ARRAY[d.id::text], jsonb_build_object('ipAddress', d."ipAddress", 'userAgent', d."userAgent", 'createdAt', d."createdAt", 'expiresAt', d."expiresAt")
         FROM session_data d
        UNION ALL
        SELECT 4, 'legal_acceptances', ARRAY[d.id::text], jsonb_build_object('document', d.document_kind, 'version', d.document_version, 'language', d.locale, 'acceptedAt', d.accepted_at)
         FROM acceptance_data d
        UNION ALL
        SELECT 5, 'subscriptions', ARRAY[d.id::text], jsonb_build_object('cancel_at_period_end', d.cancel_at_period_end,'canceled_at', d.canceled_at,'created_at', d.created_at,'current_period_end', d.current_period_end,'current_period_start', d.current_period_start,'plan_key', d.plan_key,'status', d.status)
         FROM subscription_data d
        UNION ALL
        SELECT 6, 'membership_periods', ARRAY[d.id::text], jsonb_build_object('ends_before', d.ends_before,'starts_on', d.starts_on)
         FROM period_data d
        UNION ALL
        SELECT 7, 'membership_cards', ARRAY[d.id::text], jsonb_build_object('card_number', d.card_number,'expires_at', d.expires_at,'issued_at', d.issued_at,'revoked_at', d.revoked_at,'status', d.status)
         FROM card_data d
        UNION ALL
        SELECT 8, 'membership_sales', ARRAY[d.id::text], jsonb_build_object('amount_mkd_minor', d.amount_mkd_minor,'channel', d.channel,'due_on', d.due_on,'kind', d.kind,'plan_members_included', d.plan_members_included,'plan_tier', d.plan_tier,'price_currency', d.price_currency,'price_minor', d.price_minor,'sold_at', d.sold_at,'sold_on', d.sold_on,'voided_at', d.voided_at)
         FROM sale_data d WHERE d.id IN (SELECT id FROM member_sales)
        UNION ALL
        SELECT 9, 'membership_payments', ARRAY[d.id::text], jsonb_build_object('amount_mkd_minor', d.amount_mkd_minor,'channel', d.channel,'document_number', d.document_number,'document_series', d.document_series,'document_type', d.document_type,'fiscal_number', d.fiscal_number,'fiscal_series', d.fiscal_series,'issued_at', d.issued_at)
         FROM payment_data d WHERE d.sale_id IN (SELECT id FROM member_sales)
        UNION ALL
        SELECT 10, 'invoices', ARRAY[d.id::text], jsonb_build_object('amount_total', d.amount_total,'created_at', d.created_at,'currency_code', d.currency_code,'provider', d.provider,'status', d.status)
         FROM invoice_data d WHERE d.subscription_id IN (SELECT id FROM subscription_data)
        UNION ALL
        SELECT 11, 'renewal_notices', ARRAY[d.id::text], jsonb_build_object('periodEnd', d.period_end, 'state', d.state, 'endedAt', d.terminal_at)
         FROM renewal_data d
        UNION ALL
        SELECT 12, 'imported_membership', ARRAY[d.id::text], jsonb_build_object('origin', d.origin, 'evidence', d.evidence_class, 'paidThrough', d.source_paid_through, 'verifiedAt', d.member_verified_at)
         FROM import_data d
        UNION ALL
        SELECT 13, 'office_registration', ARRAY[d.id::text], jsonb_build_object('name', d.member_name, 'email', d.member_email, 'state', d.state)
         FROM registration_data d WHERE d.member_user_id = subject_request.user_id OR EXISTS (SELECT FROM confirmed_rows c WHERE c.item_key = jsonb_build_array('office_registrations', jsonb_build_array(d.id::text))::text)
        UNION ALL
        SELECT 14, 'company_list', ARRAY[d.id::text], jsonb_build_object('firstName', d.first_name, 'lastName', d.last_name, 'email', d.email_normalized, 'addedAt', d.added_at, 'optedOutAt', d.opted_out_at, 'leftCompanyAt', d.left_company_at)
         FROM roster_data d WHERE d.user_id = subject_request.user_id OR EXISTS (SELECT FROM confirmed_rows c WHERE c.item_key = jsonb_build_array('sponsor_roster_entries', jsonb_build_array(d.id::text))::text)
        UNION ALL
        SELECT 15, 'first_contact', ARRAY[d.id::text], jsonb_build_object('company_name', d.company_name, 'lead_kind', d.lead_kind, 'status', d.status, 'created_at', d.created_at, 'email', d.email, 'first_name', d.first_name, 'last_name', d.last_name, 'phone', d.phone)
         FROM first_contact_data d WHERE d.id IN (SELECT id FROM member_contacts)
        UNION ALL
        SELECT 16, 'sales_contact', ARRAY[d.id::text], jsonb_build_object('company_name', d.company_name, 'stage', d.stage, 'type', d.type, 'created_at', d.created_at, 'email', d.email, 'full_name', d.full_name, 'phone', d.phone)
         FROM sales_contact_data d WHERE d.id IN (SELECT id FROM sales_contacts)
        UNION ALL
        SELECT 17, 'downloads', ARRAY[d.id::text], jsonb_build_object('marketing_opt_in', d.marketing_opt_in, 'resource_code', d.resource_code, 'downloaded_at', d.downloaded_at, 'email', d.email)
         FROM download_data d WHERE EXISTS (SELECT FROM confirmed_rows c WHERE c.item_key = jsonb_build_array('lead_downloads', jsonb_build_array(d.id::text))::text)
        UNION ALL
        SELECT 18, 'family_members', ARRAY[d.id::text], jsonb_build_object('ownEntry', d.user_id IS NOT DISTINCT FROM subject_request.user_id, 'name', CASE WHEN d.user_id = subject_request.user_id THEN d.name END, 'relationship', d.relationship)
         FROM family_data d WHERE d.user_id = subject_request.user_id OR d.subscription_id IN (SELECT id FROM subscription_data)
        UNION ALL
        SELECT 19, 'notification_settings', ARRAY[d.id::text], jsonb_build_object('email_claim_updates', d.email_claim_updates,'email_marketing', d.email_marketing,'email_newsletter', d.email_newsletter,'in_app_all', d.in_app_all,'push_claim_updates', d.push_claim_updates,'push_messages', d.push_messages)
         FROM settings_data d
        UNION ALL
        SELECT 20, 'language', ARRAY[d.tenant_id, d.user_id], jsonb_build_object('locale', d.locale)
         FROM locale_data d
        UNION ALL
        SELECT 21, 'push_devices', ARRAY[d.id::text], jsonb_build_object('userAgent', d.user_agent, 'createdAt', d.created_at)
         FROM push_data d
        UNION ALL
        SELECT 22, 'notifications', ARRAY[d.id::text], jsonb_build_object('content', d.content,'created_at', d.created_at,'is_read', d.is_read,'title', d.title,'type', d.type)
         FROM notification_data d
        UNION ALL
        SELECT 23, 'survey_answers', ARRAY[d.id::text], jsonb_build_object('score', d.score, 'comment', d.comment, 'createdAt', d.created_at)
         FROM survey_data d
        UNION ALL
        SELECT 24, 'service_emails', ARRAY[d.id::text], jsonb_build_object('kind', d.template_key, 'status', d.status, 'sentAt', d.sent_at)
         FROM service_email_data d
        UNION ALL
        SELECT 25, 'campaign_emails', ARRAY[d.id::text], jsonb_build_object('campaign', d.campaign_id, 'sentAt', d.sent_at)
         FROM campaign_data d
        UNION ALL
        SELECT 26, 'deliveries', ARRAY[d.id::text], jsonb_build_object('kind', d.kind, 'channel', d.channel, 'state', d.state, 'sentAt', d.sent_at)
         FROM delivery_data d
        UNION ALL
        SELECT 27, 'saved_drafts', ARRAY[d.id::text], jsonb_build_object('category', d.category,'counterparty', d.counterparty,'created_at', d.created_at,'desired_outcome', d.desired_outcome,'incident_date', d.incident_date,'issue_type', d.issue_type,'summary', d.summary)
         FROM draft_data d
        UNION ALL
        SELECT 28, 'cases', ARRAY[d.id::text], jsonb_build_object('amount', d.amount, 'category', d.category, 'claim_number', d.claim_number, 'companyName', d."companyName", 'createdAt', d."createdAt", 'currency', d.currency, 'description', d.description, 'incident_country_code', d.incident_country_code, 'title', d.title, 'case_lifecycle_state', d.case_lifecycle_state, 'recovery_lifecycle_state', d.recovery_lifecycle_state)
         FROM case_data d
        UNION ALL
        SELECT 29, 'case_facts', ARRAY[d.tenant_id, d.claim_id], jsonb_build_object('case', c.claim_number, 'case_follow_up_at', d.case_follow_up_at, 'coverage_verification_status', d.coverage_verification_status, 'insurance_proof_reference', d.insurance_proof_reference, 'other_vehicle_country_code', d.other_vehicle_country_code, 'outside_handling_party', d.outside_handling_party)
         FROM case_fact_data d JOIN case_data c ON (c.tenant_id, c.id) = (d.tenant_id, d.claim_id)
        UNION ALL
        SELECT 30, 'case_messages', ARRAY[d.id::text], jsonb_build_object('case', c.claim_number, 'content', d.content, 'createdAt', d.created_at, 'from', CASE WHEN d.sender_id = subject_request.user_id THEN 'member' ELSE 'office' END)
         FROM message_data d JOIN case_data c ON (c.tenant_id, c.id) = (d.tenant_id, d.claim_id)
        UNION ALL
        SELECT 31, 'case_history', ARRAY[d.id::text], jsonb_build_object('case', c.claim_number, 'from', d.from_status, 'to', d.to_status, 'at', d.created_at)
         FROM stage_data d JOIN case_data c ON (c.tenant_id, c.id) = (d.tenant_id, d.claim_id)
        UNION ALL
        SELECT 32, 'case_documents', ARRAY[d.id::text], jsonb_build_object('case', c.claim_number, 'type', d.file_type, 'size', d.file_size)
         FROM claim_document_data d JOIN case_data c ON (c.tenant_id, c.id) = (d.tenant_id, d.claim_id)
        UNION ALL
        SELECT 33, 'case_requests', ARRAY[d.id::text], jsonb_build_object('case', c.claim_number, 'requested', d.requested_information, 'explanation', d.explanation_for_member, 'dueAt', d.due_at)
         FROM information_data d JOIN case_data c ON (c.tenant_id, c.id) = (d.tenant_id, d.claim_id)
        UNION ALL
        SELECT 34, 'case_authorities', ARRAY[d.id::text], jsonb_build_object('case', c.claim_number, 'kind', d.kind, 'scope', d.scope, 'purpose', d.purpose, 'grantedAt', d.granted_at, 'expiresAt', d.expires_at, 'revokedAt', d.revoked_at)
         FROM authority_data d JOIN case_data c ON (c.tenant_id, c.id) = (d.tenant_id, d.claim_id)
        UNION ALL
        SELECT 35, 'case_correspondence', ARRAY[d.id::text], jsonb_build_object('case', c.claim_number, 'direction', d.direction, 'organisation', d.party_organisation, 'channel', d.channel, 'at', d.occurred_at, 'body', d.body)
         FROM correspondence_data d JOIN case_data c ON (c.tenant_id, c.id) = (d.tenant_id, d.claim_id)
        UNION ALL
        SELECT 36, 'case_agreements', ARRAY[d.id::text], jsonb_build_object('case', c.claim_number, 'accepted_at', d.accepted_at, 'created_at', d.created_at, 'decision_type', d.decision_type, 'decline_reason_code', d.decline_reason_code, 'signed_at', d.signed_at, 'terms_version', d.terms_version)
         FROM agreement_data d JOIN case_data c ON (c.tenant_id, c.id) = (d.tenant_id, d.claim_id)
        UNION ALL
        SELECT 37, 'document_reading_consents', ARRAY[d.id::text], jsonb_build_object('consent_type', d.consent_type,'granted_at', d.granted_at,'locale', d.locale,'privacy_version', d.privacy_version,'processing_purpose', d.processing_purpose,'recorded_at', d.recorded_at,'status', d.status,'withdrawn_at', d.withdrawn_at)
         FROM ai_consent_data d
        UNION ALL
        SELECT 38, 'policies', ARRAY[d.id::text], jsonb_build_object('created_at', d.created_at)
         FROM policy_data d
        UNION ALL
        SELECT 39, 'help_requests', ARRAY[d.id::text], jsonb_build_object('subject', d.subject, 'message', d.message, 'status', d.status, 'answer', d.public_response, 'reply', d.member_reply, 'createdAt', d.created_at)
         FROM help_data d
        UNION ALL
        SELECT 40, 'contact_requests', ARRAY[d.id::text], jsonb_build_object('outcome', d.outcome, 'createdAt', d.created_at)
         FROM contact_request_data d
        UNION ALL
        SELECT 41, 'service_requests', ARRAY[d.id::text], jsonb_build_object('service', d.service_code, 'status', d.status, 'requestedAt', d.requested_at)
         FROM service_request_data d
        UNION ALL
        SELECT 42, 'services_used', ARRAY[d.id::text], jsonb_build_object('service', d.service_code, 'usedAt', d.used_at)
         FROM service_use_data d
        UNION ALL
        SELECT 43, 'partner_discounts', ARRAY[d.id::text], jsonb_build_object('partner', d.partner_name, 'usedAt', d.used_at)
         FROM discount_data d
        UNION ALL
        SELECT 44, 'referrals', ARRAY[d.id::text], jsonb_build_object('role', CASE WHEN d.referrer_id = subject_request.user_id THEN 'referrer' ELSE 'referred' END, 'status', d.status, 'createdAt', d.created_at)
         FROM referral_data d
        UNION ALL
        SELECT 45, 'referral_rewards', ARRAY[d.id::text], jsonb_build_object('status', d.status, 'cents', d.reward_cents, 'currency', d.currency_code)
         FROM reward_data d
        UNION ALL
        SELECT 46, 'document_views', ARRAY[d.id::text], jsonb_build_object('access', d.access_type, 'at', d.accessed_at, 'ipAddress', d.ip_address)
         FROM view_data d
        UNION ALL
        SELECT 47, 'own_actions', ARRAY[d.id::text], jsonb_build_object('action', d.action, 'at', d.created_at, 'reason', d.metadata ->> 'reason', 'ipAddress', coalesce(d.metadata ->> 'ipAddress', d.metadata ->> 'ip'), 'userAgent', d.metadata ->> 'userAgent')
         FROM audit_data d
        UNION ALL
        SELECT 48, 'notes_for_review', ARRAY[d.id::text], jsonb_build_object('type', d.type, 'content', d.content, 'createdAt', d.created_at)
         FROM note_data d
        UNION ALL
        SELECT 49, 'activities_for_review', ARRAY[d.id::text], jsonb_build_object('type', d.type, 'subject', d.subject, 'description', d.description)
         FROM activity_data d
        UNION ALL
        SELECT 50, 'documents', ARRAY[d.id::text], jsonb_build_object('type', d.mime_type, 'size', d.file_size)
          FROM document_data d WHERE (d.entity_type = 'member' AND d.entity_id = subject_request.user_id)
            OR (d.entity_type = 'claim' AND d.entity_id IN (SELECT c.id FROM case_data c))
            OR (d.entity_type = 'policy' AND d.entity_id IN (SELECT p.id FROM policy_data p))
            OR (d.entity_type = 'payment_attempt' AND d.entity_id IN (
              SELECT a.id FROM attempt_data a WHERE a.lead_id IN (SELECT id FROM member_contacts)))
        UNION ALL
        SELECT 51, 'first_payments', ARRAY[d.id::text], jsonb_build_object('method', d.method, 'status', d.status, 'amount', d.amount, 'currency', d.currency)
         FROM attempt_data d WHERE d.lead_id IN (SELECT id FROM member_contacts)
        UNION ALL
        SELECT 52, 'help_reasons_for_review', ARRAY[d.id::text], jsonb_build_object('closed', d.close_reason, 'reassigned', d.reassign_reason)
         FROM help_data d WHERE coalesce(d.close_reason, d.reassign_reason) IS NOT NULL
        UNION ALL
        SELECT 53, 'contact_notes_for_review', ARRAY['member_leads', d.id::text], to_jsonb(d.notes) FROM first_contact_data d
          WHERE d.notes IS NOT NULL AND d.id IN (SELECT id FROM member_contacts)
        UNION ALL
        SELECT 53, 'contact_notes_for_review', ARRAY['crm_leads', d.id::text], to_jsonb(d.notes) FROM sales_contact_data d
          WHERE d.notes IS NOT NULL AND d.id IN (SELECT id FROM sales_contacts)
        UNION ALL
        SELECT 53, 'contact_notes_for_review', ARRAY['lead_payment_attempts', d.id::text], to_jsonb(d.verification_note) FROM attempt_data d
          WHERE d.verification_note IS NOT NULL AND d.lead_id IN (SELECT id FROM member_contacts)
        UNION ALL
        SELECT 55, 'notices', ARRAY['unconfirmed_rows', u.table_name], jsonb_build_object('kind', 'unconfirmed_rows', 'relation', u.table_name, 'count', count(*))
          FROM unproven u WHERE NOT u.other_account
            AND NOT EXISTS (SELECT FROM confirmed_rows c
              WHERE c.item_key = jsonb_build_array(u.table_name, to_jsonb(u.row_key))::text)
          GROUP BY u.table_name
        UNION ALL
        SELECT 55, 'notices', ARRAY['unconfirmed_rows', 'lead_payment_attempts'],
          jsonb_build_object('kind', 'unconfirmed_rows', 'relation', 'lead_payment_attempts', 'count', count(*))
          FROM attempt_data a WHERE NOT EXISTS (SELECT FROM member_contacts c WHERE c.id = a.lead_id)
          HAVING count(*) > 0
        UNION ALL
        SELECT 55, 'notices', ARRAY['unconfirmed_rows', 'membership_sales'],
          jsonb_build_object('kind', 'unconfirmed_rows', 'relation', 'membership_sales', 'count', count(*))
          FROM sale_data a WHERE a.action = 'confirm' AND NOT EXISTS (SELECT FROM member_sales s WHERE s.id = a.id)
          HAVING count(*) > 0
        UNION ALL
        SELECT 55, 'notices', ARRAY['unconfirmed_rows', 'membership_payments'],
          jsonb_build_object('kind', 'unconfirmed_rows', 'relation', 'membership_payments', 'count', count(*))
          FROM payment_data a WHERE a.action = 'confirm' AND NOT EXISTS (SELECT FROM member_sales s WHERE s.id = a.sale_id)
          HAVING count(*) > 0
        UNION ALL
        SELECT 55, 'notices', ARRAY['other_account', u.table_name], jsonb_build_object('kind', 'other_account', 'relation', u.table_name, 'count', count(*))
          FROM unproven u WHERE u.other_account GROUP BY u.table_name
        UNION ALL
        SELECT 55, 'notices', ARRAY['files_withheld'], jsonb_build_object('kind', 'files_withheld', 'count', count(DISTINCT h.digest))
          FROM (SELECT digest FROM holders UNION SELECT digest FROM withheld_contact_files) h HAVING count(*) > 0
        UNION ALL
        SELECT 55, 'notices', ARRAY['policy_values_withheld'], jsonb_build_object('kind', 'policy_values_withheld', 'count', count(*))
          FROM policy_data HAVING count(*) > 0
        UNION ALL
        SELECT 55, 'notices', ARRAY['pack_documents_kept'], jsonb_build_object('kind', 'pack_documents_kept', 'count', count(*))
          FROM scoped s WHERE s.table_name = 'documents' AND s.parent_table = 'share_packs'
            AND s.own AND s.action = 'keep' HAVING count(*) > 0
    ) AS parts(number, name, item_key, value)
  ), keyed_parts AS (
    SELECT p.candidates, jsonb_agg(jsonb_build_array(p.number, p.item_key, p.value)
      ORDER BY p.number, p.item_key COLLATE "C", p.value::text COLLATE "C") AS rows
    FROM part_rows p GROUP BY p.candidates
  ), review_digest AS (
    SELECT encode(sha256(convert_to(jsonb_build_array('wp13c-review-v1', b.facts,
      (SELECT coalesce(jsonb_agg(jsonb_build_array(r.item_key, r.bytes)
        ORDER BY r.item_key COLLATE "C"), '[]') FROM row_candidates r),
      (SELECT coalesce(jsonb_agg(jsonb_build_array(u.table_name, u.row_key, u.created_at,
        u.name_is_account, u.phone_known, u.older_than_account, u.other_account)
        ORDER BY u.table_name COLLATE "C", u.row_key COLLATE "C"), '[]') FROM unproven u),
      coalesce((SELECT k.rows FROM keyed_parts k WHERE k.candidates), '[]')
    )::text, 'UTF8')), 'hex') AS value FROM binding b
  ),
  labels(number, name) AS (VALUES
    (1, 'account'), (2, 'sign_in_methods'), (3, 'sessions'), (4, 'legal_acceptances'),
    (5, 'subscriptions'), (6, 'membership_periods'), (7, 'membership_cards'), (8, 'membership_sales'),
    (9, 'membership_payments'), (10, 'invoices'), (11, 'renewal_notices'), (12, 'imported_membership'),
    (13, 'office_registration'), (14, 'company_list'), (15, 'first_contact'), (16, 'sales_contact'),
    (17, 'downloads'), (18, 'family_members'), (19, 'notification_settings'), (20, 'language'),
    (21, 'push_devices'), (22, 'notifications'), (23, 'survey_answers'), (24, 'service_emails'),
    (25, 'campaign_emails'), (26, 'deliveries'), (27, 'saved_drafts'), (28, 'cases'),
    (29, 'case_facts'), (30, 'case_messages'), (31, 'case_history'), (32, 'case_documents'),
    (33, 'case_requests'), (34, 'case_authorities'), (35, 'case_correspondence'), (36, 'case_agreements'),
    (37, 'document_reading_consents'), (38, 'policies'), (39, 'help_requests'), (40, 'contact_requests'),
    (41, 'service_requests'), (42, 'services_used'), (43, 'partner_discounts'), (44, 'referrals'),
    (45, 'referral_rewards'), (46, 'document_views'), (47, 'own_actions'), (48, 'notes_for_review'),
    (49, 'activities_for_review'), (50, 'documents'), (51, 'first_payments'), (52, 'help_reasons_for_review'),
    (53, 'contact_notes_for_review'), (54, 'files'), (55, 'notices')
  ), output AS (
    SELECT l.number AS n, l.name AS part, coalesce(
      jsonb_agg(p.value ORDER BY p.value::text COLLATE "C") FILTER (WHERE p.value IS NOT NULL), '[]') AS records
    FROM labels l LEFT JOIN part_rows p ON (l.number, l.name) = (p.number, p.name) AND NOT p.candidates
    GROUP BY l.number, l.name
  )
  SELECT r.value AS reviewed, encode(sha256(convert_to(jsonb_build_array('wp13c-approved-v1', b.facts,
      confirmations, coalesce((SELECT k.rows FROM keyed_parts k WHERE NOT k.candidates), '[]')
    )::text, 'UTF8')), 'hex') AS approved,
    (SELECT jsonb_agg(jsonb_build_object('n', o.n, 'part', o.part, 'records', o.records) ORDER BY o.n)
      FROM output o) AS parts,
    (SELECT count(*) FROM supplied_rows s
      JOIN jsonb_to_recordset(confirmations) c(kind text, item_key text, digest text)
        ON (c.kind, c.item_key) = ('row', s.item_key)
        AND c.digest = encode(sha256(convert_to(
          jsonb_build_array('wp13c-row-v2', s.item_key, r.value)::text, 'UTF8')), 'hex')
    ) AS matched
  FROM binding b CROSS JOIN review_digest r
$projection$;
  review_command constant text := replace(replace($review$
CREATE OR REPLACE FUNCTION public.privacy_review(p_request text)
RETURNS TABLE (item text, name text, n bigint, facts jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on
SET lock_timeout = '5s'
AS $body$
DECLARE
  confirmations constant jsonb := '[]';
  caller_timezone constant text := current_setting('TimeZone');
  request public.privacy_requests;
  published_scope jsonb;
  fresh_scope jsonb;
  published_run integer;
  fresh_run integer;
BEGIN
  PERFORM public.privacy_session(p_request);
  PERFORM set_config('privacy.tenant',
    (SELECT r.tenant_id FROM public.privacy_requests r WHERE r.id = p_request), true);
  PERFORM public.privacy_stops(p_request);
  SELECT * INTO request FROM public.privacy_requests r WHERE r.id = p_request FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REQUEST_STATE' USING ERRCODE = 'P1301'; END IF;
  -- Canonicalize temporal values as in approval/export without changing this routine's settings.
  PERFORM set_config('TimeZone', 'UTC', true);
  -- The request lock and result tuples survive the rollback of the first build.
  BEGIN
    PERFORM public.privacy_scope(p_request);
    PERFORM public.privacy_stops(p_request);
    SELECT * INTO STRICT request FROM public.privacy_requests r WHERE r.id = p_request;
    RETURN QUERY
    WITH contacts AS MATERIALIZED (
      SELECT * FROM public.privacy_unproven(p_request)
    ), eligible_leads AS (
      SELECT u.row_key[1] AS id FROM contacts u WHERE u.table_name = 'member_leads' AND NOT u.other_account
    ), attempts AS (
      SELECT a.id, a.lead_id FROM public.lead_payment_attempts a JOIN eligible_leads l ON l.id = a.lead_id
      WHERE a.tenant_id = request.tenant_id
    ), sales AS (
      SELECT a.id, a.lead_id FROM public.membership_sales a JOIN eligible_leads l ON l.id = a.lead_id
      WHERE a.tenant_id = request.tenant_id AND a.member_user_id IS NULL
    ), candidates AS MATERIALIZED (
      SELECT 'lead_payment_attempts' AS table_name, ARRAY[a.id] AS row_key, a.lead_id FROM attempts a
      UNION ALL
      SELECT 'membership_sales', ARRAY[a.id], a.lead_id FROM sales a
      UNION ALL
      SELECT 'membership_payments', ARRAY[p.id::text], a.lead_id FROM public.membership_payments p
        JOIN sales a ON a.id = p.sale_id WHERE p.tenant_id = request.tenant_id
      UNION ALL
      SELECT 'documents', ARRAY[d.id], a.lead_id FROM public.documents d
        JOIN attempts a ON a.id = d.entity_id
        WHERE d.tenant_id = request.tenant_id AND d.entity_type = 'payment_attempt' AND d.deleted_at IS NULL
    ), stored AS (
      SELECT s.table_name, s.row_key, s.action, s.own FROM public.privacy_scope_rows s
        WHERE (s.tenant_id, s.request_id) = (request.tenant_id, request.id)
    ), no_key_rows AS (
      SELECT s.table_name, s.row_key FROM stored s
        WHERE s.action <> 'confirm'
          OR s.table_name NOT IN ('lead_payment_attempts', 'membership_sales', 'membership_payments', 'documents')
      UNION
      SELECT c.table_name, c.row_key FROM candidates c
    )
    SELECT lines.item, lines.name, lines.n, lines.facts FROM (
      SELECT s.action, s.table_name, count(*), NULL::jsonb FROM stored s
        WHERE s.action <> 'confirm' GROUP BY 1, 2
      UNION ALL
      SELECT 'confirm', c.table_name, count(*), jsonb_build_object('key', ARRAY[c.lead_id])
        FROM candidates c WHERE c.table_name <> 'documents' GROUP BY c.table_name, c.lead_id
      UNION ALL
      SELECT 'unproven', u.table_name, 1, jsonb_build_object('key', u.row_key, 'created', u.created_at,
        'nameIsAccount', u.name_is_account, 'phoneKnown', u.phone_known, 'olderThanAccount', u.older_than_account)
        FROM contacts u WHERE NOT u.other_account
      UNION ALL
      SELECT 'other_account', u.table_name, count(*), NULL FROM contacts u
        WHERE u.other_account GROUP BY 2
      UNION ALL
      SELECT 'file', h.digest, count(*), jsonb_build_object('family', h.family, 'folderOf', h.folder_of,
        'holders', jsonb_agg(jsonb_build_object('table', h.table_name, 'key', h.row_key,
          'sameTenant', h.same_tenant, 'inScope', h.in_scope) ORDER BY h.table_name, h.row_key))
        FROM (
          SELECT f.*, bool_or(f.in_scope OR (f.table_name = 'ai_runs' AND f.folder_of = 'account'))
            OVER (PARTITION BY f.digest) AS public_digest
          FROM public.privacy_file_holders(p_request) f
        ) h WHERE h.public_digest GROUP BY h.digest, h.family, h.folder_of
      UNION ALL
      SELECT 'values', 'policies', count(r.run_id), jsonb_build_object('key', r.policy_id, 'runs',
        coalesce(jsonb_agg(jsonb_build_object('key', r.run_id, 'readsPolicyFile', r.reads_policy_file)
          ORDER BY r.run_id) FILTER (WHERE r.run_id IS NOT NULL), '[]'))
        FROM public.privacy_policy_runs(p_request) r JOIN public.policies p
          ON (p.tenant_id, p.id, p.user_id) = (request.tenant_id, r.policy_id, request.user_id)
        GROUP BY r.policy_id
      UNION ALL
      -- Always open here, because this call has just built a new scope.
      SELECT 'open_point', 'explicit role grants checked by a person', 1, jsonb_build_object(
        'scopeRun', subject_request.scope_run, 'open', subject_request.roles_checked_run IS DISTINCT FROM subject_request.scope_run,
        'lastCheckedBy', subject_request.roles_checked_by, 'lastCheckedAt', subject_request.roles_checked_at, 'lastFound', subject_request.roles_found,
        'reviewDigest', digest.reviewed)
        FROM public.privacy_requests subject_request
        CROSS JOIN LATERAL (@PROJECTION@) digest WHERE subject_request.id = p_request
      UNION ALL
      -- Named on every request: for these tables the command can show a row, never the absence of one.
      SELECT 'no_key', m.table_name, (SELECT count(*) FROM no_key_rows s
          WHERE s.table_name = m.table_name), NULL
        FROM public.privacy_map m WHERE m.no_key AND m.readable
      UNION ALL
      SELECT 'not_read', m.table_name, NULL, NULL FROM public.privacy_map m
        WHERE NOT m.readable AND (m.holds = 'member' OR m.table_name = 'user_roles'
          OR left(m.table_name, 11) = 'pilot_role_' OR (m.holds <> 'command' AND EXISTS (
            SELECT FROM pg_constraint k WHERE k.contype = 'f'
              AND k.conrelid = to_regclass(format('public.%I', m.table_name))
              AND k.confrelid = 'public."user"'::regclass)))
    ) AS lines(item, name, n, facts)
    WHERE NOT EXISTS (
      SELECT FROM candidates c JOIN stored s USING (table_name, row_key) WHERE s.own
    )
    ORDER BY 1, 2, 4;
    IF NOT FOUND THEN RAISE EXCEPTION 'RESULT_CHANGED' USING ERRCODE = 'P1318'; END IF;
@PUBLISHED@    published_run := request.scope_run;
    RAISE SQLSTATE 'P1398';
  EXCEPTION WHEN SQLSTATE 'P1398' THEN NULL;
  END;

  -- Only this build lasts, so the review advances the scope generation once.
  PERFORM public.privacy_scope(p_request);
  PERFORM public.privacy_stops(p_request);
@FRESH@  SELECT r.scope_run INTO STRICT fresh_run FROM public.privacy_requests r WHERE r.id = p_request;
  IF fresh_scope IS DISTINCT FROM published_scope OR fresh_run IS DISTINCT FROM published_run THEN
    RAISE EXCEPTION 'RESULT_CHANGED' USING ERRCODE = 'P1318';
  END IF;
  PERFORM set_config('TimeZone', caller_timezone, true);
EXCEPTION WHEN OTHERS OR query_canceled OR assert_failure THEN
  PERFORM public.privacy_entry_failure(SQLSTATE);
END;
$body$;
$review$, '@PUBLISHED@', replace(replace(read_scope, '@INDENT@', '  '), '@SCOPE@', 'published_scope')),
  '@FRESH@', replace(replace(read_scope, '@INDENT@', ''), '@SCOPE@', 'fresh_scope'));
  approve_command constant text := $approve$
CREATE FUNCTION public.privacy_approve(p_request text, p_proof text, p_review_digest text, p_confirmations text[]) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on SET lock_timeout = '5s'
SET TimeZone = 'UTC'
AS $body$
DECLARE
  request public.privacy_requests;
  locked record;
  locked_row integer;
  published_scope jsonb;
  fresh_scope jsonb;
  generation integer;
  confirmations jsonb;
  matched_confirmations bigint;
  review_digest_now text;
  approved_digest_now text;
  supplied text;
  decoded jsonb;
  previous record;
  approved_time timestamptz;
BEGIN
  PERFORM public.privacy_session(p_request);
  SELECT * INTO request FROM public.privacy_requests WHERE id = p_request;
  IF NOT FOUND OR request.kind <> 'export' OR request.state NOT IN ('open', 'approved') OR request.export_audit_id IS NOT NULL
  THEN RAISE EXCEPTION 'REQUEST_STATE' USING ERRCODE = 'P1301'; END IF;
  IF request.opened_by = session_user THEN RAISE EXCEPTION 'SAME_LOGIN' USING ERRCODE = 'P1317'; END IF;
  IF p_proof IS DISTINCT FROM request.proof THEN
    RAISE EXCEPTION 'IDENTITY' USING ERRCODE = 'P1306';
  END IF;
  PERFORM set_config('privacy.tenant', request.tenant_id, true);
  generation := request.scope_run;
  PERFORM public.privacy_use_role_check(p_request, generation, 'approve');
  SELECT * INTO STRICT request FROM public.privacy_requests WHERE id = p_request;
  IF request.kind <> 'export' OR request.state NOT IN ('open', 'approved') OR request.export_audit_id IS NOT NULL
  THEN RAISE EXCEPTION 'REQUEST_STATE' USING ERRCODE = 'P1301'; END IF;
  IF request.opened_by = session_user THEN RAISE EXCEPTION 'SAME_LOGIN' USING ERRCODE = 'P1317'; END IF;
  IF p_proof IS DISTINCT FROM request.proof THEN
    RAISE EXCEPTION 'IDENTITY' USING ERRCODE = 'P1306';
  END IF;
  IF p_confirmations IS NULL OR cardinality(p_confirmations) > 1024
    OR coalesce(array_ndims(p_confirmations), 1) <> 1 OR p_review_digest IS NULL
    OR p_review_digest !~ '^[0-9a-f]{64}$'
  THEN RAISE EXCEPTION 'RESULT_CHANGED' USING ERRCODE = 'P1318'; END IF;
  confirmations := '[]'::jsonb;
  FOREACH supplied IN ARRAY p_confirmations LOOP
    IF supplied IS NULL OR octet_length(supplied) > 4096 THEN
      RAISE EXCEPTION 'RESULT_CHANGED' USING ERRCODE = 'P1318';
    END IF;
    BEGIN
      decoded := supplied::jsonb;
    EXCEPTION WHEN invalid_text_representation OR untranslatable_character THEN
      RAISE EXCEPTION 'RESULT_CHANGED' USING ERRCODE = 'P1318';
    END;
    IF jsonb_typeof(decoded) <> 'array' THEN
      RAISE EXCEPTION 'RESULT_CHANGED' USING ERRCODE = 'P1318';
    END IF;
    IF jsonb_array_length(decoded) <> 3 OR decoded::text <> supplied
      OR jsonb_typeof(decoded -> 0) IS DISTINCT FROM 'string'
      OR jsonb_typeof(decoded -> 1) IS DISTINCT FROM 'string'
      OR jsonb_typeof(decoded -> 2) IS DISTINCT FROM 'string'
      OR decoded ->> 0 NOT IN ('row', 'file', 'policy_values')
      OR btrim(decoded ->> 1) = '' OR (decoded ->> 2) !~ '^[0-9a-f]{64}$'
      OR EXISTS (SELECT FROM jsonb_to_recordset(confirmations) AS c(kind text, item_key text)
        WHERE (c.kind, c.item_key) = (decoded ->> 0, decoded ->> 1))
    THEN RAISE EXCEPTION 'RESULT_CHANGED' USING ERRCODE = 'P1318'; END IF;
    confirmations := confirmations || jsonb_build_array(jsonb_build_object(
      'kind', decoded ->> 0, 'item_key', decoded ->> 1, 'digest', decoded ->> 2));
  END LOOP;
  SELECT coalesce(jsonb_agg(c.value ORDER BY (c.value ->> 'kind') COLLATE "C",
    (c.value ->> 'item_key') COLLATE "C"), '[]') INTO confirmations
    FROM jsonb_array_elements(confirmations) c(value);
  -- No approved column identifies the stored object version, and the complete run paths
  -- are unavailable to the command owner. File and policy-value confirmations need that evidence.
  IF EXISTS (SELECT FROM jsonb_to_recordset(confirmations) AS c(kind text)
    WHERE c.kind IN ('file', 'policy_values'))
  THEN RAISE EXCEPTION 'MAP_INCOMPLETE' USING ERRCODE = 'P1314'; END IF;

@LOCK_AND_SCOPE@
  IF NOT pg_has_role(session_user, 'interdomestik_privacy_approver', 'USAGE') THEN
    RAISE EXCEPTION 'REQUEST_STATE' USING ERRCODE = 'P1301';
  END IF;

  SELECT candidate.reviewed, candidate.approved, candidate.matched
    INTO review_digest_now, approved_digest_now, matched_confirmations
    FROM public.privacy_requests subject_request CROSS JOIN LATERAL (@PROJECTION@) candidate
    WHERE subject_request.id = p_request;
  IF review_digest_now IS DISTINCT FROM p_review_digest
    OR matched_confirmations IS DISTINCT FROM jsonb_array_length(confirmations)::bigint THEN
    RAISE EXCEPTION 'RESULT_CHANGED' USING ERRCODE = 'P1318';
  END IF;
  -- The replacement deletes only exact keys visible in this published generation.
  FOR previous IN SELECT c.scope_run, c.kind, c.item_key FROM public.privacy_confirmations c
    WHERE (c.tenant_id, c.request_id, c.scope_run) = (request.tenant_id, request.id, generation)
  LOOP
    DELETE FROM public.privacy_confirmations c
      WHERE (c.tenant_id, c.request_id, c.scope_run, c.kind, c.item_key) =
        (request.tenant_id, request.id, previous.scope_run, previous.kind, previous.item_key);
  END LOOP;
  approved_time := clock_timestamp();
  UPDATE public.privacy_requests r SET state = 'approved', approved_by = session_user,
    approved_at = approved_time, expires_at = approved_time + interval '7 days',
    approved_scope_run = generation, approved_digest = approved_digest_now
    WHERE (r.tenant_id, r.id, r.scope_run) = (request.tenant_id, request.id, generation);
  IF NOT FOUND THEN RAISE EXCEPTION 'RESULT_CHANGED' USING ERRCODE = 'P1318'; END IF;
  INSERT INTO public.privacy_confirmations (tenant_id, request_id, scope_run, kind, item_key, digest)
    SELECT request.tenant_id, request.id, generation, c.kind, c.item_key, c.digest
    FROM jsonb_to_recordset(confirmations) AS c(kind text, item_key text, digest text);
  RETURN;
EXCEPTION WHEN OTHERS OR query_canceled OR assert_failure THEN
  PERFORM public.privacy_entry_failure(SQLSTATE);
END;
$body$;
$approve$;
  export_command constant text := $export$
CREATE FUNCTION public.privacy_export(p_request text) RETURNS TABLE (n integer, part text, records jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on SET lock_timeout = '5s'
SET TimeZone = 'UTC'
AS $body$
DECLARE
  request public.privacy_requests;
  locked record;
  locked_row integer;
  published_scope jsonb;
  fresh_scope jsonb;
  generation integer;
  confirmations jsonb;
  copy_parts jsonb;
  matched_confirmations bigint;
  approved_digest_now text;
  receipt text;
  counts jsonb;
BEGIN
  PERFORM public.privacy_session(p_request);
  SELECT * INTO request FROM public.privacy_requests WHERE id = p_request;
  IF NOT FOUND OR request.kind <> 'export' OR request.state <> 'approved' OR request.export_audit_id IS NOT NULL
    OR request.approved_by IS NULL OR request.approved_at IS NULL OR request.expires_at IS NULL
    OR request.expires_at <= clock_timestamp() OR request.expires_at > request.approved_at + interval '7 days'
    OR request.approved_digest IS NULL
  THEN RAISE EXCEPTION 'REQUEST_STATE' USING ERRCODE = 'P1301'; END IF;
  IF request.approved_by = session_user THEN RAISE EXCEPTION 'SAME_LOGIN' USING ERRCODE = 'P1317'; END IF;
  PERFORM set_config('privacy.tenant', request.tenant_id, true);
  generation := request.scope_run;
  PERFORM public.privacy_use_role_check(p_request, generation, 'export');
  SELECT * INTO STRICT request FROM public.privacy_requests WHERE id = p_request;
  IF request.kind <> 'export' OR request.state <> 'approved' OR request.export_audit_id IS NOT NULL
    OR request.approved_by IS NULL OR request.approved_at IS NULL OR request.expires_at IS NULL
    OR request.expires_at <= clock_timestamp() OR request.expires_at > request.approved_at + interval '7 days'
    OR request.approved_digest IS NULL
  THEN RAISE EXCEPTION 'REQUEST_STATE' USING ERRCODE = 'P1301'; END IF;
  IF request.approved_by = session_user THEN RAISE EXCEPTION 'SAME_LOGIN' USING ERRCODE = 'P1317'; END IF;
  IF request.approved_scope_run IS DISTINCT FROM generation THEN
    RAISE EXCEPTION 'RESULT_CHANGED' USING ERRCODE = 'P1318';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('kind', c.kind, 'item_key', c.item_key, 'digest', c.digest)
    ORDER BY c.kind COLLATE "C", c.item_key COLLATE "C"), '[]') INTO confirmations
    FROM public.privacy_confirmations c
    WHERE (c.tenant_id, c.request_id, c.scope_run) = (request.tenant_id, request.id, generation);
  -- No approved column identifies the stored object version, and the complete run paths
  -- are unavailable to the command owner. File and policy-value confirmations need that evidence.
  IF EXISTS (SELECT FROM jsonb_to_recordset(confirmations) AS c(kind text)
    WHERE c.kind IN ('file', 'policy_values'))
  THEN RAISE EXCEPTION 'MAP_INCOMPLETE' USING ERRCODE = 'P1314'; END IF;

@LOCK_AND_SCOPE@
  IF NOT pg_has_role(session_user, 'interdomestik_privacy_operator', 'USAGE') THEN
    RAISE EXCEPTION 'REQUEST_STATE' USING ERRCODE = 'P1301';
  END IF;

  SELECT candidate.approved, candidate.parts, candidate.matched
    INTO approved_digest_now, copy_parts, matched_confirmations
    FROM public.privacy_requests subject_request CROSS JOIN LATERAL (@PROJECTION@) candidate
    WHERE subject_request.id = p_request;
  IF approved_digest_now IS DISTINCT FROM request.approved_digest
    OR matched_confirmations IS DISTINCT FROM jsonb_array_length(confirmations)::bigint THEN
    RAISE EXCEPTION 'RESULT_CHANGED' USING ERRCODE = 'P1318';
  END IF;
  IF request.expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'REQUEST_STATE' USING ERRCODE = 'P1301';
  END IF;
  receipt := gen_random_uuid()::text;
  SELECT jsonb_object_agg(p.part, jsonb_array_length(p.records)) INTO counts
    FROM jsonb_to_recordset(copy_parts) AS p(part text, records jsonb);
  UPDATE public.privacy_requests r SET state = 'exported', export_audit_id = receipt
    WHERE (r.tenant_id, r.id, r.scope_run) = (request.tenant_id, request.id, generation)
      AND r.state = 'approved' AND r.export_audit_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'REQUEST_STATE' USING ERRCODE = 'P1301'; END IF;
  INSERT INTO public.audit_log (id, tenant_id, action, entity_type, entity_id, metadata)
    VALUES (receipt, request.tenant_id, 'privacy.export_executed', 'user', request.user_id,
      jsonb_build_object('request', request.id, 'method', 'command', 'counts', counts));
  RETURN QUERY SELECT p.n, p.part, p.records
    FROM jsonb_to_recordset(copy_parts) AS p(n integer, part text, records jsonb) ORDER BY p.n;
EXCEPTION WHEN OTHERS OR query_canceled OR assert_failure THEN
  PERFORM public.privacy_entry_failure(SQLSTATE);
END;
$body$;
$export$;
BEGIN
  EXECUTE replace(review_command, '@PROJECTION@', projection);
  EXECUTE replace(replace(approve_command, '@LOCK_AND_SCOPE@', lock_and_scope), '@PROJECTION@', projection);
  EXECUTE replace(replace(export_command, '@LOCK_AND_SCOPE@', lock_and_scope), '@PROJECTION@', projection);
END;
$commands$;
--> statement-breakpoint
DO $routine_acl$
DECLARE
  routine regprocedure;
  grantee text;
BEGIN
  FOREACH routine IN ARRAY ARRAY[
    'public.privacy_use_role_check(text,integer,text)'::regprocedure,
    'public.privacy_record_role_check(text,integer,integer,text,uuid)'::regprocedure,
    'public.privacy_approve(text,text,text,text[])'::regprocedure,
    'public.privacy_export(text)'::regprocedure
  ] LOOP
    FOR grantee IN SELECT coalesce(r.rolname, 'PUBLIC')
      FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      LEFT JOIN pg_roles r ON r.oid = a.grantee WHERE p.oid = routine AND a.grantee <> p.proowner
    LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', routine,
        CASE WHEN grantee = 'PUBLIC' THEN 'PUBLIC' ELSE quote_ident(grantee) END);
    END LOOP;
  END LOOP;
END;
$routine_acl$;
GRANT EXECUTE ON FUNCTION public.privacy_approve(text,text,text,text[]),
  public.privacy_record_role_check(text,integer,integer,text,uuid) TO interdomestik_privacy_approver;
GRANT EXECUTE ON FUNCTION public.privacy_export(text) TO interdomestik_privacy_operator;
--> statement-breakpoint
DO $owner_cleanup$
DECLARE
  migration_owner constant name := current_setting('privacy.copy_migration_owner', true);
  temporary_member constant boolean := current_setting('privacy.copy_temporary_member', true)::boolean;
  previous_row_security constant text := current_setting('privacy.copy_migration_row_security', true);
BEGIN
  IF migration_owner IS NULL OR migration_owner = '' OR temporary_member IS NULL
    OR previous_row_security IS NULL OR previous_row_security NOT IN ('on', 'off')
  THEN RAISE EXCEPTION 'WP-13c routine install must run in one transaction'; END IF;
  EXECUTE format('SET LOCAL ROLE %I', migration_owner);
  REVOKE CREATE ON SCHEMA public FROM interdomestik_privacy_owner;
  IF temporary_member THEN
    REVOKE interdomestik_privacy_owner FROM CURRENT_USER GRANTED BY CURRENT_USER;
  END IF;
  IF has_schema_privilege('interdomestik_privacy_owner', 'public', 'CREATE')
    OR (temporary_member AND pg_has_role(current_user, 'interdomestik_privacy_owner', 'SET'))
  THEN RAISE EXCEPTION 'WP-13c routine install left temporary rights'; END IF;
  PERFORM set_config('row_security', previous_row_security, true);
  PERFORM set_config('privacy.copy_migration_owner', '', true);
  PERFORM set_config('privacy.copy_temporary_member', '', true);
  PERFORM set_config('privacy.copy_migration_row_security', '', true);
END;
$owner_cleanup$;
