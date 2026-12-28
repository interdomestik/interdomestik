-- WP-13c slice 1a, owner approval 134: product column reads and SELECT policies only.
-- The approved proposal on ade383b2b derived the owner list from the 0130 map,
-- links, member foreign keys and named policy dependencies. Pin that list here:
-- the release login cannot query the forced-RLS map or call the private helper,
-- and neither a changed map nor a new foreign key may expand the grants.
-- Also SQL-managed here: privacy_owner_read, privacy_owner_only, privacy_owner_hidden,
-- privacy_lookup_read and privacy_lookup_unassigned.
CREATE POLICY privacy_owner_hidden ON public.branches AS RESTRICTIVE FOR SELECT
  TO interdomestik_privacy_owner USING (false);
--> statement-breakpoint
CREATE POLICY privacy_owner_hidden ON public.membership_import_assignments AS RESTRICTIVE FOR SELECT
  TO interdomestik_privacy_owner USING (false);
--> statement-breakpoint
CREATE POLICY privacy_owner_hidden ON public.membership_import_lists AS RESTRICTIVE FOR SELECT
  TO interdomestik_privacy_owner USING (false);
--> statement-breakpoint
CREATE POLICY privacy_owner_hidden ON public.membership_office_cash_closes AS RESTRICTIVE FOR SELECT
  TO interdomestik_privacy_owner USING (false);
