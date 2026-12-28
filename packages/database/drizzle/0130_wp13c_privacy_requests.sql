CREATE TABLE "privacy_map" (
	"table_name" text PRIMARY KEY NOT NULL,
	"holds" text NOT NULL,
	"action" text NOT NULL,
	"readable" boolean NOT NULL,
	"no_key" boolean NOT NULL,
	"step" smallint NOT NULL,
	"key_columns" text[] NOT NULL,
	"entity_names" text[] NOT NULL,
	"text_columns" text[] NOT NULL
);
--> statement-breakpoint
ALTER TABLE "privacy_map" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "privacy_map_links" (
	"table_name" text NOT NULL,
	"column_name" text NOT NULL,
	"parent_table" text NOT NULL,
	"type_column" text,
	"mode" text NOT NULL,
	CONSTRAINT "privacy_map_links_pk" PRIMARY KEY("table_name","column_name","parent_table")
);
--> statement-breakpoint
ALTER TABLE "privacy_map_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "privacy_request_cases" (
	"tenant_id" text NOT NULL,
	"request_id" text NOT NULL,
	"claim_id" text NOT NULL,
	CONSTRAINT "privacy_request_cases_pk" PRIMARY KEY("tenant_id","request_id","claim_id")
);
--> statement-breakpoint
ALTER TABLE "privacy_request_cases" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "privacy_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"proof" text NOT NULL,
	"opened_by" text NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"scope_run" integer DEFAULT 0 NOT NULL,
	"roles_checked_by" text,
	"roles_checked_at" timestamp with time zone,
	"roles_found" integer,
	"roles_checked_run" integer,
	CONSTRAINT "privacy_requests_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "privacy_requests_number_ck" CHECK (length(btrim("privacy_requests"."id")) > 0),
	CONSTRAINT "privacy_requests_roles_ck" CHECK ("privacy_requests"."roles_checked_run" is null or ("privacy_requests"."roles_found" is not distinct from 0 and "privacy_requests"."roles_checked_at" is not null and "privacy_requests"."roles_checked_by" is not null and "privacy_requests"."roles_checked_by" <> "privacy_requests"."opened_by")),
	CONSTRAINT "privacy_requests_kind_ck" CHECK ("privacy_requests"."kind" in ('export', 'erase')),
	CONSTRAINT "privacy_requests_proof_ck" CHECK ("privacy_requests"."proof" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "privacy_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "privacy_scope_rows" (
	"tenant_id" text NOT NULL,
	"request_id" text NOT NULL,
	"table_name" text NOT NULL,
	"row_key" text[] NOT NULL,
	"action" text NOT NULL,
	"own" boolean NOT NULL,
	"key_column" text NOT NULL,
	"parent_table" text NOT NULL,
	CONSTRAINT "privacy_scope_rows_pk" PRIMARY KEY("tenant_id","request_id","table_name","row_key")
);
--> statement-breakpoint
ALTER TABLE "privacy_scope_rows" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "privacy_map_links" ADD CONSTRAINT "privacy_map_links_table_name_privacy_map_table_name_fk" FOREIGN KEY ("table_name") REFERENCES "public"."privacy_map"("table_name") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_request_cases" ADD CONSTRAINT "privacy_request_cases_request_fk" FOREIGN KEY ("tenant_id","request_id") REFERENCES "public"."privacy_requests"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_scope_rows" ADD CONSTRAINT "privacy_scope_rows_request_fk" FOREIGN KEY ("tenant_id","request_id") REFERENCES "public"."privacy_requests"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- WP-13c slice 1 (custom SQL): the reading half of one command for a copy or an erasure of the data
-- of one person. It opens a request, finds the person's rows by key and lists what the DPO must
-- confirm. It writes only its own five tables. The command's roles get NO right on a product table
-- here: until those rights are approved, both entry functions end with FAILED 42501.
DO $roles$
DECLARE role_name name;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['interdomestik_privacy_owner', 'interdomestik_privacy_lookup',
    'interdomestik_privacy_operator', 'interdomestik_privacy_approver']::name[] LOOP
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOINHERIT NOBYPASSRLS', role_name);
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = role_name AND (rolcanlogin OR rolinherit
      OR rolbypassrls OR rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication))
      OR EXISTS (SELECT FROM pg_auth_members WHERE member = role_name::regrole) THEN
      RAISE EXCEPTION 'Privacy role posture rejected';
    END IF;
  END LOOP;
