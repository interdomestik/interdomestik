import type { getTranslations } from 'next-intl/server';

export type AuditCodeTranslator = Awaited<ReturnType<typeof getTranslations>>;

const auditActionsByDomain = {
  action: ['refused'],
  auth: ['password_reset_requested', 'signin_denied_wrong_tenant'],
  billing: ['invoice.posted', 'invoice.replay_ignored'],
  branch: ['deleted', 'updated'],
  case: ['opened'],
  case_access: ['weekly_review'],
  claim: [
    'assigned',
    'commercial_terms_saved',
    'created',
    'message_sent',
    'no_fee_evidence_saved',
    'recovery_decision_saved',
    'status_note_added',
    'success_fee_collection_saved',
    'unassigned',
    'updated',
    'vehicle_transition_evidence_recorded',
    'vehicle_transition_evidence_revoked',
  ],
  claim_authority: ['granted', 'revoked'],
  claim_correspondence: ['follow_up_set', 'observation_recorded', 'recorded'],
  claim_information_request: ['created', 'fulfilled'],
  commission: ['bulk_approved', 'created', 'status_updated', 'unresolved'],
  crm: [
    'task.assigned',
    'task.cancelled',
    'task.completed',
    'task.created',
    'task.due_updated',
    'task.priority_updated',
    'task.reassigned',
    'task.reopened',
    'task.started',
  ],
  document: ['download', 'forbidden', 'signed_url_issued', 'view'],
  email: [
    'dunning.final_warning',
    'dunning.reminder',
    'engagement.failed',
    'engagement.sent',
    'nps.failed',
    'nps.sent',
  ],
  free_start_draft: ['created', 'deleted', 'resumed'],
  member: ['residence_country_changed'],
  member_import: ['approved', 'rejected', 'submitted'],
  member_note: ['created', 'deleted', 'pin_toggled', 'updated'],
  membership: [
    'bank_credit_recorded',
    'bank_credit_reversed',
    'bank_invoice_issued',
    'bank_transfer_verified',
    'cash_close_completed',
    'cash_close_variance',
    'cash_collected',
    'cash_deposit_recorded',
    'cash_deposit_verified',
    'cash_handed_in',
    'cash_verified',
  ],
  notification: ['delivery_failed', 'unrouted'],
  office_registration: [
    'approve_and_fulfill',
    'operator_baseline',
    'reject',
    'scope_issued',
    'scope_revoked',
    'submit',
    'suspend',
    'verify_proof',
  ],
  payment: ['processed'],
  pilot_switch: ['changed'],
  pilot_trigger: [
    'activation_without_payment',
    'case_access_across_tenants',
    'case_refusals_over_limit',
    'sale_while_closed',
  ],
  privacy: ['data_deletion_requested', 'export_executed', 'legal_document_accepted'],
  push: ['sent'],
  push_subscription: ['delete', 'upsert'],
  referral: ['reward.created', 'reward_status_updated', 'settings_updated'],
  release: ['exchange_rate_verification_limit.set'],
  settings: ['updated'],
  sponsor: ['created'],
  sponsor_entry: ['opted_out', 'revoked', 'started'],
  sponsor_intent: ['schedule_confirmed', 'scheduled_cancel', 'state'],
  sponsor_mail: ['failed'],
  sponsor_revision: ['created', 'decided'],
  sponsor_roster: ['bound_at_upload', 'left_company', 'list_uploaded'],
  sponsor_term: ['created', 'terminated'],
  subscription: ['canceled_scheduled', 'updated'],
  support_handoff: [
    'accepted',
    'closed',
    'created',
    'member_reply_submitted',
    'public_response_acknowledged',
    'public_response_updated',
    'reassigned',
  ],
  user: ['agent_updated', 'settings_updated'],
  webhook: ['duplicate', 'failed', 'processed', 'received', 'retry_deferred', 'retry_received'],
} as const;

const standaloneAuditActions = [
  'acknowledge_sla',
  'AGENT_LEAD_DUPLICATE_RESOLVED',
  'AGENT_LEAD_POSSIBLE_DUPLICATE',
  'assign_owner',
  'crm_lead_branch_backfill_missing_branch',
  'crm_lead_branch_backfilled',
  'office_agent_contact_outcome_recorded',
  'office_agent_contact_requested',
  'PADDLE_LEAD_CONVERSION_EMAIL_CONFLICT',
  'send_reminder',
  'unassign_owner',
  'VERIFY_PAYMENT_NEEDS_INFO',
] as const;

const auditActionCatalogCodes = [
  ...standaloneAuditActions,
  ...Object.entries(auditActionsByDomain).flatMap(([domain, actions]) =>
    actions.map(action => `${domain}.${action}`)
  ),
];