--> statement-breakpoint
DO $rights$
DECLARE
  owner_role constant oid := 'interdomestik_privacy_owner'::regrole;
  lookup_role constant oid := 'interdomestik_privacy_lookup'::regrole;
  privacy_roles constant oid[] := ARRAY[owner_role, lookup_role,
    'interdomestik_privacy_operator'::regrole::oid, 'interdomestik_privacy_approver'::regrole::oid];
  hidden_tables constant text[] := ARRAY['branches', 'membership_import_assignments', 'membership_import_lists', 'membership_office_cash_closes'];
  owner_columns constant jsonb := $columns$
  {
    "account": ["id", "userId"],
    "agent_clients": ["agent_id", "id", "member_id", "status", "tenant_id"],
    "agent_commissions": ["agent_id", "id", "member_id", "subscription_id", "tenant_id"],
    "ai_runs": ["document_id", "entity_id", "entity_type", "id", "requested_by", "reviewed_by", "tenant_id"],
    "audit_log": ["actor_id", "entity_id", "entity_type", "id", "tenant_id"],
    "automation_logs": ["id", "subscription_id", "tenant_id", "user_id"],
    "billing_invoices": ["id", "subscription_id", "tenant_id", "webhook_event_id"],
    "billing_ledger_entries": ["id", "invoice_id", "tenant_id", "webhook_event_id"],
    "branches": ["id", "is_active", "tenant_id"],
    "case_scoped_access_grants": ["actor_id", "case_id", "created_by_id", "id", "tenant_id"],
    "claim": ["access_tenant_id", "agent_id", "assignedById", "branch_id", "case_lifecycle_state", "id", "recovery_lifecycle_state", "staffId", "tenant_id", "userId"],
    "claim_authorities": ["claim_id", "evidence_document_id", "id", "jurisdiction_attested_by_user_id", "recorded_by_staff_id", "revoked_by_user_id", "tenant_id"],
    "claim_case_fields": ["claim_id", "tenant_id", "updated_by_staff_id"],
    "claim_correspondence": ["claim_id", "id", "in_reply_to_id", "recorded_by_staff_id", "recovery_authority_id", "representation_authority_id", "sharing_attested_by_user_id", "sharing_authority_id", "tenant_id"],
    "claim_correspondence_documents": ["claim_document_id", "claim_id", "correspondence_id", "tenant_id"],
    "claim_correspondence_received_documents": ["claim_document_id", "correspondence_id", "tenant_id"],
    "claim_correspondence_received_seals": ["claim_id", "correspondence_id", "tenant_id"],
    "claim_document_ai_extraction_consents": ["actor_id", "claim_id", "document_id", "id", "subject_id", "tenant_id"],
    "claim_documents": ["claim_id", "id", "tenant_id", "uploaded_by"],
    "claim_escalation_agreements": ["accepted_by_id", "claim_id", "id", "signed_by_user_id", "success_fee_resolved_by_id", "success_fee_subscription_id", "tenant_id"],
    "claim_inbound_pilot_cases": ["claim_id", "tenant_id"],
    "claim_information_request_evidence": ["acknowledged_by_staff_id", "document_id", "request_id", "submitted_by_member_id", "tenant_id"],
    "claim_information_requests": ["claim_id", "created_by_staff_id", "fulfilled_by_staff_id", "id", "responsible_staff_id", "tenant_id"],
    "claim_messages": ["claim_id", "id", "sender_id", "tenant_id"],
    "claim_recovery_no_fee_evidence": ["claim_id", "documented_by_id", "id", "tenant_id"],
    "claim_response_requests": ["answer_message_id", "answered_by", "claim_id", "id", "source_message_id", "tenant_id"],
    "claim_stage_history": ["changed_by_id", "claim_id", "id", "tenant_id"],
    "claim_threads": ["claim_id", "created_by", "id", "tenant_id"],
    "claim_tracking_tokens": ["claim_id", "id", "tenant_id"],
    "claim_transition_evidence": ["claim_id", "id", "recorded_by_id", "source_document_id", "tenant_id"],
    "commercial_action_idempotency": ["actor_user_id", "id", "tenant_id"],
    "crm_activities": ["agent_id", "id", "lead_id", "tenant_id"],
    "crm_deal_backfill_quarantine": ["deal_id", "id", "tenant_id"],
    "crm_deal_stage_history": ["actor_id", "deal_id", "id", "tenant_id"],
    "crm_deals": ["agent_id", "archived_by_id", "id", "lead_id", "tenant_id"],
    "crm_lead_ownership_history": ["agent_id", "changed_by_id", "id", "lead_id", "tenant_id"],
    "crm_lead_stage_history": ["changed_by_id", "id", "lead_id", "tenant_id"],
    "crm_leads": ["agent_id", "created_at", "email", "full_name", "id", "phone", "tenant_id"],
    "crm_routing_assignments_audit": ["actor_id", "id", "lead_id", "selected_agent_id", "tenant_id"],
    "crm_task_history": ["actor_id", "id", "task_id", "tenant_id"],
    "crm_tasks": ["assigned_actor_id", "created_by_id", "id", "subject_id", "subject_kind", "tenant_id"],
    "document_access_log": ["accessed_by", "document_id", "id", "tenant_id"],
    "document_extractions": ["document_id", "entity_id", "entity_type", "id", "reviewed_by", "source_run_id", "tenant_id"],
    "documents": ["deleted_by", "entity_id", "entity_type", "id", "tenant_id", "uploaded_by"],
    "domain_event_deliveries": ["event_id", "id", "tenant_id"],
    "domain_event_keys": ["id", "subject_id", "subject_type", "tenant_id"],
    "domain_events": ["actor_id", "entity_id", "entity_type", "id", "tenant_id"],
    "email_campaign_logs": ["id", "tenant_id", "user_id"],
    "engagement_email_sends": ["id", "subscription_id", "tenant_id", "user_id"],
    "event_pii_keys": ["id", "reference_id", "tenant_id"],
    "event_pii_references": ["event_id", "id", "subject_id", "subject_type", "tenant_id"],
    "free_start_drafts": ["id", "owner_user_id", "tenant_id"],
    "lead_downloads": ["downloaded_at", "email", "id", "tenant_id"],
    "lead_payment_attempts": ["id", "lead_id", "tenant_id", "verified_by"],
    "legal_acceptances": ["id", "subject_user_id", "tenant_id"],
    "member_activities": ["agent_id", "id", "member_id", "tenant_id"],
    "member_leads": ["agent_id", "consent_captured_by", "converted_user_id", "created_at", "email", "first_name", "id", "last_name", "phone", "tenant_id"],
    "member_notes": ["author_id", "id", "member_id", "tenant_id"],
    "member_referral_rewards": ["id", "referral_id", "referred_member_id", "referrer_member_id", "subscription_id", "tenant_id"],
    "membership_bank_statement_items": ["id", "recorder_id", "reverses_item_id", "tenant_id"],
    "membership_cards": ["id", "subscription_id", "tenant_id", "user_id"],
    "membership_cash_hand_ins": ["id", "payment_id", "receiver_id", "tenant_id"],
    "membership_family_members": ["created_at", "id", "name", "subscription_id", "tenant_id", "user_id"],
    "membership_import_assignments": ["capacity", "legal_entity_id", "revoked_at", "source_key", "sponsor_id", "staff_user_id", "tenant_id", "valid_from", "valid_until"],
    "membership_import_lists": ["id", "legal_entity_id", "tenant_id"],
    "membership_import_rows": ["id", "legal_entity_id", "member_user_id", "tenant_id"],
    "membership_ledger_entries": ["id", "sale_id", "tenant_id"],
    "membership_notice_obligations": ["exit_event_id", "id", "import_row_id", "seat_id", "tenant_id"],
    "membership_office_cash_close_items": ["id", "payment_id", "tenant_id"],
    "membership_office_cash_closes": ["business_date", "legal_entity_id", "office_id", "tenant_id"],
    "membership_opt_out_tokens": ["id", "issued_by", "notice_id", "seat_id", "tenant_id"],
    "membership_payment_reconciliations": ["id", "payment_id", "recorded_by", "tenant_id"],
    "membership_payment_settlements": ["id", "payment_id", "tenant_id", "verifier_id"],
    "membership_payments": ["id", "issuer_id", "legal_entity_id", "sale_id", "tenant_id"],
    "membership_periods": ["id", "member_user_id", "tenant_id"],
    "membership_renewal_notices": ["id", "member_user_id", "period_id", "subscription_id", "tenant_id"],
    "membership_sales": ["agent_id", "id", "lead_id", "member_user_id", "sold_by", "tenant_id", "voided_by"],
    "notification_deliveries": ["claim_id", "id", "recipient_user_id", "subject_message_id", "tenant_id"],
    "notification_preview_restrictions": ["notification_id", "tenant_id"],
    "notifications": ["id", "tenant_id", "user_id"],
    "nps_survey_responses": ["id", "subscription_id", "tenant_id", "token_id", "user_id"],
    "nps_survey_tokens": ["id", "subscription_id", "tenant_id", "user_id"],
    "office_agent_contact_requests": ["agent_id", "attribution_id", "id", "member_id", "requested_by_user_id", "tenant_id"],
    "office_registration_receipts": ["actor_id", "operation_key", "registration_id", "tenant_id"],
    "office_registration_scopes": ["case_verifier_id", "converter_id", "decider_id", "id", "proof_reviewer_id", "recorder_id", "tenant_id"],
    "office_registrations": ["id", "member_email", "member_name", "member_user_id", "period_id", "scope_id", "tenant_id", "updated_at"],
    "partner_discount_usage": ["id", "tenant_id", "user_id"],
    "policies": ["id", "tenant_id", "user_id"],
    "push_subscriptions": ["id", "tenant_id", "user_id"],
    "referrals": ["id", "referred_id", "referrer_id", "tenant_id"],
    "service_requests": ["handled_by_id", "id", "subscription_id", "tenant_id", "user_id"],
    "service_usage": ["id", "subscription_id", "tenant_id", "user_id"],
    "session": ["id", "userId"],
    "share_packs": ["created_by_user_id", "entity_id", "entity_type", "id", "revoked_by_user_id", "tenant_id"],
    "sponsor_contract_year_seats": ["id", "import_row_id", "tenant_id"],
    "sponsor_exit_events": ["employee_seat_id", "id", "recorded_by", "tenant_id"],
    "sponsor_handover_cancel_attempts": ["id", "intent_id", "tenant_id"],
    "sponsor_handover_charges": ["id", "intent_id", "tenant_id"],
    "sponsor_handover_intents": ["id", "subscription_id", "tenant_id"],
    "sponsor_mail_outbox": ["handover_intent_id", "id", "roster_entry_id", "tenant_id", "user_id"],
    "sponsor_roster_entries": ["added_at", "added_by", "email_normalized", "first_name", "handover_intent_id", "id", "last_name", "tenant_id", "user_id"],
    "sponsors": ["created_by", "id", "source_lead_id", "tenant_id"],
    "subscriptions": ["agent_id", "id", "referred_by_agent_id", "referred_by_member_id", "tenant_id", "user_id"],
    "support_handoff_first_responses": ["handoff_id", "tenant_id"],
    "support_handoffs": ["accepted_by_id", "claim_id", "closed_by_id", "id", "member_id", "public_response_acknowledged_by_id", "public_response_by_id", "reassigned_by_id", "staff_id", "tenant_id"],
    "user": ["branch_id", "createdAt", "email", "id", "name", "role", "tenant_id"],
    "user_locale_preferences": ["tenant_id", "user_id"],
    "user_notification_preferences": ["id", "tenant_id", "user_id"],
    "verification": ["createdAt", "id", "identifier"]
  }
  $columns$;
  lookup_columns constant jsonb := $columns$
  {
    "ai_runs": ["id", "tenant_id", "entity_id", "document_id", "entity_type", "request_json"],
    "claim_authorities": ["id", "tenant_id", "evidence_file_path"],
    "claim_correspondence_documents": ["tenant_id", "correspondence_id", "claim_document_id", "document_file_path"],
    "claim_correspondence_received_documents": ["tenant_id", "correspondence_id", "claim_document_id"],
    "claim_documents": ["id", "tenant_id", "file_path"],
    "commercial_action_idempotency": ["id", "tenant_id", "actor_user_id"],
    "documents": ["id", "tenant_id", "storage_path"],
    "policies": ["id", "tenant_id", "file_url"],
    "verification": ["id", "identifier", "value"]
  }
  $columns$;
  entry record;
  rule text;
  one_tenant constant text := 'tenant_id = (SELECT current_setting(''privacy.tenant'', true))';