END;
$roles$;
--> statement-breakpoint
-- One line for each table of public. holds and action copy the register of personal data; readable
-- false: no privacy role reads the table, and the review names it as not_read.
INSERT INTO public.privacy_map (table_name, holds, action, readable, no_key, step, key_columns, entity_names, text_columns) VALUES
  ('account', 'member', 'delete', true, false, 1, '{id}', '{}', '{id,accountId,providerId,userId,accessToken,refreshToken,idToken,scope,password}'),
  ('agent_clients', 'member', 'delete', true, false, 1, '{id}', '{agent_client}', '{id,tenant_id,agent_id,member_id,status}'),
  ('agent_commissions', 'staff', 'keep', true, false, 1, '{id}', '{}', '{id,tenant_id,agent_id,member_id,subscription_id,currency,metadata}'),
  ('agent_settings', 'staff', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,agent_id,commission_rates,tier,payment_method,payment_details}'),
  ('ai_runs', 'member', 'keep', true, true, 4, '{id}', '{}', '{id,tenant_id,workflow,status,document_id,entity_type,entity_id,requested_by,model,model_snapshot,prompt_version,input_hash,request_json,response_json,output_json,review_status,reviewed_by,error_code,error_message}'),
  ('audit_log', 'member', 'keep', true, true, 4, '{id}', '{}', '{id,tenant_id,actor_id,actor_role,action,entity_type,entity_id,metadata}'),
  ('automation_logs', 'member', 'delete', true, false, 1, '{id}', '{}', '{id,tenant_id,user_id,subscription_id,type,metadata}'),
  ('billing_invoices', 'member', 'keep', true, true, 2, '{id}', '{invoice}', '{id,tenant_id,billing_entity,provider,provider_transaction_id,webhook_event_id,subscription_id,event_id,status,currency_code,metadata}'),
  ('billing_ledger_entries', 'member', 'keep', true, true, 3, '{id}', '{}', '{id,tenant_id,billing_entity,invoice_id,webhook_event_id,provider,provider_transaction_id,entry_type,currency_code,metadata}'),
  ('branches', 'none', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,name,code,slug}'),
  ('case_scoped_access_grants', 'member', 'end', true, false, 2, '{id}', '{}', '{id,tenant_id,access_tenant_id,case_id,actor_id,document_classes,created_by_id,correlation_id}'),
  ('claim', 'member', 'erase', true, false, 1, '{id}', '{claim,case}', '{id,tenant_id,access_tenant_id,claim_number,userId,agent_id,branch_id,staffId,assignedById,title,description,case_lifecycle_state,recovery_lifecycle_state,incident_country_code,incident_jurisdiction,recovery_law,recovery_legal_tenant_id,origin,origin_ref_id,category,companyName,currency}'),
  ('claim_authorities', 'member', 'keep', true, false, 2, '{id}', '{claim_authority}', '{tenant_id,claim_id,kind,scope,evidence_document_id,evidence_bucket,evidence_file_path,version,jurisdiction_country_code,jurisdiction_attested_by_user_id,purpose,revoked_by_user_id,recorded_by_staff_id}'),
  ('claim_case_fields', 'member', 'erase', true, false, 2, '{tenant_id,claim_id}', '{}', '{tenant_id,claim_id,other_vehicle_country_code,insurance_proof_reference,outside_handling_party,coverage_verification_status,updated_by_staff_id}'),
  ('claim_correspondence', 'member', 'keep', true, false, 2, '{id}', '{claim_correspondence}', '{tenant_id,claim_id,direction,party_kind,party_organisation,party_reference,party_contact_name,channel,body,sharing_attested_by_user_id,recorded_by_staff_id}'),
  ('claim_correspondence_documents', 'member', 'keep', true, false, 2, '{correspondence_id,claim_document_id}', '{}', '{tenant_id,claim_id,claim_document_id,document_bucket,document_file_path}'),
  ('claim_correspondence_received_documents', 'member', 'keep', true, false, 3, '{correspondence_id,claim_document_id}', '{}', '{tenant_id,claim_id,claim_document_id}'),
  ('claim_correspondence_received_seals', 'member', 'keep', true, false, 2, '{correspondence_id}', '{}', '{tenant_id,claim_id}'),
  ('claim_counters', 'none', 'keep', false, false, 0, '{}', '{}', '{tenant_id}'),
  ('claim_document_ai_extraction_consents', 'member', 'keep', true, false, 2, '{id}', '{}', '{id,tenant_id,subject_id,actor_id,claim_id,document_id,consent_type,processing_purpose,status,privacy_version,locale,source_surface,supersedes_consent_id}'),
  ('claim_documents', 'member', 'erase', true, false, 2, '{id}', '{claim_document}', '{id,tenant_id,access_tenant_id,claim_id,name,file_path,file_type,bucket,classification,uploaded_by}'),
  ('claim_escalation_agreements', 'member', 'erase', true, false, 2, '{id}', '{}', '{id,tenant_id,access_tenant_id,claim_id,decision_type,decline_reason_code,decision_next_status,decision_reason,signed_by_user_id,accepted_by_id,payment_authorization_state,success_fee_currency_code,success_fee_collection_method,success_fee_resolved_by_id,success_fee_subscription_id,terms_version}'),
  ('claim_inbound_object_verifications', 'member', 'keep', false, false, 0, '{}', '{}', '{}'),
  ('claim_inbound_pilot_cases', 'member', 'keep', true, false, 2, '{claim_id}', '{}', '{tenant_id,claim_id,legacy_credential_disposition}'),
  ('claim_inbound_upload_decisions', 'member', 'keep', false, false, 0, '{}', '{}', '{tenant_id,claim_id,classification,decided_by,role_basis,recipient_id,uploader_id,office_receipt_ref,document_id,bucket,file_path,file_name,mime_type,sha256}'),
  ('claim_information_request_evidence', 'member', 'keep', true, false, 3, '{request_id,document_id}', '{}', '{tenant_id,claim_id,document_id,submitted_by_member_id,acknowledged_by_staff_id}'),
  ('claim_information_requests', 'member', 'erase', true, false, 2, '{id}', '{claim_information_request}', '{tenant_id,claim_id,requested_information,explanation_for_member,responsible_staff_id,created_by_staff_id,sla_posture,status,fulfilled_by_staff_id,fulfilled_document_id}'),
  ('claim_messages', 'member', 'erase', true, false, 2, '{id}', '{}', '{id,tenant_id,claim_id,sender_id,content}'),
  ('claim_recovery_no_fee_evidence', 'member', 'erase', true, false, 2, '{id}', '{}', '{id,tenant_id,access_tenant_id,claim_id,reason_code,reason,documented_by_id}'),
  ('claim_response_requests', 'member', 'keep', true, false, 2, '{id}', '{}', '{id,tenant_id,claim_id,kind,source_message_id,answered_by,answer_kind,answer_message_id}'),
  ('claim_stage_history', 'member', 'erase', true, false, 2, '{id}', '{}', '{id,tenant_id,claim_id,changed_by_id,changed_by_role,note}'),
  ('claim_threads', 'member', 'erase', true, false, 2, '{id}', '{thread}', '{id,tenant_id,claim_id,subject,external_reference,insurer_claim_no,policy_no,created_by}'),
  ('claim_tracking_tokens', 'member', 'delete', true, false, 2, '{id}', '{}', '{tenant_id,claim_id,token_hash}'),
  ('claim_transition_evidence', 'member', 'by_trigger', true, false, 2, '{id}', '{}', '{id,tenant_id,access_tenant_id,claim_id,evidence_type,evidence_status,recorded_by_id,source_document_id,reference_id}'),
  ('commercial_action_idempotency', 'member', 'keep', true, true, 1, '{id}', '{}', '{id,tenant_id,actor_user_id,action,idempotency_key,request_fingerprint_hash,response_payload,status}'),
  ('crm_activities', 'member', 'erase', true, true, 2, '{id}', '{}', '{id,tenant_id,lead_id,agent_id,branch_id,type,summary,description}'),
  ('crm_deal_backfill_quarantine', 'none', 'keep', true, false, 1, '{id}', '{}', '{id,tenant_id,deal_id,reason_code}'),
  ('crm_deal_stage_history', 'member', 'erase', true, true, 3, '{id}', '{}', '{id,tenant_id,deal_id,pipeline_id,from_stage_id,to_stage_id,kind,actor_id,loss_reason_id,reason,idempotency_key,metadata}'),
  ('crm_deals', 'member', 'keep', true, true, 2, '{id}', '{deal}', '{id,tenant_id,lead_id,agent_id,branch_id,account_id,contact_id,pipeline_id,current_stage_id,forecast_category,currency_code,loss_reason_id,archived_by_id,membership_plan_id,stage,status}'),
  ('crm_lead_ownership_history', 'member', 'erase', true, true, 2, '{id}', '{}', '{id,tenant_id,lead_id,agent_id,branch_id,reason,changed_by_id}'),
  ('crm_lead_stage_history', 'member', 'keep', true, true, 2, '{id}', '{}', '{id,tenant_id,lead_id,from_stage,to_stage,changed_by_id}'),
  ('crm_leads', 'member', 'erase', true, true, 1, '{id}', '{lead}', '{id,tenant_id,agent_id,branch_id,type,full_name,company_name,phone,email,source,stage,notes,utm_source,utm_medium,utm_campaign,utm_content}'),
  ('crm_loss_reasons', 'staff', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,branch_id,code,label,archived_by_id}'),
  ('crm_pipeline_snapshots', 'staff', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,branch_id,pipeline_id,currency_code,source_run_id,idempotency_key,metadata,created_by_id}'),
  ('crm_pipeline_stages', 'staff', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,pipeline_id,name,archived_by_id}'),
  ('crm_pipelines', 'staff', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,branch_id,name,archived_by_id}'),
  ('crm_routing_assignments_audit', 'member', 'keep', true, true, 2, '{id}', '{}', '{id,tenant_id,lead_id,rule_id,actor_id,selected_agent_id,branch_id,strategy,reason_code,idempotency_key,metadata}'),
  ('crm_routing_cursors', 'none', 'keep', false, false, 0, '{}', '{}', '{tenant_id,rule_id,cursor_value,last_idempotency_key}'),
  ('crm_routing_rules', 'staff', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,branch_id,source,lead_type,utm_source,utm_medium,utm_campaign,strategy,agent_pool,fallback_agent_id,fallback_rule_id}'),
  ('crm_task_history', 'member', 'keep', true, true, 4, '{id}', '{}', '{id,tenant_id,task_id,event,from_status,to_status,reason_code,actor_id,actor_role,actor_branch_id}'),
  ('crm_tasks', 'member', 'keep', true, true, 3, '{id}', '{crm_task}', '{id,tenant_id,branch_id,subject_kind,subject_id,assigned_kind,assigned_actor_id,assigned_role,assigned_team_id,assigned_branch_id,assigned_tenant_id,status,priority,idempotency_key,created_by_id,created_by_role,created_by_branch_id,create_reason_code,completion_reason_code,cancellation_reason_code,reopen_reason_code}'),
  ('default_booking_links', 'none', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,marketing_host_id,default_booking_tenant_id,legal_entity_id}'),
  ('document_access_log', 'member', 'erase', true, true, 1, '{id}', '{}', '{id,tenant_id,document_id,access_type,accessed_by,ip_address,user_agent,share_token}'),
  ('document_extractions', 'member', 'keep', true, true, 5, '{id}', '{}', '{id,tenant_id,document_id,entity_type,entity_id,workflow,schema_version,extracted_json,warnings,source_run_id,review_status,reviewed_by}'),
  ('documents', 'member', 'erase', true, true, 3, '{id}', '{document}', '{id,tenant_id,entity_id,file_name,mime_type,storage_path,description,uploaded_by,deleted_by}'),
  ('domain_event_deliveries', 'member', 'keep', true, true, 5, '{id}', '{}', '{id,tenant_id,event_id,consumer_name,idempotency_key}'),
  ('domain_event_keys', 'member', 'record', true, true, 4, '{id}', '{}', '{id,tenant_id,subject_type,subject_id}'),
  ('domain_events', 'member', 'keep', true, true, 4, '{id}', '{}', '{id,tenant_id,access_tenant_id,host_id,actor_id,actor_role,entity_type,entity_id,event_name,correlation_id,payload}'),
  ('email_campaign_logs', 'member', 'delete', true, false, 1, '{id}', '{}', '{id,tenant_id,user_id,campaign_id}'),
  ('engagement_email_sends', 'member', 'delete', true, false, 1, '{id}', '{}', '{id,tenant_id,user_id,subscription_id,template_key,dedupe_key,status,provider_message_id,error,metadata}'),
  ('event_pii_keys', 'member', 'destroy', true, true, 5, '{id}', '{}', '{id,tenant_id,reference_id,key_ciphertext}'),
  ('event_pii_references', 'member', 'keep', true, true, 4, '{id}', '{}', '{id,tenant_id,event_id,subject_type,subject_id,reference_kind,encrypted_payload}'),
  ('exchange_rate_books', 'none', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,base,quote}'),
  ('exchange_rate_check_events', 'staff', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,book_id,window_id,legal_entity_id,actor_id,rate_id,kind,check_id,source_ref,reason}'),
  ('exchange_rate_check_windows', 'none', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,book_id,base,quote,approval_ref}'),
  ('exchange_rate_verification_limits', 'none', 'keep', false, false, 0, '{}', '{}', '{tenant_id}'),
  ('exchange_rate_verifications', 'staff', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,legal_entity_id,book_id,rate_id,check_id,base,quote,source_ref,verified_by}'),
  ('exchange_rates', 'staff', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,book_id,base,quote,corrects_rate_id,correction_reason,source,caller_kind,stored_by}'),
  ('free_start_drafts', 'member', 'delete', true, false, 1, '{id}', '{free_start_draft}', '{id,tenant_id,access_tenant_id,owner_user_id,category,issue_type,counterparty,desired_outcome,summary,resume_step}'),
  ('lead_downloads', 'member', 'delete', true, true, 1, '{id}', '{}', '{id,tenant_id,email,resource_code,utm_source,utm_medium,utm_campaign}'),
  ('lead_payment_attempts', 'member', 'erase', true, true, 2, '{id}', '{payment_attempt}', '{id,tenant_id,lead_id,method,status,currency,paddle_checkout_id,paddle_transaction_id,verified_by,verification_note}'),
  ('leads', 'member', 'keep', true, true, 1, '{id}', '{}', '{id,tenant_id,name,phone,category,status}'),
  ('legal_acceptances', 'member', 'keep', true, false, 1, '{id}', '{}', '{id,tenant_id,subject_user_id,document_kind,document_version,locale,text_sha256,source_surface}'),
  ('legal_document_versions', 'none', 'keep', false, false, 0, '{}', '{}', '{kind,version,locale,text_sha256,review_status}'),
  ('legal_entities', 'none', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,legal_name,country_code,governing_law,terms_version,currency,tax_id,address,contact}'),
  ('marketing_hosts', 'none', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,label,host}'),
  ('member_activities', 'member', 'delete', true, false, 1, '{id}', '{}', '{id,tenant_id,agent_id,member_id,type,subject,description}'),
  ('member_counters', 'none', 'keep', false, false, 0, '{}', '{}', '{}'),
  ('member_leads', 'member', 'erase', true, true, 1, '{id}', '{member_lead}', '{id,tenant_id,branch_id,agent_id,first_name,last_name,email,phone,status,lead_kind,company_name,team_size,consent_notice_version,consent_captured_by,capture_channel,source,notes,converted_user_id}'),
  ('member_notes', 'member', 'delete', true, false, 1, '{id}', '{member_note}', '{id,tenant_id,member_id,author_id,content}'),
  ('member_referral_rewards', 'member', 'keep', true, false, 1, '{id}', '{referral_reward}', '{id,tenant_id,referral_id,subscription_id,referrer_member_id,referred_member_id,qualifying_event_id,qualifying_event_type,currency_code,metadata}'),
  ('member_referral_settings', 'none', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,currency_code,qualifying_event_type}'),
  ('member_sign_in_fences', 'member', 'keep', false, false, 0, '{}', '{}', '{user_id}'),
  ('membership_bank_accounts', 'none', 'keep', false, false, 0, '{}', '{}', '{tenant_id,legal_entity_id,account_ref}'),
  ('membership_bank_statement_items', 'member', 'keep', true, true, 1, '{id}', '{}', '{tenant_id,legal_entity_id,account_ref,bank_transaction_id,payer_name,transfer_reference,recorder_id}'),
  ('membership_cards', 'member', 'delete', true, false, 1, '{id}', '{}', '{id,tenant_id,user_id,subscription_id,status,card_number,qr_code_token}'),
  ('membership_cash_close_variances', 'staff', 'keep', false, false, 0, '{}', '{}', '{tenant_id,legal_entity_id,office_id,recorded_by,operation_key}'),
  ('membership_cash_deposit_verifications', 'staff', 'keep', false, false, 0, '{}', '{}', '{tenant_id,recorder_id,verifier_id}'),
  ('membership_cash_deposits', 'staff', 'keep', false, false, 0, '{}', '{}', '{tenant_id,legal_entity_id,office_id,bank,slip_number,recorder_id}'),
  ('membership_cash_hand_ins', 'member', 'keep', true, true, 4, '{id}', '{}', '{tenant_id,legal_entity_id,office_id,collector_id,receiver_id}'),
  ('membership_cash_office_requests', 'staff', 'keep', false, false, 0, '{}', '{}', '{tenant_id,actor_id,operation,input,result}'),
  ('membership_family_members', 'member', 'delete', true, true, 1, '{id}', '{}', '{id,tenant_id,subscription_id,user_id,name,relationship}'),
  ('membership_import_assignments', 'staff', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,legal_entity_id,staff_user_id,capacity,source_key,sponsor_id,approved_by,evidence_ref,revoked_by}'),
  ('membership_import_lists', 'staff', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,legal_entity_id,origin,source_key,sponsor_id,term_id,contract_year_id,upload_key,upload_fingerprint,template_version,canonicalization_version,digest,submitted_by,verified_by,employer_approver_ref,employer_approval_ref,employer_approved_digest,decision,decided_by,decided_digest}'),
  ('membership_import_receipts', 'staff', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,legal_entity_id,operation,operation_key,actor_id,assignment_id,list_id,origin,digest,request_mac,outcome,reason_code,previous_list_id}'),
  ('membership_import_rows', 'member', 'keep', true, true, 1, '{id}', '{}', '{id,tenant_id,legal_entity_id,list_id,contract_year_id,origin,review_facts,stable_identity_namespace,stable_identity_key,email_alias_key,member_user_id,evidence_class,evidence_ref,fulfillment_state,period_origin_ref}'),
  ('membership_ledger_entries', 'member', 'keep', true, true, 3, '{id}', '{}', '{id,tenant_id,sale_id,kind}'),
  ('membership_notice_obligations', 'member', 'keep', true, true, 2, '{id}', '{}', '{id,tenant_id,legal_entity_id,import_row_id,purpose,obligation_key,recipient_ref,contract_year_id,seat_id,exit_event_id,exit_kind,employee_exit_seat_id}'),
  ('membership_office_cash_close_items', 'member', 'keep', true, true, 4, '{id}', '{}', '{tenant_id,legal_entity_id,office_id,collector_id,state}'),
  ('membership_office_cash_closes', 'staff', 'keep', false, false, 0, '{}', '{}', '{tenant_id,legal_entity_id,office_id,closed_by}'),
  ('membership_opt_out_tokens', 'member', 'keep', true, true, 3, '{id}', '{}', '{id,tenant_id,legal_entity_id,contract_year_id,seat_id,notice_id,notice_purpose,token_hash,issued_by}'),
  ('membership_payment_reconciliations', 'member', 'keep', true, true, 4, '{id}', '{}', '{tenant_id,legal_entity_id,recorded_by,evidence_ref}'),
  ('membership_payment_settlements', 'member', 'keep', true, true, 4, '{id}', '{}', '{tenant_id,legal_entity_id,channel,issuer_id,verifier_id,statement_account_ref,statement_item_ref,transfer_reference}'),
  ('membership_payments', 'member', 'keep', true, true, 3, '{id}', '{membership_payment}', '{tenant_id,legal_entity_id,sale_id,channel,issuer_id,document_type,document_series,document_number,office_id,fiscal_series,fiscal_number,transfer_reference,receiving_account_ref}'),
  ('membership_periods', 'member', 'keep', true, false, 1, '{id}', '{}', '{tenant_id,member_user_id}'),
  ('membership_plan_versions', 'staff', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,plan_id,legal_entity_id,tier,interval,price_currency,published_by,withdrawn_by}'),
  ('membership_plans', 'none', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,name,description,interval,currency,paddle_price_id,paddle_product_id,features}'),
  ('membership_prior_paid_list_revisions', 'staff', 'keep', false, false, 0, '{}', '{}', '{tenant_id,legal_entity_id,list_id,origin,digest,event_kind,actor_user_id,reason_code}'),
  ('membership_renewal_notices', 'member', 'keep', true, false, 1, '{id}', '{}', '{id,tenant_id,member_user_id,subscription_id,state,last_error_code}'),
  ('membership_sale_channels', 'none', 'keep', false, false, 0, '{}', '{}', '{kind,channel}'),
  ('membership_sale_claims', 'none', 'keep', false, false, 0, '{}', '{}', '{tenant_id,operation_key,request_hash}'),
  ('membership_sale_kinds', 'none', 'keep', false, false, 0, '{}', '{}', '{kind}'),
  ('membership_sales', 'member', 'keep', true, true, 2, '{id}', '{}', '{id,tenant_id,kind,plan_version_id,plan_id,legal_entity_id,price_currency,governing_law,terms_version,rate_id,rate_book_id,rate_base,rate_quote,channel,sold_by,operation_key,request_hash,voided_by,void_reason,buyer_kind,lead_id,member_user_id,plan_tier,agent_id,branch_id}'),
  ('notification_deliveries', 'member', 'erase', true, false, 1, '{id}', '{notification_delivery}', '{id,tenant_id,idempotency_key,kind,channel,recipient_user_id,claim_id,subject_message_id,push_subscription_id,facts,state,last_error_code,last_error_detail,skip_reason,locale,avoid_transport,transport}'),
  ('notification_preview_restrictions', 'member', 'delete', true, false, 2, '{notification_id}', '{}', '{notification_id,tenant_id}'),
  ('notifications', 'member', 'delete', true, false, 1, '{id}', '{}', '{id,tenant_id,user_id,type,title,content,action_url}'),
  ('nps_survey_responses', 'member', 'delete', true, false, 1, '{id}', '{}', '{id,tenant_id,token_id,user_id,subscription_id,comment,metadata}'),
  ('nps_survey_tokens', 'member', 'delete', true, false, 1, '{id}', '{}', '{id,tenant_id,user_id,subscription_id,dedupe_key,token,metadata}'),
  ('office_agent_contact_requests', 'member', 'keep', true, false, 1, '{id}', '{office_agent_contact_request}', '{id,tenant_id,member_id,agent_id,attribution_id,office_branch_id,requested_by_user_id,create_key,agent_notice_id,office_notice_id,outcome,outcome_note}'),
  ('office_identity_approvals', 'none', 'keep', false, false, 0, '{}', '{}', '{tenant_id,approval_ref,normalization_version}'),
  ('office_operator_role_versions', 'staff', 'keep', false, false, 0, '{}', '{}', '{tenant_id,user_id,grantor_id,staff_provenance,staff_grantor_id}'),
  ('office_registration_receipts', 'member', 'keep', true, true, 2, '{tenant_id,actor_id,operation_key}', '{}', '{tenant_id,actor_id,operation,request_digest}'),
  ('office_registration_scopes', 'member', 'keep', true, true, 1, '{id}', '{}', '{tenant_id,branch_id,legal_entity_id,source_key,mailbox_commitment,release_ref,owner_ref,recorder_id,proof_reviewer_id,decider_id,case_verifier_id,converter_id}'),
  ('office_registrations', 'member', 'erase', true, true, 1, '{id}', '{office_registration}', '{tenant_id,state,list_id,row_id,member_name,member_email,proof_reviewed_by,proof_evidence_ref,member_user_id,suspension_reason}'),
  ('partner_discount_usage', 'member', 'delete', true, false, 1, '{id}', '{}', '{id,tenant_id,user_id,partner_name}'),
  ('pilot_role_binding', 'none', 'keep', false, false, 0, '{}', '{}', '{tenant_id,branch_id}'),
  ('pilot_role_delegations', 'staff', 'keep', false, false, 0, '{}', '{}', '{tenant_id,actor_id,session_id,purpose,approval_ref}'),
  ('pilot_role_receipts', 'staff', 'keep', false, false, 0, '{}', '{}', '{tenant_id,actor_id,request_digest}'),
  ('pilot_role_roster_approvals', 'member', 'keep', false, true, 0, '{}', '{}', '{roster_id,approval_ref,tenant_id,branch_id,user_id,decision_digest}'),
  ('policies', 'member', 'delete_confirmed', true, false, 1, '{id}', '{policy}', '{id,tenant_id,user_id,provider,policy_number,analysis_json,file_url}'),
  ('privacy_map', 'command', 'keep', false, false, 0, '{}', '{}', '{table_name,holds,action,key_columns,entity_names,text_columns}'),
  ('privacy_map_links', 'command', 'keep', false, false, 0, '{}', '{}', '{table_name,column_name,parent_table,type_column,mode}'),
  ('privacy_request_cases', 'command', 'keep', false, false, 0, '{}', '{}', '{tenant_id,request_id,claim_id}'),
  ('privacy_requests', 'command', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,user_id,kind,proof,opened_by,roles_checked_by}'),
  ('privacy_scope_rows', 'command', 'keep', false, false, 0, '{}', '{}', '{tenant_id,request_id,table_name,row_key,action,key_column,parent_table}'),
  ('push_subscriptions', 'member', 'delete', true, false, 1, '{id}', '{push_subscription}', '{id,tenant_id,user_id,endpoint,p256dh,auth,user_agent}'),
  ('referrals', 'member', 'keep', true, false, 1, '{id}', '{}', '{id,tenant_id,referrer_id,referred_id,referral_code,status}'),
  ('seed_meta', 'none', 'keep', false, false, 0, '{}', '{}', '{version,mode,git_sha,run_by}'),
  ('service_requests', 'member', 'erase', true, false, 1, '{id}', '{}', '{id,tenant_id,user_id,subscription_id,service_code,status,handled_by_id,notes}'),
  ('service_usage', 'member', 'keep', true, false, 1, '{id}', '{}', '{id,tenant_id,user_id,subscription_id,service_code}'),
  ('session', 'member', 'delete', true, false, 1, '{id}', '{}', '{id,token,ipAddress,userAgent,userId}'),
  ('share_packs', 'member', 'end', true, true, 2, '{id}', '{share_pack}', '{id,tenant_id,created_by_user_id,entity_type,entity_id,document_ids,revoked_by_user_id}'),
  ('sponsor_contract_year_seats', 'member', 'keep', true, true, 2, '{id}', '{}', '{id,tenant_id,legal_entity_id,contract_year_id,import_row_id}'),
  ('sponsor_contract_years', 'staff', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,legal_entity_id,sponsor_id,term_id,agreement_key,fee_model,currency,benefits,signed_evidence_ref,verified_by}'),
  ('sponsor_exit_events', 'member', 'keep', true, true, 3, '{id}', '{}', '{id,tenant_id,legal_entity_id,contract_year_id,agreement_key,operation_id,kind,employee_seat_id,recorded_by,evidence_ref}'),
  ('sponsor_handover_cancel_attempts', 'member', 'keep', true, false, 3, '{id}', '{}', '{id,tenant_id,intent_id,authorizing_entry_id,authorizing_term_id,outcome,evidence_ref}'),
  ('sponsor_handover_charges', 'member', 'keep', true, false, 3, '{id}', '{}', '{id,tenant_id,intent_id,provider_transaction_id,staff_task_id}'),
  ('sponsor_handover_intents', 'member', 'keep', true, false, 2, '{id}', '{sponsor_handover_intent}', '{id,tenant_id,user_id,subscription_id,provider_subscription_id,state,staff_disposition,staff_evidence_id,paid_until_evidence}'),
  ('sponsor_mail_outbox', 'member', 'keep', true, true, 3, '{id}', '{}', '{id,tenant_id,roster_entry_id,handover_intent_id,user_id,kind,idempotency_key,state,last_error_code}'),
  ('sponsor_revision_decisions', 'staff', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,revision_id,decision,decided_by,invoice_reference}'),
  ('sponsor_roster_entries', 'member', 'erase', true, true, 1, '{id}', '{sponsor_roster_entry}', '{id,tenant_id,term_id,first_name,last_name,email_normalized,email_hmac,user_id,conflict_decision,added_by,handover_intent_id,revoked_reason,outcome,review_reason,optout_token_hash}'),
  ('sponsor_term_revisions', 'staff', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,term_id,currency,contract_reference,terms_version,created_by}'),
  ('sponsor_terms', 'staff', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,sponsor_id,legal_entity_id,plan_key,plan_id,terminated_by,created_by}'),
  ('sponsors', 'company', 'keep', true, false, 1, '{id}', '{}', '{id,tenant_id,branch_id,source_lead_id,legal_name,registration_number,tax_number,billing_contact_name,billing_contact_email,created_by}'),
  ('subscriptions', 'member', 'erase', true, false, 1, '{id}', '{subscription}', '{id,tenant_id,user_id,plan_id,plan_key,provider,provider_subscription_id,provider_customer_id,referred_by_agent_id,referred_by_member_id,referral_code,acquisition_source,utm_source,utm_medium,utm_campaign,utm_content,branch_id,agent_id,legal_tenant_id,billing_entity,governing_law_snapshot,terms_version_accepted,legal_entity_id,provider_event_id}'),
  ('support_handoff_first_responses', 'member', 'keep', true, false, 2, '{handoff_id}', '{}', '{handoff_id,tenant_id}'),
  ('support_handoffs', 'member', 'erase', true, false, 1, '{id}', '{support_handoff}', '{id,tenant_id,member_id,branch_id,claim_id,source,subject,message,contact_preference,status,urgency,trust_risk,staff_id,accepted_by_id,reassigned_by_id,reassign_reason,closed_by_id,close_reason,public_response,public_response_by_id,public_response_acknowledged_by_id,member_reply}'),
  ('tenant_settings', 'none', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,category,key,value}'),
  ('tenants', 'none', 'keep', false, false, 0, '{}', '{}', '{id,name,legal_name,code,country_code,governing_law,terms_version,currency,tax_id,address,contact,branding}'),
  ('user', 'member', 'erase', true, false, 0, '{id}', '{user,member,user_settings}', '{id,tenant_id,residence_country,name,email,image,role,referral_code,member_number,agentId,branch_id,created_by,assisted_by_agent_id}'),
  ('user_locale_preferences', 'member', 'delete', true, false, 1, '{tenant_id,user_id}', '{}', '{user_id,tenant_id,locale}'),
  ('user_notification_preferences', 'member', 'delete', true, false, 1, '{id}', '{}', '{id,tenant_id,user_id}'),
  ('user_roles', 'staff', 'keep', false, false, 0, '{}', '{}', '{id,tenant_id,user_id,role,branch_id}'),
  ('verification', 'member', 'delete', true, true, 1, '{id}', '{}', '{id,identifier,value}'),
  ('webhook_events', 'member', 'keep', true, true, 1, '{id}', '{}', '{id,tenant_id,provider,processing_scope_key,dedupe_key,event_type,event_id,provider_transaction_id,payload_hash,payload,processing_result,error}');
