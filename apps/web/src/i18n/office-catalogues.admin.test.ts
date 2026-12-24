import { describe, expect, it } from 'vitest';
import { LOCALES } from './locales';
import { keysUnder, missingOfficeTranslations } from './office-catalogues.test-support';

const officeCatalogueKeys = {
  'admin-audit-log.json': [
    ...keysUnder('admin.auditLog', 'empty', 'load_error', 'retry', 'subtitle', 'title'),
  ],
  'admin-branches.json': [
    ...keysUnder(
      'admin.branches',
      'back_to_branches',
      'description',
      'health_score',
      'loadError',
      'no_branches',
      'title',
      'view_dashboard_subtitle'
    ),
  ],
  'admin-claims.json': ['admin.claims_page.title'],
  'admin-commissions.json': [
    ...keysUnder(
      'admin.commissions_page',
      'commissions.empty',
      'description',
      'rewards.empty',
      'settings.load_error',
      'commissions.action_unconfirmed',
      'rewards.action_failed',
      'rewards.action_unconfirmed',
      'settings.overtaken',
      'settings.save_failed',
      'settings.save_unconfirmed',
      'title'
    ),
  ],
  'admin-common.json': [
    ...keysUnder('admin.errors', 'branch_dashboard.description', 'branch_dashboard.title'),
    'admin.sidebar.title',
  ],
  'admin-crm.json': [
    ...keysUnder(
      'admin-crm.branchManager',
      'branchPipeline.empty',
      'description',
      'snapshot.empty',
      'snapshot.staleEmpty',
      'sourceBreakdown.empty',
      'title'
    ),
    'admin-crm.branchPipeline.empty',
    'admin-crm.description',
    'admin-crm.sourceBreakdown.empty',
    'admin-crm.title',
    ...keysUnder(
      'admin-crm.error',
      'agent',
      'branch',
      'generic',
      'grouping',
      'role',
      'tenant',
      'window'
    ),
    ...keysUnder('admin-crm.forecastObservability', 'batches.empty', 'coverage.empty', 'empty'),
    ...keysUnder('admin-crm.snapshot', 'empty', 'staleEmpty'),
  ],
  'admin-dashboard.json': [
    ...keysUnder(
      'admin.dashboardOverview',
      'description',
      'empty.noActiveClaims',
      'empty.noBranchAccumulation',
      'kpis.activeClaims',
      'kpis.agents',
      'kpis.members',
      'kpis.updated24h',
      'sections.byBranch',
      'sections.byStage',
      'title'
    ),
  ],
  'admin-failed-deliveries.json': [
    ...keysUnder(
      'admin.failedDeliveries',
      'channels.email',
      'channels.push',
      'columns.claim',
      'empty',
      'end_of_list',
      'kinds.claim_message_to_member',
      'kinds.claim_recovery_decision',
      'kinds.claim_status_changed',
      'kinds.claim_submitted',
      'kinds.staff_claim_submitted',
      'kinds.staff_member_message',
      'load_error',
      'redrive_consequence',
      'redrive_unconfirmed',
      'retry',
      'send_again',
      'sending',
      'subtitle',
      'title'
    ),
  ],
  'admin-leads.json': [
    'admin.analytics.description',
    'admin.analytics.no_data',
    'admin.analytics.title',
    'admin.leads.labels.note',
    'admin.leads.placeholders.needs_info_note',
    'admin.leads.subtitle',
    'admin.leads.title',
    'admin.leads.toasts.unconfirmed',
    ...keysUnder(
      'admin.leads.actions',
      'approve',
      'cancel',
      'details',
      'needs_info',
      'reject',
      'submit'
    ),
    ...keysUnder(
      'admin.leads.dialogs',
      'approve_consequence',
      'needs_info_consequence',
      'needs_info_description',
      'needs_info_title',
      'reject_consequence',
      'reject_description'
    ),
    ...keysUnder(
      'admin.leads.duplicates',
      'description',
      'dismiss',
      'dismiss_consequence',
      'empty',
      'existing_lead',
      'keep_consequence',
      'keep_existing',
      'lead_branch',
      'lead_missing',
      'lead_status',
      'load_error',
      'outcome_dismissed',
      'outcome_kept_existing',
      'referred_at',
      'resolved_by',
      'resolved_empty',
      'retry',
      'state',
      'state_pending',
      'submitted_by',
      'tab',
      'title',
      'toast_unconfirmed'
    ),
  ],
  'admin-settings.json': [
    ...keysUnder(
      'admin.settings_page',
      'description',
      'pilot.unavailable',
      'save_changes',
      'title'
    ),
  ],
  'admin-users.json': [
    'admin.member_profile.actions.back',
    'admin.users_page.title',
    'admin.users_table.assign_agent_for',
    'admin.users_table.no_users',
    'admin.users_table.tenant_classification_pending',
    'admin.users_table.unassigned',
    'admin.users_table.view_profile',
    ...keysUnder(
      'admin.member_profile.labels',
      'account_id',
      'email_verified_no',
      'email_verified_yes',
      'joined',
      'member_id',
      'tenant_review_pending',
      'unknown'
    ),
    ...keysUnder(
      'admin.member_profile.status',
      'active',
      'active_in_grace',
      'canceled',
      'grace_expired',
      'none',
      'operator',
      'registered',
      'scheduled_cancel',
      'trialing'
    ),
    ...keysUnder(
      'admin.users_table.headers',
      'assigned_agent',
      'identity_id',
      'joined',
      'member_id',
      'role',
      'user'
    ),
  ],
};

describe('admin office page catalogues', () => {
  it.each(LOCALES)('contains every required office translation in %s', locale => {
    expect(missingOfficeTranslations(locale, officeCatalogueKeys)).toEqual([]);
  });
});
