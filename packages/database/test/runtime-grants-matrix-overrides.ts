import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Data } from './runtime-grants-matrix.catalog';
import type { Fixture, FixtureContext } from './runtime-grants-matrix-fixture';
import { caseOverrides } from './runtime-grants-matrix-cases';
import { rateAndSaleOverrides } from './runtime-grants-matrix-rates';

export type Override = (
  context: FixtureContext
) => void | Partial<Fixture> | Promise<void | Partial<Fixture>>;

export const fixtureOverrides: Record<string, Override> = {
  ...caseOverrides,
  ...rateAndSaleOverrides,
  async billing_invoices({ scope, parent, values }) {
    const event = await parent('webhook_events', {
      provider: 'paddle',
      processing_scope_key: `tenant:${scope.tenant}`,
      provider_transaction_id: randomUUID(),
    });
    Object.assign(values, {
      billing_entity: 'mk',
      webhook_event_id: event.id,
      provider_transaction_id: event.provider_transaction_id,
    });
    return { insertDenial: { code: 'P0001', message: /references missing webhook event/u } };
  },
  async billing_ledger_entries({ parent, values }) {
    const invoice = await parent('billing_invoices');
    Object.assign(values, {
      invoice_id: invoice.id,
      billing_entity: invoice.billing_entity,
      provider_transaction_id: invoice.provider_transaction_id,
      webhook_event_id: invoice.webhook_event_id,
      entry_type: 'charge',
    });
    return { insertDenial: { code: 'P0001', message: /references missing invoice/u } };
  },
  async documents({ parent, values }) {
    Object.assign(values, { entity_type: 'claim', entity_id: (await parent('claim')).id });
  },
  crm_activities: ({ values }) => {
    values.type = 'note';
  },
  async crm_deal_stage_history({ parent, values }) {
    const stage = await parent('crm_pipeline_stages');
    const deal = await parent('crm_deals', { pipeline_id: stage.pipeline_id });
    Object.assign(values, {
      deal_id: deal.id,
      pipeline_id: stage.pipeline_id,
      to_stage_id: stage.id,
      kind: 'created',
    });
  },
  crm_lead_stage_history: ({ values }) => {
    values.to_stage = 'new';
  },
  crm_leads: ({ values }) => {
    values.stage = 'new';
  },
  crm_pipeline_stages: ({ values }) => {
    values.probability = 50;
  },
  crm_routing_assignments_audit: ({ values }) => {
    Object.assign(values, { strategy: 'round_robin', reason_code: 'rule_match' });
  },
  crm_routing_rules: ({ values }) => {
    Object.assign(values, { strategy: 'round_robin', agent_pool: [] });
  },
  crm_task_history: ({ values }) => {
    Object.assign(values, {
      event: 'created',
      to_status: 'pending',
      reason_code: 'manual',
      actor_role: 'staff',
    });
  },
  async crm_tasks({ parent, values }) {
    const lead = await parent('crm_leads');
    Object.assign(values, {
      subject_kind: 'lead',
      subject_id: lead.id,
      assigned_kind: 'unassigned',
      status: 'pending',
      priority: 'normal',
      created_by_role: 'staff',
      create_reason_code: 'manual',
    });
  },
  async free_start_drafts({ parent, values }) {
    const { id } = await parent('user', { role: 'member' });
    assert.ok(typeof id === 'string', 'member fixture must have a text user ID');
    Object.assign(values, {
      owner_user_id: id,
      category: 'vehicle',
      resume_step: 'category',
    });
    return { actor: { id, role: 'member' } };
  },
  async legal_acceptances({ tx, parent, values }) {
    const { id } = await parent('user', { role: 'member' });
    assert.ok(typeof id === 'string', 'member fixture must have a text user ID');
    const [version] = await tx<{ version: string; digest: string }[]>`
      select version, text_sha256 as digest from legal_document_versions
      where kind = 'terms' and locale = 'en' and review_status = 'approved'
      order by version limit 1`;
    Object.assign(values, {
      subject_user_id: id,
      document_kind: 'terms',
      document_version: version.version,
      locale: 'en',
      text_sha256: version.digest,
      source_surface: 'member_activation',
    });
    return { actor: { id, role: 'member' } };
  },
  member_leads: ({ values }) => {
    Object.assign(values, {
      consent_notice_version: 'fixture-v1',
      capture_channel: 'public_form',
      consent_captured_at: '2024-01-01T12:00:00',
    });
    if (values.lead_kind === 'company') values.company_name = 'Fixture company';
  },
  async member_referral_rewards({ parent, values }) {
    const referral = await parent('referrals');
    const subscription = await parent('subscriptions', { user_id: referral.referred_id });
    Object.assign(values, {
      referral_id: referral.id,
      subscription_id: subscription.id,
      referrer_member_id: referral.referrer_id,
      referred_member_id: referral.referred_id,
      qualifying_event_type: 'first_paid_membership',
    });
  },
  member_referral_settings: ({ values }) => {
    Object.assign(values, { fixed_reward_cents: 100, referred_member_fixed_reward_cents: 100 });
  },
  async notification_deliveries({ parent, values }) {
    const claim = await parent('claim');
    Object.assign(values, {
      kind: 'claim_submitted',
      channel: 'email',
      claim_id: claim.id,
      recipient_user_id: claim.userId,
    });
  },
  async notification_preview_restrictions({ parent, values }) {
    values.notification_id = (await parent('notifications')).id;
  },
  async nps_survey_responses({ parent, values }) {
    const token = await parent('nps_survey_tokens');
    Object.assign(values, { token_id: token.id, user_id: token.user_id, score: 8 });
  },
  async sponsor_handover_cancel_attempts({ parent, values }) {
    const entry = await parent('sponsor_roster_entries');
    const term = await parent('sponsor_terms', { id: entry.term_id }, true);
    Object.assign(values, {
      authorizing_entry_id: entry.id,
      authorizing_term_id: term.id,
      attempt_no: 1,
      authorizing_term_start: term.term_start,
      authorizing_end: term.term_end,
      boundary_at: term.term_start,
    });
  },
  async sponsor_handover_intents({ parent, values }) {
    const subscription = await parent('subscriptions', { provider_subscription_id: randomUUID() });
    Object.assign(values, {
      subscription_id: subscription.id,
      user_id: subscription.user_id,
      provider_subscription_id: subscription.provider_subscription_id,
    });
  },
  async sponsor_mail_outbox({ parent, values }) {
    values.roster_entry_id = (await parent('sponsor_roster_entries')).id;
    values.kind = 'sponsor_notice';
  },
  sponsor_revision_decisions: ({ values }) => {
    values.decision = 'approved';
  },
  sponsor_term_revisions: ({ values }) => {
    Object.assign(values, { revision: 1, seat_count: 2, currency: 'EUR' });
  },
  async sponsor_terms({ parent, values }) {
    const plan = await parent('membership_plans');
    Object.assign(values, {
      plan_key: plan.id,
      plan_id: plan.tier,
      term_start: '2040-01-01T00:00:00Z',
      term_end: '2041-01-01T00:00:00Z',
    });
  },
  async sponsors({ parent, values }) {
    const lead = await parent('member_leads', { lead_kind: 'company' });
    Object.assign(values, {
      source_lead_id: lead.id,
      branch_id: lead.branch_id,
      billing_contact_email: `${randomUUID()}@example.test`,
    });
  },
  subscriptions: ({ values }) => {
    values.plan_id = 'standard';
  },
  async support_handoff_first_responses({ parent, values }) {
    values.handoff_id = (await parent('support_handoffs')).id;
  },
  user_locale_preferences: async ({ parent, values }) => {
    Object.assign(values, { user_id: (await parent('user')).id, locale: 'en' });
  },
};

export function pick(values: Data, columns: string[]): Data {
  return Object.fromEntries(columns.map(column => [column, values[column]]));
}