--> statement-breakpoint
INSERT INTO public.privacy_map_links (table_name, column_name, parent_table, type_column, mode) VALUES
  ('account', 'userId', 'user', NULL, 'row'),
  ('agent_clients', 'member_id', 'user', NULL, 'row'),
  ('ai_runs', 'document_id', 'documents', NULL, 'row'),
  ('ai_runs', 'entity_id', '*', 'entity_type', 'row'),
  ('ai_runs', 'requested_by', 'user', NULL, 'row'),
  ('audit_log', 'actor_id', 'user', NULL, 'row'),
  ('audit_log', 'entity_id', '*', 'entity_type', 'row'),
  ('automation_logs', 'user_id', 'user', NULL, 'row'),
  ('billing_invoices', 'subscription_id', 'subscriptions', NULL, 'row'),
  ('billing_ledger_entries', 'invoice_id', 'billing_invoices', NULL, 'row'),
  ('case_scoped_access_grants', 'case_id', 'claim', NULL, 'inherit'),
  ('claim', 'userId', 'user', NULL, 'approved'),
  ('claim_authorities', 'claim_id', 'claim', NULL, 'inherit'),
  ('claim_case_fields', 'claim_id', 'claim', NULL, 'inherit'),
  ('claim_correspondence', 'claim_id', 'claim', NULL, 'inherit'),
  ('claim_correspondence_documents', 'claim_id', 'claim', NULL, 'inherit'),
  ('claim_correspondence_received_documents', 'correspondence_id', 'claim_correspondence', NULL, 'inherit'),
  ('claim_correspondence_received_seals', 'claim_id', 'claim', NULL, 'inherit'),
  ('claim_document_ai_extraction_consents', 'claim_id', 'claim', NULL, 'inherit'),
  ('claim_document_ai_extraction_consents', 'subject_id', 'user', NULL, 'row'),
  ('claim_documents', 'claim_id', 'claim', NULL, 'inherit'),
  ('claim_escalation_agreements', 'claim_id', 'claim', NULL, 'inherit'),
  ('claim_inbound_pilot_cases', 'claim_id', 'claim', NULL, 'inherit'),
  ('claim_information_request_evidence', 'document_id', 'claim_documents', NULL, 'inherit'),
  ('claim_information_requests', 'claim_id', 'claim', NULL, 'inherit'),
  ('claim_messages', 'claim_id', 'claim', NULL, 'inherit'),
  ('claim_recovery_no_fee_evidence', 'claim_id', 'claim', NULL, 'inherit'),
  ('claim_response_requests', 'claim_id', 'claim', NULL, 'inherit'),
  ('claim_stage_history', 'claim_id', 'claim', NULL, 'inherit'),
  ('claim_threads', 'claim_id', 'claim', NULL, 'inherit'),
  ('claim_tracking_tokens', 'claim_id', 'claim', NULL, 'inherit'),
  ('claim_transition_evidence', 'claim_id', 'claim', NULL, 'inherit'),
  ('crm_activities', 'lead_id', 'crm_leads', NULL, 'row'),
  ('crm_deal_stage_history', 'deal_id', 'crm_deals', NULL, 'row'),
  ('crm_deals', 'lead_id', 'crm_leads', NULL, 'row'),
  ('crm_lead_ownership_history', 'lead_id', 'crm_leads', NULL, 'row'),
  ('crm_lead_stage_history', 'lead_id', 'crm_leads', NULL, 'row'),
  ('crm_routing_assignments_audit', 'lead_id', 'crm_leads', NULL, 'row'),
  ('crm_task_history', 'task_id', 'crm_tasks', NULL, 'row'),
  ('crm_tasks', 'subject_id', '*', 'subject_kind', 'row'),
  ('document_access_log', 'accessed_by', 'user', NULL, 'row'),
  ('document_extractions', 'document_id', 'documents', NULL, 'row'),
  ('document_extractions', 'entity_id', '*', 'entity_type', 'row'),
  ('documents', 'entity_id', '*', 'entity_type', 'inherit'),
  ('domain_event_deliveries', 'event_id', 'domain_events', NULL, 'row'),
  ('domain_event_keys', 'subject_id', '*', 'subject_type', 'person'),
  ('domain_events', 'actor_id', 'user', NULL, 'row'),
  ('domain_events', 'entity_id', '*', 'entity_type', 'row'),
  ('email_campaign_logs', 'user_id', 'user', NULL, 'row'),
  ('engagement_email_sends', 'user_id', 'user', NULL, 'row'),
  ('event_pii_keys', 'reference_id', 'event_pii_references', NULL, 'person'),
  ('event_pii_references', 'subject_id', '*', 'subject_type', 'row'),
  ('free_start_drafts', 'owner_user_id', 'user', NULL, 'row'),
  ('lead_payment_attempts', 'lead_id', 'member_leads', NULL, 'row'),
  ('legal_acceptances', 'subject_user_id', 'user', NULL, 'row'),
  ('member_activities', 'member_id', 'user', NULL, 'row'),
  ('member_leads', 'converted_user_id', 'user', NULL, 'row'),
  ('member_notes', 'member_id', 'user', NULL, 'row'),
  ('member_referral_rewards', 'referred_member_id', 'user', NULL, 'row'),
  ('member_referral_rewards', 'referrer_member_id', 'user', NULL, 'row'),
  ('membership_cards', 'user_id', 'user', NULL, 'row'),
  ('membership_cash_hand_ins', 'payment_id', 'membership_payments', NULL, 'row'),
  ('membership_family_members', 'user_id', 'user', NULL, 'row'),
  ('membership_import_rows', 'member_user_id', 'user', NULL, 'row'),
  ('membership_ledger_entries', 'sale_id', 'membership_sales', NULL, 'row'),
  ('membership_notice_obligations', 'import_row_id', 'membership_import_rows', NULL, 'row'),
  ('membership_office_cash_close_items', 'payment_id', 'membership_payments', NULL, 'row'),
  ('membership_opt_out_tokens', 'notice_id', 'membership_notice_obligations', NULL, 'row'),
  ('membership_payment_reconciliations', 'payment_id', 'membership_payments', NULL, 'row'),
  ('membership_payment_settlements', 'payment_id', 'membership_payments', NULL, 'row'),
  ('membership_payments', 'sale_id', 'membership_sales', NULL, 'row'),
  ('membership_periods', 'member_user_id', 'user', NULL, 'row'),
  ('membership_renewal_notices', 'member_user_id', 'user', NULL, 'row'),
  ('membership_sales', 'lead_id', 'member_leads', NULL, 'row'),
  ('membership_sales', 'member_user_id', 'user', NULL, 'row'),
  ('notification_deliveries', 'recipient_user_id', 'user', NULL, 'row'),
  ('notification_preview_restrictions', 'notification_id', 'notifications', NULL, 'row'),
  ('notifications', 'user_id', 'user', NULL, 'row'),
  ('nps_survey_responses', 'user_id', 'user', NULL, 'row'),
  ('nps_survey_tokens', 'user_id', 'user', NULL, 'row'),
  ('office_agent_contact_requests', 'member_id', 'user', NULL, 'row'),
  ('office_registration_receipts', 'registration_id', 'office_registrations', NULL, 'row'),
  ('office_registrations', 'member_user_id', 'user', NULL, 'row'),
  ('partner_discount_usage', 'user_id', 'user', NULL, 'row'),
  ('policies', 'user_id', 'user', NULL, 'row'),
  ('push_subscriptions', 'user_id', 'user', NULL, 'row'),
  ('referrals', 'referred_id', 'user', NULL, 'row'),
  ('referrals', 'referrer_id', 'user', NULL, 'row'),
  ('service_requests', 'user_id', 'user', NULL, 'row'),
  ('service_usage', 'user_id', 'user', NULL, 'row'),
  ('session', 'userId', 'user', NULL, 'row'),
  ('share_packs', 'created_by_user_id', 'user', NULL, 'keep'),
  ('share_packs', 'entity_id', '*', 'entity_type', 'case'),
  ('sponsor_contract_year_seats', 'import_row_id', 'membership_import_rows', NULL, 'row'),
  ('sponsor_exit_events', 'employee_seat_id', 'sponsor_contract_year_seats', NULL, 'row'),
  ('sponsor_handover_cancel_attempts', 'intent_id', 'sponsor_handover_intents', NULL, 'row'),
  ('sponsor_handover_charges', 'intent_id', 'sponsor_handover_intents', NULL, 'row'),
  ('sponsor_handover_intents', 'subscription_id', 'subscriptions', NULL, 'row'),
  ('sponsor_mail_outbox', 'handover_intent_id', 'sponsor_handover_intents', NULL, 'row'),
  ('sponsor_mail_outbox', 'roster_entry_id', 'sponsor_roster_entries', NULL, 'row'),
  ('sponsor_mail_outbox', 'user_id', 'user', NULL, 'row'),
  ('sponsor_roster_entries', 'user_id', 'user', NULL, 'row'),
  ('subscriptions', 'user_id', 'user', NULL, 'row'),
  ('support_handoff_first_responses', 'handoff_id', 'support_handoffs', NULL, 'row'),
  ('support_handoffs', 'member_id', 'user', NULL, 'row'),
  ('user_locale_preferences', 'user_id', 'user', NULL, 'row'),
  ('user_notification_preferences', 'user_id', 'user', NULL, 'row');
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO interdomestik_privacy_owner, interdomestik_privacy_lookup,
  interdomestik_privacy_operator, interdomestik_privacy_approver;