export const auditCodeKeys = {
  action: {
    ...Object.fromEntries(
      auditActionCatalogCodes.map(
        code => [code, `admin.auditLog.actions.${code.toLowerCase().replaceAll('.', '_')}`] as const
      )
    ),
    'branch.created': 'admin.branches.create_success',
    'claim.status_changed': 'admin.failedDeliveries.kinds.claim_status_changed',
    'claim.submitted': 'admin.failedDeliveries.kinds.claim_submitted',
    'claim_information_request.evidence_acknowledged':
      'claims.informationRequests.progress.acknowledged',
    'claim_information_request.evidence_submitted': 'claims.informationRequests.progress.submitted',
    'free_start_draft.updated': 'claims.edit.updated',
    'lead.cash_attempt_created': 'admin.leads.events.created',
    MEMBER_ACTIVATION_INVITE_RESENT: 'admin.leads.toasts.resend_invite_success',
    'notification.delivery_redriven': 'admin.failedDeliveries.redrive_sent',
    PAYMENT_RESUBMITTED: 'admin.leads.events.resubmitted',
    'subscription.past_due': 'admin.member_profile.provider_status.past_due',
    'user.role_granted': 'admin.users_page.roles_panel.toasts.role_granted',
    'user.role_revoked': 'admin.users_page.roles_panel.toasts.role_revoked',
    'user.tenant_classification_confirmed':
      'admin.member_profile.tenant_resolution.confirmed_success',
    'user.tenant_reassigned': 'admin.member_profile.tenant_resolution.reassigned_success',
    VERIFY_PAYMENT_APPROVE: 'admin.leads.toasts.approve_success',
    VERIFY_PAYMENT_REJECT: 'admin.leads.toasts.reject_success',
  },
  entityType: {
    auth: 'admin.auditLog.records.auth',
    branch: 'admin.auditLog.columns.branch',
    case_access_week: 'admin.auditLog.records.case_access_week',
    claim: 'admin.failedDeliveries.columns.claim',
    claim_authority: 'admin.auditLog.records.claim_authority',
    claim_correspondence: 'admin.auditLog.records.claim_correspondence',
    claim_correspondence_observation: 'admin.auditLog.records.claim_correspondence_observation',
    claim_document: 'admin.auditLog.records.claim_document',
    claim_information_request: 'admin.auditLog.records.claim_information_request',
    commission: 'admin.auditLog.records.commission',
    crm_lead: 'admin.auditLog.records.crm_lead',
    crm_task: 'agent-crm.crm.taskQueue.labels.manual',
    document: 'claims.memberCase.upload.document',
    exchange_rate_verification_limit: 'admin.auditLog.records.exchange_rate_verification_limit',
    free_start_draft: 'claims.status.draft',
    invoice: 'admin.auditLog.records.invoice',
    lead_duplicate_referral: 'admin.auditLog.records.lead_duplicate_referral',
    lead_payment_attempt: 'admin.auditLog.records.payment_attempt',
    legal_acceptance: 'admin.auditLog.records.legal_acceptance',
    member: 'common.roles.member',
    member_lead: 'admin.auditLog.records.member_lead',
    member_note: 'admin.auditLog.records.member_note',
    membership_bank_statement_item: 'admin.auditLog.records.membership_bank_statement_item',
    membership_import_list: 'admin.auditLog.records.membership_import_list',
    membership_office_cash: 'admin.auditLog.records.membership_office_cash',
    membership_payment: 'admin.auditLog.records.membership_payment',
    membership_sale: 'admin.auditLog.records.membership_sale',
    notification_delivery: 'admin.auditLog.records.notification_delivery',
    office_agent_contact_request: 'admin.auditLog.records.office_agent_contact_request',
    office_registration: 'admin.auditLog.records.office_registration',
    payment_attempt: 'admin.auditLog.records.payment_attempt',
    pilot_switch: 'admin.auditLog.records.pilot_switch',
    policy_document: 'admin.auditLog.records.policy_document',
    push_subscription: 'admin.auditLog.records.push_subscription',
    referral_reward: 'admin.auditLog.records.referral_reward',
    referral_settings: 'admin.auditLog.records.referral_settings',
    server_action: 'admin.auditLog.records.server_action',
    settings: 'nav.settings',
    sponsor: 'admin.auditLog.records.sponsor',
    sponsor_handover_intent: 'admin.auditLog.records.sponsor_handover_intent',
    sponsor_mail: 'admin.auditLog.records.sponsor_mail',
    sponsor_revision: 'admin.auditLog.records.sponsor_revision',
    sponsor_roster_entry: 'admin.auditLog.records.sponsor_roster_entry',
    sponsor_term: 'admin.auditLog.records.sponsor_term',
    subscription: 'admin.member_profile.source.subscription',
    support_handoff: 'admin.auditLog.records.support_handoff',
    tenant: 'admin.auditLog.records.tenant',
    transaction: 'admin.auditLog.records.transaction',
    user: 'admin.auditLog.records.user',
    user_settings: 'admin.auditLog.records.user_settings',
    webhook_event: 'admin.auditLog.records.webhook_event',
  },
  actorRole: {
    admin: 'common.roles.admin',
    agent: 'common.roles.agent',
    auditor: 'common.roles.auditor',
    branch_manager: 'common.roles.branch_manager',
    global_support: 'common.roles.global_support',
    member: 'common.roles.member',
    release_owner: 'admin.auditLog.roles.release_owner',
    staff: 'common.roles.staff',
    super_admin: 'common.roles.super_admin',
    system: 'admin.auditLog.system_actor',
    tenant_admin: 'common.roles.tenant_admin',
    user: 'common.roles.user',
  },
} as const;

export const otherAuditActionKey = 'admin.auditLog.other_action';

type AuditCodeField = keyof typeof auditCodeKeys;

export function auditCodeKey(field: AuditCodeField, code: string) {
  const keys: Readonly<Record<string, string>> = auditCodeKeys[field];
  return Object.hasOwn(keys, code) ? keys[code] : undefined;
}

export function AuditCodeLabel({
  field,
  code,
  translate,
}: Readonly<{
  field: AuditCodeField;
  code: string;
  translate: AuditCodeTranslator;
}>) {
  const key = auditCodeKey(field, code);
  if (key) return translate(key);

  return (
    <>
      {translate(otherAuditActionKey)}{' '}
      <code className="break-all text-xs text-muted-foreground">{code}</code>
    </>
  );
}
