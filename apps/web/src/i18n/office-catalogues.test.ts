import { describe, expect, it } from 'vitest';
import { LOCALES } from './locales';
import { keysUnder, missingOfficeTranslations } from './office-catalogues.test-support';

const officeCatalogueKeys = {
  'agent-claims.json': [
    'agent-claims.claims.claims_queue',
    'agent-claims.claims.staff_actions.assignment.title',
    ...keysUnder(
      'agent-claims.claims.details',
      'name',
      'sla_status_label',
      'staff_agent.section_title',
      'staff_claim.section_title',
      'staff_claim.status',
      'staff_claim.submitted',
      'staff_claim.updated',
      'staff_matter_allowance.plan_allowance',
      'staff_matter_allowance.remaining_this_year',
      'staff_matter_allowance.section_title',
      'staff_matter_allowance.used_this_year',
      'staff_member.membership_number',
      'staff_member.section_title',
      'workspace.context',
      'workspace.handling',
      'workspace.requests'
    ),
    ...keysUnder(
      'agent-claims.claims.staff_queue',
      'assignment_state.unassigned',
      'clear_filters',
      'empty_default',
      'empty_filtered',
      'table.next_step'
    ),
  ],
  'agent-commissions.json': ['agent.commissions.description'],
  'agent-crm.json': [
    ...keysUnder(
      'agent-crm.crm',
      'taskQueue.completed.empty',
      'taskQueue.count',
      'taskQueue.countLabel',
      'taskQueue.description',
      'taskQueue.dueBucket.due_today',
      'taskQueue.dueBucket.overdue',
      'taskQueue.dueBucket.undated',
      'taskQueue.dueBucket.upcoming',
      'taskQueue.dueWithDate',
      'taskQueue.empty',
      'taskQueue.labels.assistance_review',
      'taskQueue.labels.data_quality',
      'taskQueue.labels.follow_up',
      'taskQueue.labels.manual',
      'taskQueue.labels.support_handoff',
      'taskQueue.openLead',
      'taskQueue.priority.high',
      'taskQueue.priority.low',
      'taskQueue.priority.normal',
      'taskQueue.priority.urgent',
      'taskQueue.status.completed',
      'taskQueue.status.in_progress',
      'taskQueue.status.pending',
      'taskQueue.title',
      'taskQueue.unknownLead'
    ),
  ],
  'agent-members.json': [
    ...keysUnder(
      'agent-members.members.cockpit',
      'description',
      'my_members_cta',
      'support_link',
      'title'
    ),
    ...keysUnder(
      'agent-members.members.list',
      'memberNumber',
      'view',
      'viewMember',
      'viewMemberNumber'
    ),
    'agent-members.members.page.title',
    ...keysUnder('agent-members.members.panel', 'empty', 'view_all'),
    ...keysUnder(
      'agent-members.members.profile',
      'actions.back',
      'labels.status',
      'labels.unknown',
      'status.active',
      'status.canceled',
      'status.none',
      'status.past_due',
      'status.paused'
    ),
    ...keysUnder(
      'agent-members.members.table',
      'headers.actions',
      'headers.period_end',
      'headers.plan',
      'headers.source',
      'headers.status',
      'headers.user',
      'no_users',
      'source.none',
      'source.sponsor',
      'source.subscription',
      'view_profile'
    ),
  ],
  'agent-toolkit.json': [
    'agent-toolkit.campaign.title',
    'agent-toolkit.coming_soon',
    'agent-toolkit.guides.title',
  ],
  'agent.json': [
    'agent.activity_dialog.close',
    'agent.commissions.noCommissions',
    'agent.commissions.noCommissionsHint',
    'agent.commissions.recentCommissions',
    'agent.commissions.summary',
    'agent.commissions.summaryReadFailed',
    'agent.commissions.title',
    'agent.crm',
    'agent.dashboardV2.viewAllClients',
    'agent.followUps.empty',
    'agent.leads_pro.details',
    'agent.leads_pro.title',
    'agent.members',
    'agent.pipeline.contacted',
    'agent.pipeline.new_leads',
    'agent.pipeline.won',
    'agent.title',
    'agent.workspace.contactRequests.title',
    'agent.workspace.subtitle',
    'agent.workspace.switch_to_lite',
    'agent.workspace.title',
    ...keysUnder('agent.commissions.status', 'approved', 'paid', 'pending', 'void'),
    ...keysUnder('agent.commissions.types', 'b2b', 'new_membership', 'renewal', 'upgrade'),
    ...keysUnder(
      'agent.leads_pro.create',
      'description',
      'errors.duplicate',
      'errors.generic',
      'errors.unconfirmed',
      'fields.notes',
      'fields.teamSize',
      'fields.teamSizePlaceholder',
      'notice.body',
      'submit',
      'submitting',
      'success'
    ),
    ...keysUnder(
      'agent.workspace.cards',
      'leads.action_text',
      'leads.description',
      'leads.title',
      'reports.description'
    ),
  ],
  'claims.json': [
    ...keysUnder(
      'claims.informationRequests',
      'nextActor.assignedStaff',
      'nextActor.member',
      'nextActor.none',
      'nextActorLabel'
    ),
    ...keysUnder(
      'claims.stage',
      'court',
      'draft',
      'evaluation',
      'negotiation',
      'rejected',
      'resolved',
      'submitted',
      'submitted_to_airline',
      'verification'
    ),
  ],
  'common.json': [
    'common.cancel',
    'common.interface.searchMembers',
    'common.loading',
    'common.none',
    'common.search',
    'common.tryAgain',
    ...keysUnder(
      'common.officeList',
      'empty',
      'filteredEmpty',
      'readFailed',
      'retry',
      'staleAfterReadFailure'
    ),
  ],
  'nav.json': ['nav.home', 'nav.language', 'nav.menu', 'nav.toggleSidebar'],
  'settings.json': [
    'settings.description',
    'settings.language.sectionTitle',
    'settings.profile.sectionTitle',
    'settings.security.sectionTitle',
    'settings.title',
  ],
  'sponsorTasks.json': [
    'sponsorTasks.empty',
    'sponsorTasks.title',
    ...keysUnder('sponsorTasks.errors', 'conflict', 'error', 'forbidden', 'invalid', 'not_found'),
  ],
  'sponsors.json': [
    'sponsors.backToSponsors',
    'sponsors.emptyRoster',
    'sponsors.emptySponsors',
    'sponsors.emptyTerms',
    'sponsors.errors.unavailable',
    'sponsors.noLeads',
    'sponsors.retry',
    'sponsors.title',
    ...keysUnder('sponsors.statuses', 'awaiting_employee', 'left_programme', 'registered'),
  ],
  'staff-crm.json': [
    'staff-crm.description',
    'staff-crm.funnelMovement.empty',
    'staff-crm.pipelineWorkload.empty',
    'staff-crm.stageVelocity.empty',
    'staff-crm.title',
    ...keysUnder(
      'staff-crm.error',
      'agent',
      'branch',
      'generic',
      'grouping',
      'role',
      'tenant',
      'window'
    ),
  ],
};

describe('office page catalogues', () => {
  it.each(LOCALES)('contains every required office translation in %s', locale => {
    expect(missingOfficeTranslations(locale, officeCatalogueKeys)).toEqual([]);
  });
});