GRANT CREATE ON SCHEMA public TO interdomestik_privacy_owner, interdomestik_privacy_lookup;
GRANT SELECT, INSERT ON public.privacy_requests, public.privacy_request_cases
  TO interdomestik_privacy_owner;
GRANT UPDATE (scope_run, roles_checked_by, roles_checked_at, roles_found, roles_checked_run) ON public.privacy_requests TO interdomestik_privacy_owner;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.privacy_scope_rows TO interdomestik_privacy_owner;
GRANT SELECT ON public.privacy_map, public.privacy_map_links TO interdomestik_privacy_owner;
GRANT SELECT ON public.privacy_requests, public.privacy_scope_rows TO interdomestik_privacy_lookup;
--> statement-breakpoint
-- The functions set both values from the request row. A caller has no grant, so his own value of
-- these settings opens nothing.
CREATE POLICY privacy_request_only ON public.privacy_requests
  TO interdomestik_privacy_owner, interdomestik_privacy_lookup
  USING (id = current_setting('privacy.request', true))
  WITH CHECK (id = current_setting('privacy.request', true)
    AND tenant_id = current_setting('privacy.tenant', true));
CREATE POLICY privacy_case_tenant ON public.privacy_request_cases TO interdomestik_privacy_owner
  USING (tenant_id = current_setting('privacy.tenant', true))
  WITH CHECK (tenant_id = current_setting('privacy.tenant', true));
