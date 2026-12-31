// Owner item 224, product rows 41–91. Physical names are case-sensitive.
// Each line gives the table, added SELECT columns and the lock-only UPDATE column.
export const productRights = `
user consent_at,emailVerified,marketing_opt_in,member_number,referral_code,residence_country id
account createdAt,providerId id
session createdAt,expiresAt,ipAddress,userAgent id
legal_acceptances accepted_at,document_kind,document_version,locale id
subscriptions cancel_at_period_end,canceled_at,created_at,current_period_end,current_period_start,plan_key,status id
membership_periods ends_before,starts_on id
membership_cards card_number,expires_at,issued_at,revoked_at,status id
membership_sales amount_mkd_minor,channel,due_on,kind,plan_members_included,plan_tier,price_currency,price_minor,sold_at,sold_on,voided_at id
membership_payments amount_mkd_minor,channel,document_number,document_series,document_type,fiscal_number,fiscal_series,issued_at id
billing_invoices amount_total,created_at,currency_code,provider,status id
membership_renewal_notices period_end,state,terminal_at id
membership_import_rows evidence_class,member_verified_at,origin,source_paid_through id
office_registrations state id
sponsor_roster_entries left_company_at,opted_out_at id
member_leads company_name,lead_kind,notes,status,updated_at id
crm_leads company_name,notes,stage,type,updated_at id
lead_downloads marketing_opt_in,resource_code id
membership_family_members relationship id
user_notification_preferences email_claim_updates,email_marketing,email_newsletter,in_app_all,push_claim_updates,push_messages id
user_locale_preferences locale tenant_id
push_subscriptions created_at,user_agent id
notifications content,created_at,is_read,title,type id
nps_survey_responses comment,created_at,score id
engagement_email_sends sent_at,status,template_key id
email_campaign_logs campaign_id,sent_at id
notification_deliveries channel,kind,sent_at,state id
free_start_drafts category,counterparty,created_at,desired_outcome,incident_date,issue_type,summary,updated_at id
claim amount,category,claim_number,companyName,createdAt,currency,description,incident_country_code,title,updatedAt id
claim_case_fields case_follow_up_at,coverage_verification_status,insurance_proof_reference,other_vehicle_country_code,outside_handling_party tenant_id
claim_messages content,created_at,is_internal id
claim_stage_history created_at,from_status,is_public,to_status id
claim_documents bucket,file_path,file_size,file_type,name id
claim_information_requests due_at,explanation_for_member,requested_information id
claim_authorities expires_at,granted_at,kind,purpose,revoked_at,scope id
claim_correspondence body,channel,direction,occurred_at,party_organisation id
claim_escalation_agreements accepted_at,created_at,decision_type,decline_reason_code,signed_at,terms_version id
claim_document_ai_extraction_consents consent_type,granted_at,locale,privacy_version,processing_purpose,recorded_at,status,withdrawn_at id
policies analysis_json,created_at,file_url,policy_number,provider id
support_handoffs close_reason,created_at,member_reply,message,public_response,reassign_reason,status,subject id
office_agent_contact_requests created_at,outcome id
service_requests requested_at,service_code,status id
service_usage service_code,used_at id
partner_discount_usage partner_name,used_at id
referrals created_at,status id
member_referral_rewards currency_code,reward_cents,status id
document_access_log access_type,accessed_at,ip_address id
audit_log action,created_at,metadata id
member_notes content,created_at,type id
member_activities description,subject,type id
documents deleted_at,file_name,file_size,mime_type,storage_path id
lead_payment_attempts amount,currency,method,status,updated_at,verification_note id
`
  .trim()
  .split('\n');