BEGIN
  FOR entry IN
    SELECT key AS table_name, (SELECT string_agg(quote_ident(col), ', ' ORDER BY col COLLATE "C")
      FROM jsonb_array_elements_text(value) col) AS columns
    FROM jsonb_each(owner_columns)
  LOOP
    EXECUTE format('GRANT SELECT (%s) ON public.%I TO interdomestik_privacy_owner',
      entry.columns, entry.table_name);
    IF entry.table_name = ANY (hidden_tables) THEN CONTINUE; END IF;
    rule := CASE
      WHEN entry.table_name IN ('account', 'session') THEN '"userId" IN (SELECT id FROM public."user")'
      WHEN entry.table_name = 'verification' THEN 'true'
      ELSE one_tenant END;
    EXECUTE format('CREATE POLICY privacy_owner_read ON public.%I FOR SELECT
      TO interdomestik_privacy_owner USING (%s)', entry.table_name, rule);
    EXECUTE format('CREATE POLICY privacy_owner_only ON public.%I AS RESTRICTIVE FOR SELECT
      TO interdomestik_privacy_owner USING (%s)', entry.table_name, rule);
  END LOOP;

  -- The lookup role reads verification.value for proof checks and ai_runs.request_json
  -- for file and policy-path comparisons. Only unassigned commercial actions are visible.
  FOR entry IN
    SELECT key AS table_name, (SELECT string_agg(quote_ident(col), ', ' ORDER BY col COLLATE "C")
      FROM jsonb_array_elements_text(value) col) AS columns
    FROM jsonb_each(lookup_columns)
  LOOP
    EXECUTE format('GRANT SELECT (%s) ON public.%I TO interdomestik_privacy_lookup',
      entry.columns, entry.table_name);
    IF entry.table_name = 'commercial_action_idempotency' THEN
      CREATE POLICY privacy_lookup_unassigned ON public.commercial_action_idempotency FOR SELECT
        TO interdomestik_privacy_lookup USING (tenant_id IS NULL);
    ELSE
      EXECUTE format('CREATE POLICY privacy_lookup_read ON public.%I FOR SELECT
        TO interdomestik_privacy_lookup USING (true)', entry.table_name);
    END IF;
  END LOOP;

  -- The only allowed cluster edges are PostgreSQL's ADMIN-only grants to the role creator.
  -- Those edges confer neither INHERIT nor SET, and this migration adds no edge.
  IF EXISTS (
    SELECT FROM pg_catalog.pg_roles r WHERE r.oid = ANY (privacy_roles)
      AND (r.rolcanlogin OR r.rolinherit OR r.rolbypassrls OR r.rolsuper
        OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication
        OR pg_catalog.has_schema_privilege(r.oid, 'public', 'CREATE'))
  ) OR EXISTS (
    SELECT FROM pg_catalog.pg_auth_members m
    WHERE m.member = ANY (privacy_roles) OR (m.roleid = ANY (privacy_roles) AND NOT (
      m.member = CURRENT_USER::regrole AND m.grantor = 10::oid
      AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option))
  ) THEN
    RAISE EXCEPTION 'Privacy read role posture rejected';
  END IF;

  -- With role inheritance and product ownership excluded, direct ACLs plus PUBLIC are
  -- the complete product privileges of each privacy role. Require the exact column set.
  IF EXISTS (
    WITH product AS MATERIALIZED (
      SELECT c.* FROM pg_catalog.pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
        AND c.relname NOT IN ('privacy_requests', 'privacy_request_cases', 'privacy_scope_rows',
          'privacy_map', 'privacy_map_links')
    ), expected AS (
      SELECT r.oid, e.table_name, col AS column_name, 'SELECT'::text AS privilege, false AS grantable
      FROM (VALUES (owner_role, owner_columns), (lookup_role, lookup_columns)) r(oid, rights)
      CROSS JOIN LATERAL pg_catalog.jsonb_each(r.rights) e(table_name, columns)
      CROSS JOIN LATERAL pg_catalog.jsonb_array_elements_text(e.columns) col
    ), actual AS (
      SELECT a.grantee, c.relname::text, col.attname::text, a.privilege_type, a.is_grantable
      FROM product c JOIN pg_catalog.pg_attribute col ON col.attrelid = c.oid
      CROSS JOIN LATERAL pg_catalog.aclexplode(col.attacl) a
      WHERE (a.grantee = ANY (privacy_roles) OR a.grantee = 0) AND NOT col.attisdropped
    )
    SELECT FROM product c WHERE c.relowner = ANY (privacy_roles)
      OR EXISTS (SELECT FROM pg_catalog.aclexplode(c.relacl) a
        WHERE a.grantee = ANY (privacy_roles) OR a.grantee = 0)
    UNION ALL
    SELECT FROM (SELECT * FROM expected EXCEPT ALL SELECT * FROM actual) missing
    UNION ALL
    SELECT FROM (SELECT * FROM actual EXCEPT ALL SELECT * FROM expected) unexpected
  ) THEN
    RAISE EXCEPTION 'Privacy product column privileges rejected';
  END IF;

  IF EXISTS (
    SELECT FROM unnest(hidden_tables) AS hidden(table_name)
    WHERE NOT EXISTS (
      SELECT FROM pg_catalog.pg_class c JOIN pg_catalog.pg_policy p ON p.polrelid = c.oid
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname = hidden.table_name
        AND c.relrowsecurity AND p.polname = 'privacy_owner_hidden'
        AND NOT p.polpermissive AND p.polcmd = 'r' AND p.polroles = ARRAY[owner_role]
        AND pg_catalog.pg_get_expr(p.polqual, p.polrelid) = 'false'
    )
  ) THEN
    RAISE EXCEPTION 'Privacy policy dependency visibility rejected';
  END IF;
END;
$rights$;