CREATE POLICY privacy_scope_tenant ON public.privacy_scope_rows
  TO interdomestik_privacy_owner, interdomestik_privacy_lookup
  USING (tenant_id = current_setting('privacy.tenant', true))
  WITH CHECK (tenant_id = current_setting('privacy.tenant', true));
CREATE POLICY privacy_map_read ON public.privacy_map FOR SELECT
  TO interdomestik_privacy_owner USING (true);
CREATE POLICY privacy_map_links_read ON public.privacy_map_links FOR SELECT
  TO interdomestik_privacy_owner USING (true);
ALTER TABLE public.privacy_requests ADD CONSTRAINT privacy_requests_account_fk
  FOREIGN KEY (tenant_id, user_id) REFERENCES public."user"(tenant_id, id);
ALTER TABLE public.privacy_request_cases ADD CONSTRAINT privacy_request_cases_claim_fk
  FOREIGN KEY (tenant_id, claim_id) REFERENCES public.claim(tenant_id, id);
ALTER TABLE public.privacy_requests FORCE ROW LEVEL SECURITY;
ALTER TABLE public.privacy_request_cases FORCE ROW LEVEL SECURITY;
ALTER TABLE public.privacy_scope_rows FORCE ROW LEVEL SECURITY;
ALTER TABLE public.privacy_map FORCE ROW LEVEL SECURITY;
ALTER TABLE public.privacy_map_links FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Foreign keys from a readable table to the key of a readable member table, from the catalogue. A
-- new one is therefore followed without a new line in the map.
CREATE FUNCTION public.privacy_foreign_keys() RETURNS TABLE (table_name text, column_name text, parent_table text)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT DISTINCT child.table_name, a.attname::text, parent.table_name
  FROM pg_constraint k
  JOIN public.privacy_map child ON child.readable
    AND k.conrelid = to_regclass(format('public.%I', child.table_name))
  JOIN public.privacy_map parent ON parent.readable AND parent.holds = 'member'
    AND cardinality(parent.key_columns) = 1
    AND k.confrelid = to_regclass(format('public.%I', parent.table_name))
  CROSS JOIN LATERAL unnest(k.conkey, k.confkey) AS pair(child_column, parent_column)
  JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = pair.child_column
  JOIN pg_attribute p ON p.attrelid = k.confrelid AND p.attnum = pair.parent_column
    AND p.attname = parent.key_columns[1]
  WHERE k.contype = 'f'
$$;
--> statement-breakpoint
-- What the map does not know. A row here stops every run with MAP_INCOMPLETE.
CREATE FUNCTION public.privacy_map_gaps() RETURNS TABLE (table_name text, gap text)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  WITH RECURSIVE present AS (
    SELECT c.oid, c.relname::text AS name FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
  ), word_types(oid) AS (
    SELECT t.oid FROM pg_type t
    WHERE t.typcategory IN ('A', 'S', 'I') OR t.typname IN ('citext', 'json', 'jsonb', 'bytea')
    UNION
    SELECT d.oid FROM pg_type d JOIN word_types base ON base.oid = d.typbasetype
    WHERE d.typtype = 'd'
  ), words AS (
    SELECT p.name, array_agg(a.attname::text ORDER BY a.attname::text COLLATE "C") AS columns
    FROM present p JOIN pg_attribute a ON a.attrelid = p.oid AND a.attnum > 0 AND NOT a.attisdropped
    JOIN word_types t ON t.oid = a.atttypid
    GROUP BY p.name
  ), classified_keys(table_name, columns, parent_table, parent_columns) AS (
    -- Match both complete column lists, independently of PostgreSQL's constraint names.
    VALUES
      -- These readable children have their own mapped claim or payment path.
      ('claim_information_requests', '{id,fulfilled_document_id}', 'claim_information_request_evidence', '{request_id,document_id}'),
      ('membership_payment_reconciliations', '{tenant_id,legal_entity_id,payment_id}', 'membership_payment_settlements', '{tenant_id,legal_entity_id,payment_id}'),
      ('membership_payment_settlements', '{tenant_id,legal_entity_id,cash_hand_in_payment_id}', 'membership_cash_hand_ins', '{tenant_id,legal_entity_id,payment_id}'),
      ('membership_payment_settlements', '{tenant_id,legal_entity_id,statement_account_ref,statement_item_ref,transfer_reference,amount_mkd_minor}', 'membership_bank_statement_items', '{tenant_id,legal_entity_id,account_ref,bank_transaction_id,transfer_reference,amount_mkd_minor}'),
      -- Unread product tables are classified from metadata and remain unread.
      ('agent_settings', '{agent_id}', 'user', '{id}'),
      ('agent_settings', '{tenant_id}', 'tenants', '{id}'),
      ('branches', '{tenant_id}', 'tenants', '{id}'),
      ('claim_counters', '{tenant_id}', 'tenants', '{id}'),
      ('claim_inbound_object_verifications', '{decision_id}', 'claim_inbound_upload_decisions', '{id}'),
      ('claim_inbound_upload_decisions', '{tenant_id,claim_id}', 'claim', '{tenant_id,id}'),
      ('claim_inbound_upload_decisions', '{tenant_id,decided_by}', 'user', '{tenant_id,id}'),
      ('crm_loss_reasons', '{archived_by_id}', 'user', '{id}'),
      ('crm_loss_reasons', '{branch_id}', 'branches', '{id}'),
      ('crm_loss_reasons', '{tenant_id}', 'tenants', '{id}'),
      ('crm_pipeline_snapshots', '{branch_id}', 'branches', '{id}'),
      ('crm_pipeline_snapshots', '{created_by_id}', 'user', '{id}'),
      ('crm_pipeline_snapshots', '{pipeline_id}', 'crm_pipelines', '{id}'),
      ('crm_pipeline_snapshots', '{tenant_id}', 'tenants', '{id}'),
      ('crm_pipeline_snapshots', '{tenant_id,pipeline_id}', 'crm_pipelines', '{tenant_id,id}'),
      ('crm_pipeline_stages', '{archived_by_id}', 'user', '{id}'),
      ('crm_pipeline_stages', '{pipeline_id}', 'crm_pipelines', '{id}'),
      ('crm_pipeline_stages', '{tenant_id}', 'tenants', '{id}'),
      ('crm_pipeline_stages', '{tenant_id,pipeline_id}', 'crm_pipelines', '{tenant_id,id}'),
      ('crm_pipelines', '{archived_by_id}', 'user', '{id}'),
      ('crm_pipelines', '{branch_id}', 'branches', '{id}'),
      ('crm_pipelines', '{tenant_id}', 'tenants', '{id}'),
      ('crm_routing_cursors', '{tenant_id}', 'tenants', '{id}'),
      ('crm_routing_cursors', '{tenant_id,rule_id}', 'crm_routing_rules', '{tenant_id,id}'),
      ('crm_routing_rules', '{branch_id}', 'branches', '{id}'),
      ('crm_routing_rules', '{fallback_agent_id}', 'user', '{id}'),
      ('crm_routing_rules', '{tenant_id}', 'tenants', '{id}'),
      ('crm_routing_rules', '{tenant_id,branch_id}', 'branches', '{tenant_id,id}'),
      ('crm_routing_rules', '{tenant_id,fallback_rule_id}', 'crm_routing_rules', '{tenant_id,id}'),
      ('default_booking_links', '{default_booking_tenant_id}', 'tenants', '{id}'),
      ('default_booking_links', '{legal_entity_id}', 'legal_entities', '{id}'),
      ('default_booking_links', '{marketing_host_id}', 'marketing_hosts', '{id}'),
      ('default_booking_links', '{tenant_id}', 'tenants', '{id}'),
      ('exchange_rate_books', '{tenant_id}', 'tenants', '{id}'),
      ('exchange_rate_check_events', '{tenant_id,actor_id}', 'user', '{tenant_id,id}'),
      ('exchange_rate_check_events', '{tenant_id,book_id,window_id}', 'exchange_rate_check_windows', '{tenant_id,book_id,id}'),
      ('exchange_rate_check_events', '{tenant_id,book_id,window_id,check_id}', 'exchange_rate_check_events', '{tenant_id,book_id,window_id,id}'),
      ('exchange_rate_check_events', '{tenant_id,legal_entity_id}', 'legal_entities', '{tenant_id,id}'),
      ('exchange_rate_check_events', '{tenant_id,rate_id,book_id,rate_effective_on}', 'exchange_rates', '{tenant_id,id,book_id,effective_on}'),
      ('exchange_rate_check_windows', '{tenant_id,book_id,base,quote}', 'exchange_rate_books', '{tenant_id,id,base,quote}'),
      ('exchange_rate_verification_limits', '{tenant_id}', 'tenants', '{id}'),
      ('exchange_rate_verifications', '{tenant_id,book_id,check_id,legal_entity_id,verified_by,rate_id}', 'exchange_rate_check_events', '{tenant_id,book_id,id,legal_entity_id,actor_id,rate_id}'),
      ('exchange_rate_verifications', '{tenant_id,legal_entity_id}', 'legal_entities', '{tenant_id,id}'),
      ('exchange_rate_verifications', '{tenant_id,rate_id,book_id,base,quote,observed_rate,rate_effective_on}', 'exchange_rates', '{tenant_id,id,book_id,base,quote,rate,effective_on}'),
      ('exchange_rate_verifications', '{tenant_id,verified_by}', 'user', '{tenant_id,id}'),
      ('exchange_rates', '{tenant_id,book_id,base,quote}', 'exchange_rate_books', '{tenant_id,id,base,quote}'),
      ('exchange_rates', '{tenant_id,corrects_rate_id,book_id,effective_on}', 'exchange_rates', '{tenant_id,id,book_id,effective_on}'),
      ('exchange_rates', '{tenant_id,stored_by}', 'user', '{tenant_id,id}'),
      ('legal_entities', '{tenant_id}', 'tenants', '{id}'),
      ('marketing_hosts', '{tenant_id}', 'tenants', '{id}'),
      ('member_referral_settings', '{tenant_id}', 'tenants', '{id}'),
      ('member_sign_in_fences', '{user_id}', 'user', '{id}'),
      ('membership_bank_accounts', '{tenant_id,legal_entity_id}', 'legal_entities', '{tenant_id,id}'),
      ('membership_cash_close_variances', '{tenant_id,legal_entity_id}', 'legal_entities', '{tenant_id,id}'),
      ('membership_cash_close_variances', '{tenant_id,office_id}', 'branches', '{tenant_id,id}'),
      ('membership_cash_close_variances', '{tenant_id,recorded_by}', 'user', '{tenant_id,id}'),
      ('membership_cash_deposit_verifications', '{tenant_id,deposit_id,recorder_id}', 'membership_cash_deposits', '{tenant_id,id,recorder_id}'),
      ('membership_cash_deposit_verifications', '{tenant_id,verifier_id}', 'user', '{tenant_id,id}'),
      ('membership_cash_deposits', '{tenant_id,legal_entity_id}', 'legal_entities', '{tenant_id,id}'),
      ('membership_cash_deposits', '{tenant_id,office_id}', 'branches', '{tenant_id,id}'),
      ('membership_cash_deposits', '{tenant_id,recorder_id}', 'user', '{tenant_id,id}'),
      ('membership_cash_deposits', '{tenant_id,replaces_id}', 'membership_cash_deposits', '{tenant_id,id}'),
      ('membership_cash_deposits', '{tenant_id,reverses_id}', 'membership_cash_deposits', '{tenant_id,id}'),
      ('membership_cash_office_requests', '{tenant_id,actor_id}', 'user', '{tenant_id,id}'),
      ('membership_import_assignments', '{tenant_id,approved_by}', 'user', '{tenant_id,id}'),
      ('membership_import_assignments', '{tenant_id,legal_entity_id}', 'legal_entities', '{tenant_id,id}'),
      ('membership_import_assignments', '{tenant_id,revoked_by}', 'user', '{tenant_id,id}'),
      ('membership_import_assignments', '{tenant_id,sponsor_id}', 'sponsors', '{tenant_id,id}'),
      ('membership_import_assignments', '{tenant_id,staff_user_id}', 'user', '{tenant_id,id}'),
      ('membership_import_lists', '{tenant_id,decided_by}', 'user', '{tenant_id,id}'),
      ('membership_import_lists', '{tenant_id,legal_entity_id}', 'legal_entities', '{tenant_id,id}'),
      ('membership_import_lists', '{tenant_id,legal_entity_id,contract_year_id,sponsor_id,term_id}', 'sponsor_contract_years', '{tenant_id,legal_entity_id,id,sponsor_id,term_id}'),
      ('membership_import_lists', '{tenant_id,submitted_by}', 'user', '{tenant_id,id}'),
      ('membership_import_lists', '{tenant_id,upload_key,upload_anchor_position,upload_fingerprint,upload_list_count}', 'membership_import_lists', '{tenant_id,upload_key,upload_position,upload_fingerprint,upload_list_count}'),
      ('membership_import_lists', '{tenant_id,verified_by}', 'user', '{tenant_id,id}'),
      ('membership_import_lists', '{term_id,commercial_revision}', 'sponsor_term_revisions', '{term_id,revision}'),
      ('membership_import_receipts', '{tenant_id,actor_id}', 'user', '{tenant_id,id}'),
      ('membership_import_receipts', '{tenant_id,legal_entity_id,assignment_id,actor_id}', 'membership_import_assignments', '{tenant_id,legal_entity_id,id,staff_user_id}'),
      ('membership_import_receipts', '{tenant_id,legal_entity_id,list_id,origin,digest}', 'membership_import_lists', '{tenant_id,legal_entity_id,id,origin,digest}'),
      ('membership_import_receipts', '{tenant_id,legal_entity_id,previous_list_id,origin}', 'membership_import_lists', '{tenant_id,legal_entity_id,id,origin}'),
      ('membership_office_cash_closes', '{tenant_id,closed_by}', 'user', '{tenant_id,id}'),
      ('membership_office_cash_closes', '{tenant_id,legal_entity_id}', 'legal_entities', '{tenant_id,id}'),
      ('membership_office_cash_closes', '{tenant_id,office_id}', 'branches', '{tenant_id,id}'),
      ('membership_plan_versions', '{tenant_id,legal_entity_id}', 'legal_entities', '{tenant_id,id}'),
      ('membership_plan_versions', '{tenant_id,plan_id}', 'membership_plans', '{tenant_id,id}'),
      ('membership_plan_versions', '{tenant_id,published_by}', 'user', '{tenant_id,id}'),
      ('membership_plan_versions', '{tenant_id,withdrawn_by}', 'user', '{tenant_id,id}'),
      ('membership_plans', '{tenant_id}', 'tenants', '{id}'),
      ('membership_prior_paid_list_revisions', '{tenant_id,actor_user_id}', 'user', '{tenant_id,id}'),
      ('membership_prior_paid_list_revisions', '{tenant_id,legal_entity_id,list_id,origin,digest}', 'membership_import_lists', '{tenant_id,legal_entity_id,id,origin,digest}'),
      ('membership_prior_paid_list_revisions', '{tenant_id,legal_entity_id,list_id,origin,digest,predecessor_revision}', 'membership_prior_paid_list_revisions', '{tenant_id,legal_entity_id,list_id,origin,digest,revision}'),
      ('membership_sale_channels', '{kind}', 'membership_sale_kinds', '{kind}'),
      ('membership_sale_claims', '{tenant_id}', 'tenants', '{id}'),
      ('office_operator_role_versions', '{tenant_id,user_id}', 'user', '{tenant_id,id}'),
      ('pilot_role_binding', '{tenant_id,branch_id}', 'branches', '{tenant_id,id}'),
      ('pilot_role_roster_approvals', '{tenant_id,branch_id}', 'branches', '{tenant_id,id}'),
      ('sponsor_contract_years', '{tenant_id,term_id,sponsor_id,legal_entity_id}', 'sponsor_terms', '{tenant_id,id,sponsor_id,legal_entity_id}'),
      ('sponsor_contract_years', '{tenant_id,verified_by}', 'user', '{tenant_id,id}'),
      ('sponsor_revision_decisions', '{tenant_id,decided_by}', 'user', '{tenant_id,id}'),
      ('sponsor_revision_decisions', '{tenant_id,revision_id}', 'sponsor_term_revisions', '{tenant_id,id}'),
      ('sponsor_term_revisions', '{tenant_id,created_by}', 'user', '{tenant_id,id}'),
      ('sponsor_term_revisions', '{tenant_id,term_id}', 'sponsor_terms', '{tenant_id,id}'),
      ('sponsor_terms', '{tenant_id,created_by}', 'user', '{tenant_id,id}'),
      ('sponsor_terms', '{tenant_id,legal_entity_id}', 'legal_entities', '{tenant_id,id}'),
      ('sponsor_terms', '{tenant_id,plan_key}', 'membership_plans', '{tenant_id,id}'),
      ('sponsor_terms', '{tenant_id,sponsor_id}', 'sponsors', '{tenant_id,id}'),
      ('sponsor_terms', '{tenant_id,terminated_by}', 'user', '{tenant_id,id}'),
      ('tenant_settings', '{tenant_id}', 'tenants', '{id}'),
      ('user_roles', '{branch_id}', 'branches', '{id}'),
      ('user_roles', '{tenant_id}', 'tenants', '{id}'),
      ('user_roles', '{user_id}', 'user', '{id}')
  ), sure AS (
    -- Tables whose member key is a chain of foreign keys that are never empty.
    SELECT 'user' AS name
    UNION
    SELECT l.table_name FROM sure s
    JOIN public.privacy_map_links l ON l.parent_table = s.name AND l.mode <> 'keep'
    JOIN pg_attribute a ON a.attrelid = to_regclass(format('public.%I', l.table_name))
      AND a.attname = l.column_name AND a.attnotnull
    JOIN pg_constraint k ON k.contype = 'f' AND k.conrelid = a.attrelid AND a.attnum = ANY (k.conkey)
      AND k.confrelid = to_regclass(format('public.%I', s.name))
  )
  SELECT coalesce(p.name, m.table_name), 'table'
    FROM present p FULL JOIN public.privacy_map m ON m.table_name = p.name
    WHERE p.name IS NULL OR m.table_name IS NULL
  UNION ALL
  SELECT m.table_name, 'text column' FROM public.privacy_map m LEFT JOIN words w ON w.name = m.table_name
    WHERE coalesce(w.columns, '{}'::text[]) IS DISTINCT FROM
      ARRAY(SELECT c FROM unnest(m.text_columns) c ORDER BY c COLLATE "C")
  UNION ALL
  SELECT m.table_name, 'member key' FROM public.privacy_map m
    WHERE m.holds = 'member' AND m.readable
      AND m.no_key = EXISTS (SELECT FROM sure s WHERE s.name = m.table_name)
  UNION ALL
  SELECT DISTINCT child.table_name, CASE WHEN child.readable THEN 'member foreign key'
    ELSE 'unread foreign key' END
    FROM pg_constraint k
    JOIN present c ON c.oid = k.conrelid
    JOIN public.privacy_map child ON child.table_name = c.name
    LEFT JOIN present target ON target.oid = k.confrelid
    LEFT JOIN public.privacy_map target_map ON target_map.table_name = target.name
    WHERE k.contype = 'f' AND child.holds <> 'command'
      AND (NOT child.readable OR (target_map.holds = 'member' AND NOT EXISTS (
        SELECT FROM pg_attribute a WHERE target_map.readable AND cardinality(target_map.key_columns) = 1
          AND a.attrelid = k.confrelid AND a.attnum = ANY (k.confkey)
          AND a.attname = target_map.key_columns[1])))
      AND NOT EXISTS (
        SELECT FROM classified_keys known
        JOIN present parent ON parent.name = known.parent_table AND parent.oid = k.confrelid
        WHERE known.table_name = child.table_name
          AND known.columns::text[] = ARRAY(
            SELECT a.attname::text FROM unnest(k.conkey) WITH ORDINALITY AS cols(num, pos)
            JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = cols.num ORDER BY cols.pos)
          AND known.parent_columns::text[] = ARRAY(
            SELECT a.attname::text FROM unnest(k.confkey) WITH ORDINALITY AS cols(num, pos)
            JOIN pg_attribute a ON a.attrelid = k.confrelid AND a.attnum = cols.num ORDER BY cols.pos))
$$;
--> statement-breakpoint
-- The five app settings feed the PUBLIC policies; blank, those admit nothing. They are set here and
-- not in the function header, because only a superuser may put a setting of its own there.
CREATE FUNCTION public.privacy_session(p_request text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'ISOLATION' USING ERRCODE = 'P1303';
  END IF;
  IF transaction_timestamp() <> statement_timestamp() THEN
    RAISE EXCEPTION 'OPEN_TRANSACTION' USING ERRCODE = 'P1304';
  END IF;
  -- With this setting the server log would repeat the statements inside these functions.
  IF coalesce(current_setting('auto_explain.log_nested_statements', true), 'off') = 'on' THEN
    RAISE EXCEPTION 'LOGGING' USING ERRCODE = 'P1305';
  END IF;
  PERFORM set_config('app.' || setting, '', true) FROM unnest(ARRAY['current_tenant_id',
    'current_access_tenant_id', 'current_actor_id', 'current_actor_role', 'current_actor_branch_id']) setting;
  PERFORM set_config('privacy.request', p_request, true);
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.privacy_stops(p_request text) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on
AS $$
DECLARE
  request public.privacy_requests;
  account record;
BEGIN
  SELECT * INTO request FROM public.privacy_requests WHERE id = p_request;
  IF NOT FOUND THEN RAISE EXCEPTION 'REQUEST_STATE' USING ERRCODE = 'P1301'; END IF;
  SELECT u.role, encode(sha256(convert_to(request.id || ':' || lower(btrim(u.email)), 'UTF8')), 'hex')
      = request.proof AS proven
    INTO account FROM public."user" u WHERE (u.tenant_id, u.id) = (request.tenant_id, request.user_id);
  IF account.proven IS NOT TRUE THEN RAISE EXCEPTION 'IDENTITY' USING ERRCODE = 'P1306'; END IF;
  IF account.role NOT IN ('member', 'user') THEN
    RAISE EXCEPTION 'STAFF_ACCOUNT' USING ERRCODE = 'P1307';
  END IF;
  IF EXISTS (SELECT FROM public.privacy_request_cases k WHERE k.request_id = request.id AND NOT EXISTS (
    SELECT FROM public.claim c WHERE (c.tenant_id, c.id) = (k.tenant_id, k.claim_id)
      AND c."userId" = request.user_id
      AND (request.kind = 'export' OR c.case_lifecycle_state IN ('resolved', 'rejected')))) THEN
    RAISE EXCEPTION 'CASE_NOT_CLOSED_OR_NOT_THEIRS' USING ERRCODE = 'P1309';
  END IF;
  IF EXISTS (SELECT FROM public.privacy_map_gaps()) THEN
    RAISE EXCEPTION 'MAP_INCOMPLETE' USING ERRCODE = 'P1314';
  END IF;
END;
$$;
--> statement-breakpoint
-- STAFF_ACCOUNT above sees the role of the account only. An explicit grant in user_roles is not read
-- (owner, item 91), so a person looks at the grants by hand. Each later step that takes a scope as
-- confirmed calls this first. It uses the clearance up, so the next step asks again.
CREATE FUNCTION public.privacy_use_role_check(p_request text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on
AS $$
BEGIN
  UPDATE public.privacy_requests SET roles_checked_run = NULL
    WHERE id = p_request AND roles_checked_run = scope_run AND roles_found = 0;
  IF NOT FOUND THEN RAISE EXCEPTION 'ROLE_CHECK_OPEN' USING ERRCODE = 'P1315'; END IF;
END;
$$;
--> statement-breakpoint
-- Rows that carry the person's address, or hang on the person's subscription, without the account
-- key. other_account: the row names another account, so it is a count and nothing else.
CREATE FUNCTION public.privacy_unproven(p_request text) RETURNS TABLE (table_name text, row_key text[],
  created_at timestamptz, name_is_account boolean, phone_known boolean, older_than_account boolean,
  other_account boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on
AS $$
  WITH person AS (
    SELECT u.tenant_id, u.id, lower(btrim(u.email)) AS email, lower(btrim(u.name)) AS name,
      u."createdAt"::timestamptz AS since
    FROM public.privacy_requests r JOIN public."user" u ON (u.tenant_id, u.id) = (r.tenant_id, r.user_id)
    WHERE r.id = p_request
  ), phones AS (
    SELECT regexp_replace(l.phone, '\D', '', 'g') AS digits FROM public.member_leads l
    JOIN person p ON (l.tenant_id, l.converted_user_id) = (p.tenant_id, p.id)
  ), found AS (
    SELECT 'member_leads' AS source, l.id, l.converted_user_id AS account,
      l.first_name || ' ' || l.last_name AS name, l.phone, l.created_at::timestamptz AS made
    FROM public.member_leads l JOIN person p ON p.tenant_id = l.tenant_id AND lower(btrim(l.email)) = p.email
    UNION ALL
    SELECT 'crm_leads', l.id, NULL, l.full_name, l.phone, l.created_at::timestamptz
    FROM public.crm_leads l JOIN person p ON p.tenant_id = l.tenant_id AND lower(btrim(l.email)) = p.email
    UNION ALL
    SELECT 'lead_downloads', l.id, NULL, NULL, NULL, l.downloaded_at::timestamptz
    FROM public.lead_downloads l JOIN person p ON p.tenant_id = l.tenant_id AND lower(btrim(l.email)) = p.email
    UNION ALL
    SELECT 'sponsor_roster_entries', e.id, e.user_id, concat_ws(' ', e.first_name, e.last_name), NULL,
      e.added_at::timestamptz
    FROM public.sponsor_roster_entries e JOIN person p ON p.tenant_id = e.tenant_id
      AND lower(btrim(e.email_normalized)) = p.email
    UNION ALL
    SELECT 'office_registrations', o.id::text, o.member_user_id, o.member_name, NULL, o.updated_at
    FROM public.office_registrations o JOIN person p ON p.tenant_id = o.tenant_id
      AND lower(btrim(o.member_email)) = p.email
    UNION ALL
    SELECT 'membership_family_members', f.id, f.user_id, f.name, NULL, f.created_at::timestamptz
    FROM public.membership_family_members f JOIN person p ON p.tenant_id = f.tenant_id
    JOIN public.subscriptions s ON (s.tenant_id, s.id, s.user_id) = (f.tenant_id, f.subscription_id, p.id)
    UNION ALL
    SELECT 'verification', v.id, NULL, NULL, NULL, v."createdAt"::timestamptz
    FROM public.verification v JOIN person p ON lower(v.identifier) IN ('sign-in-otp-' || p.email,
      'email-verification-otp-' || p.email, 'forget-password-otp-' || p.email, 'change-email-otp-' || p.email)
  )
  SELECT f.source, ARRAY[f.id], f.made, coalesce(lower(btrim(f.name)) = p.name, false),
    regexp_replace(f.phone, '\D', '', 'g') IN (SELECT digits FROM phones) IS TRUE,
    coalesce(f.made < p.since, false), f.account IS NOT NULL
  FROM found f CROSS JOIN person p WHERE f.account IS DISTINCT FROM p.id
$$;
--> statement-breakpoint
-- Rows without a tenant that name the account. The tenant policy hides them from the owner role, so
-- their keys come from here and go into the private scope only.
CREATE FUNCTION public.privacy_unassigned(p_user text) RETURNS TABLE (table_name text, row_key text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on
AS $$
  SELECT 'commercial_action_idempotency', ARRAY[i.id] FROM public.commercial_action_idempotency i
  WHERE i.tenant_id IS NULL AND i.actor_user_id = p_user
$$;
--> statement-breakpoint
-- Better Auth change-email identifiers end in a validated mailbox. The delimiter before that
-- mailbox is the last colon, so an account key can itself contain a colon. The recovery stages
-- are literal suffixes. Only the reset and mailbox namespaces can prove ownership from a value.
CREATE FUNCTION public.privacy_verification_keys(p_user text) RETURNS TABLE (id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on
AS $$
  SELECT v.id FROM public.verification v
  CROSS JOIN (VALUES (
    '^(?:[A-Za-z0-9_''+-]+[.])*[A-Za-z0-9_''+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*[.])+[A-Za-z]{2,}$'
  )) AS pattern(email)
  CROSS JOIN LATERAL (
    SELECT CASE WHEN v.identifier ~ '^ida-reset-mailbox:[A-Za-z0-9]{24}$'
      AND v.value IS JSON OBJECT WITH UNIQUE KEYS AND pg_input_is_valid(v.value, 'jsonb')
      THEN v.value::jsonb END AS mailbox
  ) parsed
  WHERE v.identifier IN ('ida-ui03b:' || p_user || ':current', 'ida-ui03b:' || p_user || ':replacement')
    OR (regexp_replace(v.identifier, ':[^:]+$', '') = 'change-email-otp-' || p_user
      AND substring(v.identifier FROM ':([^:]+)$') ~ pattern.email)
    OR (v.identifier ~ '^reset-password:[A-Za-z0-9]{24}$' AND v.value = p_user)
    OR (parsed.mailbox -> 'userId' = to_jsonb(p_user)
      AND jsonb_typeof(parsed.mailbox -> 'email') = 'string'
      AND parsed.mailbox ->> 'email' ~ pattern.email
      AND parsed.mailbox - 'userId' - 'email' = '{}'::jsonb)
$$;
--> statement-breakpoint
-- Proven links reach a fixed point first, using step order to shorten the walk. Address matches
-- and rows that merely name a proven row are recorded afterwards and never prove a further row.
CREATE FUNCTION public.privacy_scope(p_request text) RETURNS void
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
  UPDATE public.privacy_requests SET scope_run = scope_run + 1, roles_checked_run = NULL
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
      named_only := true;
    ELSIF pass = 64 THEN
      RAISE EXCEPTION 'SCOPE_LIMIT' USING ERRCODE = 'P1316';
    END IF;
  END LOOP;
END;
$$;
--> statement-breakpoint
-- Who names a file: all holders of a path named in scope, plus analysis paths in the account's
-- folders. An analysis run can name a file by fileUrl, storagePath or the path of its document.
CREATE FUNCTION public.privacy_file_holders(p_request text) RETURNS TABLE (digest text, family text,
  folder_of text, table_name text, row_key text[], same_tenant boolean, in_scope boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on
AS $$
  WITH named AS (
    SELECT 'documents' AS source, d.tenant_id, ARRAY[d.id] AS key, d.storage_path AS path
    FROM public.documents d
    UNION SELECT 'claim_documents', d.tenant_id, ARRAY[d.id], d.file_path FROM public.claim_documents d
    UNION SELECT 'policies', p.tenant_id, ARRAY[p.id], p.file_url FROM public.policies p
    UNION SELECT 'claim_authorities', a.tenant_id, ARRAY[a.id::text], a.evidence_file_path
    FROM public.claim_authorities a
    UNION SELECT 'claim_correspondence_documents', c.tenant_id,
      ARRAY[c.correspondence_id::text, c.claim_document_id], c.document_file_path
    FROM public.claim_correspondence_documents c
    UNION SELECT 'claim_correspondence_received_documents', c.tenant_id,
      ARRAY[c.correspondence_id::text, c.claim_document_id], d.file_path
    FROM public.claim_correspondence_received_documents c
    JOIN public.claim_documents d ON d.id = c.claim_document_id
    UNION SELECT 'ai_runs', a.tenant_id, ARRAY[a.id], way.path FROM public.ai_runs a
    LEFT JOIN public.documents d ON d.id = a.document_id
    CROSS JOIN LATERAL (VALUES (a.request_json ->> 'fileUrl'), (a.request_json ->> 'storagePath'),
      (d.storage_path)) AS way(path)
    WHERE way.path <> ''
  ), marked AS (
    SELECT n.*, r.tenant_id AS home, r.user_id, r.id AS request_id,
      s.row_key IS NOT NULL AS in_scope, string_to_array(n.path, '/') AS parts
    FROM named n CROSS JOIN public.privacy_requests r
    LEFT JOIN public.privacy_scope_rows s ON s.own AND n.tenant_id = r.tenant_id
      AND (s.tenant_id, s.request_id, s.table_name, s.row_key) = (r.tenant_id, r.id, n.source, n.key)
    WHERE r.id = p_request
  ), classified AS (
    SELECT m.*,
      CASE WHEN m.parts[1:2] = ARRAY['pii', 'tenants'] AND m.parts[3] <> '' AND m.parts[5] <> ''
        AND m.parts[4] IN ('claims', 'policies', 'share-packs') THEN m.parts[4]
        ELSE 'other' END AS path_family,
      CASE WHEN m.parts[1:3] IS DISTINCT FROM ARRAY['pii', 'tenants', m.home] THEN 'other'
        WHEN m.parts[5] = m.user_id AND (
          (m.parts[4] = 'policies' AND cardinality(m.parts) = 6 AND m.parts[6] <> '')
          OR (m.parts[4] = 'claims' AND m.parts[6] = 'unassigned'
            AND cardinality(m.parts) = 7 AND m.parts[7] <> '')) THEN 'account'
        WHEN m.parts[4] = 'claims' AND cardinality(m.parts) = 6 AND m.parts[6] <> '' AND EXISTS (
          SELECT FROM public.privacy_scope_rows c WHERE (c.tenant_id, c.request_id, c.table_name)
            = (m.home, m.request_id, 'claim') AND c.own AND c.row_key[1] = m.parts[5])
          THEN 'case'
        ELSE 'other' END AS folder
    FROM marked m
  )
  SELECT encode(sha256(convert_to(m.path, 'UTF8')), 'hex'), m.path_family, m.folder,
    m.source, m.key, m.tenant_id = m.home, m.in_scope
  FROM classified m WHERE m.path IN (
    SELECT path FROM classified WHERE in_scope OR (source = 'ai_runs' AND folder = 'account'))
$$;
--> statement-breakpoint
-- The runs that wrote the values of a policy, and whether each read the file that the policy names.
-- The path of a run is fileUrl when it is filled, else the path of its document, as the product does.
CREATE FUNCTION public.privacy_policy_runs(p_request text) RETURNS TABLE (policy_id text, run_id text,
  reads_policy_file boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on
AS $$
  SELECT p.id, a.id, coalesce(nullif(a.request_json ->> 'fileUrl', ''), d.storage_path)
    IS NOT DISTINCT FROM p.file_url
  FROM public.privacy_scope_rows s
  JOIN public.policies p ON s.table_name = 'policies' AND s.own AND (p.tenant_id, p.id) = (s.tenant_id, s.row_key[1])
  LEFT JOIN public.ai_runs a ON a.entity_type = 'policy' AND a.entity_id = p.id
  LEFT JOIN public.documents d ON d.id = a.document_id
  WHERE s.request_id = p_request
$$;
--> statement-breakpoint
-- Emit only fixed refusals or a SQLSTATE. Driver fields from the original error can carry data.
CREATE FUNCTION public.privacy_entry_failure(p_code text) RETURNS void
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
    WHEN 'P1316' THEN 'SCOPE_LIMIT'
  END;
BEGIN
  IF refusal IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE = refusal, ERRCODE = p_code;
  END IF;
  RAISE EXCEPTION 'FAILED %', p_code USING ERRCODE = 'P1399';
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.privacy_open(p_request text, p_tenant text, p_user text, p_kind text,
  p_cases text[], p_proof text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on
SET lock_timeout = '5s'
AS $$
BEGIN
  PERFORM public.privacy_session(p_request);
  PERFORM set_config('privacy.tenant', p_tenant, true);
  IF btrim(coalesce(p_request, '')) = '' OR p_kind IS NULL OR p_kind NOT IN ('export', 'erase')
    OR EXISTS (SELECT FROM public.privacy_requests WHERE id = p_request) THEN
    RAISE EXCEPTION 'REQUEST_STATE' USING ERRCODE = 'P1301';
  END IF;
  IF coalesce(p_proof, '') !~ '^[0-9a-f]{64}$'
    OR NOT EXISTS (SELECT FROM public."user" WHERE (tenant_id, id) = (p_tenant, p_user)) THEN
    RAISE EXCEPTION 'IDENTITY' USING ERRCODE = 'P1306';
  END IF;
  IF EXISTS (SELECT FROM unnest(p_cases) wanted WHERE NOT EXISTS (
    SELECT FROM public.claim WHERE (tenant_id, id, "userId") = (p_tenant, wanted, p_user))) THEN
    RAISE EXCEPTION 'CASE_NOT_CLOSED_OR_NOT_THEIRS' USING ERRCODE = 'P1309';
  END IF;
  INSERT INTO public.privacy_requests (id, tenant_id, user_id, kind, proof, opened_by)
    VALUES (p_request, p_tenant, p_user, p_kind, p_proof, session_user);
  INSERT INTO public.privacy_request_cases (tenant_id, request_id, claim_id)
    SELECT DISTINCT p_tenant, p_request, wanted FROM unnest(p_cases) wanted;
  PERFORM public.privacy_stops(p_request);
EXCEPTION WHEN OTHERS OR query_canceled OR assert_failure THEN
  PERFORM public.privacy_entry_failure(SQLSTATE);
END;
$$;
--> statement-breakpoint
-- The approver records the hand check of one scope: p_found is the number of explicit grants above
-- member. The row lock puts it before or after a scope that is being built. Anything but zero is
-- stored and takes an earlier clearance away, whatever scope it was made for; the answer is a
-- status, because an error after the write would undo it.
CREATE FUNCTION public.privacy_record_role_check(p_request text, p_scope_run integer, p_found integer)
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
    roles_found = p_found, roles_checked_run = CASE WHEN clears THEN request.scope_run END
    WHERE id = p_request;
  RETURN CASE WHEN clears THEN 'ROLE_CHECK_CLEAR' WHEN p_found IS DISTINCT FROM 0 THEN 'STAFF_ACCOUNT'
    WHEN request.opened_by = session_user THEN 'SAME_LOGIN' ELSE 'SCOPE_CHANGED' END;
EXCEPTION WHEN OTHERS OR query_canceled OR assert_failure THEN
  PERFORM public.privacy_entry_failure(SQLSTATE);
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.privacy_review(p_request text)
RETURNS TABLE (item text, name text, n bigint, facts jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on
SET lock_timeout = '5s'
AS $$
BEGIN
  PERFORM public.privacy_session(p_request);
  PERFORM set_config('privacy.tenant',
    (SELECT r.tenant_id FROM public.privacy_requests r WHERE r.id = p_request), true);
  PERFORM public.privacy_stops(p_request);
  PERFORM public.privacy_scope(p_request);
  -- No row is locked: a change of the account or of a case while the scope was built stops here.
  PERFORM public.privacy_stops(p_request);
  RETURN QUERY
    SELECT s.action, s.table_name, count(*), NULL::jsonb FROM public.privacy_scope_rows s
      WHERE s.request_id = p_request AND s.action <> 'confirm' GROUP BY 1, 2
    UNION ALL
    SELECT 'unproven', u.table_name, 1, jsonb_build_object('key', u.row_key, 'created', u.created_at,
      'nameIsAccount', u.name_is_account, 'phoneKnown', u.phone_known, 'olderThanAccount', u.older_than_account)
      FROM public.privacy_unproven(p_request) u WHERE NOT u.other_account
    UNION ALL
    SELECT 'other_account', u.table_name, count(*), NULL FROM public.privacy_unproven(p_request) u
      WHERE u.other_account GROUP BY 2
    UNION ALL
    SELECT 'file', h.digest, count(*), jsonb_build_object('family', h.family, 'folderOf', h.folder_of,
      'holders', jsonb_agg(jsonb_build_object('table', h.table_name, 'key', h.row_key,
        'sameTenant', h.same_tenant, 'inScope', h.in_scope) ORDER BY h.table_name, h.row_key))
      FROM public.privacy_file_holders(p_request) h GROUP BY h.digest, h.family, h.folder_of
    UNION ALL
    SELECT 'values', 'policies', count(r.run_id), jsonb_build_object('key', r.policy_id, 'runs',
      coalesce(jsonb_agg(jsonb_build_object('key', r.run_id, 'readsPolicyFile', r.reads_policy_file)
        ORDER BY r.run_id) FILTER (WHERE r.run_id IS NOT NULL), '[]'))
      FROM public.privacy_policy_runs(p_request) r GROUP BY r.policy_id
    UNION ALL
    -- Always open here, because this call has just built a new scope.
    SELECT 'open_point', 'explicit role grants checked by a person', 1, jsonb_build_object(
      'scopeRun', r.scope_run, 'open', r.roles_checked_run IS DISTINCT FROM r.scope_run,
      'lastCheckedBy', r.roles_checked_by, 'lastCheckedAt', r.roles_checked_at, 'lastFound', r.roles_found)
      FROM public.privacy_requests r WHERE r.id = p_request
    UNION ALL
    -- Named on every request: for these tables the command can show a row, never the absence of one.
    SELECT 'no_key', m.table_name, (SELECT count(*) FROM public.privacy_scope_rows s
        WHERE s.request_id = p_request AND s.table_name = m.table_name), NULL
      FROM public.privacy_map m WHERE m.no_key AND m.readable
    UNION ALL
    SELECT 'not_read', m.table_name, NULL, NULL FROM public.privacy_map m
      WHERE NOT m.readable AND (m.holds = 'member' OR m.table_name = 'user_roles'
        OR left(m.table_name, 11) = 'pilot_role_' OR (m.holds <> 'command' AND EXISTS (
          SELECT FROM pg_constraint k WHERE k.contype = 'f'
            AND k.conrelid = to_regclass(format('public.%I', m.table_name))
            AND k.confrelid = 'public."user"'::regclass)))
    ORDER BY 1, 2, 4;
EXCEPTION WHEN OTHERS OR query_canceled OR assert_failure THEN
  PERFORM public.privacy_entry_failure(SQLSTATE);
END;
$$;
--> statement-breakpoint
DO $ownership$
DECLARE
  owner_name constant name := 'interdomestik_privacy_owner';
  lookup_name constant name := 'interdomestik_privacy_lookup';
  lookups constant regprocedure[] := ARRAY['public.privacy_unassigned(text)'::regprocedure,
    'public.privacy_file_holders(text)'::regprocedure, 'public.privacy_policy_runs(text)'::regprocedure,
    'public.privacy_verification_keys(text)'::regprocedure];
  target record;
  temporary_owner constant boolean := NOT pg_has_role(CURRENT_USER, owner_name, 'SET');
  temporary_lookup constant boolean := NOT pg_has_role(CURRENT_USER, lookup_name, 'SET');
BEGIN
  -- Remove PUBLIC and every default grant of a provider from the new tables and functions.
  FOR target IN
    SELECT 'TABLE' AS kind, c.oid::regclass::text AS object, coalesce(r.rolname, 'PUBLIC') AS grantee
    FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a LEFT JOIN pg_roles r ON r.oid = a.grantee
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND left(c.relname, 8) = 'privacy_'
      AND a.grantee <> c.relowner AND r.rolname IS DISTINCT FROM owner_name AND r.rolname IS DISTINCT FROM lookup_name
    UNION
    SELECT 'FUNCTION', p.oid::regprocedure::text, coalesce(r.rolname, 'PUBLIC')
    FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    LEFT JOIN pg_roles r ON r.oid = a.grantee
    WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 8) = 'privacy_' AND a.grantee <> p.proowner
  LOOP
    EXECUTE format('REVOKE ALL ON %s %s FROM %s', target.kind, target.object,
      CASE target.grantee WHEN 'PUBLIC' THEN 'PUBLIC' ELSE quote_ident(target.grantee) END);
  END LOOP;
  GRANT EXECUTE ON FUNCTION public.privacy_unassigned(text), public.privacy_file_holders(text),
    public.privacy_policy_runs(text), public.privacy_verification_keys(text) TO interdomestik_privacy_owner;
  GRANT EXECUTE ON FUNCTION public.privacy_open(text, text, text, text, text[], text)
    TO interdomestik_privacy_operator;
  GRANT EXECUTE ON FUNCTION public.privacy_record_role_check(text, integer, integer)
    TO interdomestik_privacy_approver;
  GRANT EXECUTE ON FUNCTION public.privacy_review(text)
    TO interdomestik_privacy_operator, interdomestik_privacy_approver;
  IF temporary_owner THEN GRANT interdomestik_privacy_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE; END IF;
  IF temporary_lookup THEN GRANT interdomestik_privacy_lookup TO CURRENT_USER WITH INHERIT FALSE, SET TRUE; END IF;
  FOR target IN SELECT p.oid::regprocedure AS routine FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 8) = 'privacy_'
  LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO %I', target.routine,
      CASE WHEN target.routine = ANY (lookups) THEN lookup_name ELSE owner_name END);
  END LOOP;
  IF temporary_owner THEN REVOKE interdomestik_privacy_owner FROM CURRENT_USER GRANTED BY CURRENT_USER; END IF;
  IF temporary_lookup THEN REVOKE interdomestik_privacy_lookup FROM CURRENT_USER GRANTED BY CURRENT_USER; END IF;
END;
$ownership$;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA public FROM interdomestik_privacy_owner, interdomestik_privacy_lookup;
--> statement-breakpoint
-- Admission: nobody but the two command roles reaches a table, no login has a role yet, and no
-- privacy role reaches a table that is not its own.
DO $admission$
BEGIN
  IF EXISTS (
    SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND left(c.relname, 8) = 'privacy_'
      AND a.grantee NOT IN (c.relowner, 'interdomestik_privacy_owner'::regrole, 'interdomestik_privacy_lookup'::regrole)
  ) OR EXISTS (
    SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 8) = 'privacy_' AND a.grantee <> p.proowner
      AND NOT (a.grantee = 'interdomestik_privacy_owner'::regrole
          AND p.proowner = 'interdomestik_privacy_lookup'::regrole)
      AND NOT (a.grantee = 'interdomestik_privacy_operator'::regrole AND p.proname IN ('privacy_open', 'privacy_review'))
      AND NOT (a.grantee = 'interdomestik_privacy_approver'::regrole AND p.proname IN ('privacy_review', 'privacy_record_role_check'))
  ) OR EXISTS (
    SELECT FROM pg_auth_members m WHERE m.member <> CURRENT_USER::regrole AND m.roleid IN (
      'interdomestik_privacy_owner'::regrole, 'interdomestik_privacy_lookup'::regrole,
      'interdomestik_privacy_operator'::regrole, 'interdomestik_privacy_approver'::regrole)
  ) OR EXISTS (
    SELECT FROM pg_class c CROSS JOIN pg_roles r
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND left(c.relname, 8) <> 'privacy_'
      AND left(r.rolname::text, 22) = 'interdomestik_privacy_'
      AND has_any_column_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
  ) THEN
    RAISE EXCEPTION 'Privacy command privilege rejected';
  END IF;
END;
$admission$;
