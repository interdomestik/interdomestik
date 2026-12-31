import { privacyOwner } from '../src/release-privacy-owner-pins';
import { sortColumnAcls, type withPrivacyColumnReads } from './runtime-grants-privacy-acl.fixture';

export const retained = new Set([
  'claim_authorities',
  'claim_case_fields',
  'claim_correspondence',
  'claim_correspondence_documents',
  'claim_correspondence_received_documents',
  'claim_correspondence_received_seals',
  'claim_inbound_pilot_cases',
  'claim_inbound_upload_decisions',
  'claim_inbound_object_verifications',
  'claim_response_requests',
  'exchange_rate_books',
  'exchange_rate_check_events',
  'exchange_rate_check_windows',
  'exchange_rate_verification_limits',
  'exchange_rate_verifications',
  'exchange_rates',
  'legal_acceptances',
  'legal_document_versions',
  'membership_ledger_entries',
  'membership_plan_versions',
  'membership_sale_channels',
  'membership_sale_claims',
  'membership_sale_kinds',
  'membership_sales',
  'notification_deliveries',
  'notification_preview_restrictions',
  'sponsor_handover_cancel_attempts',
  'sponsor_handover_charges',
  'sponsor_handover_intents',
  'sponsor_mail_outbox',
  'sponsor_revision_decisions',
  'sponsor_roster_entries',
  'sponsor_term_revisions',
  'sponsor_terms',
  'sponsors',
  'support_handoff_first_responses',
  'user_locale_preferences',
]);

// 0134's approved product matrix on the 0115 retained relations. PostgreSQL needs
// UPDATE on the first key column for a row lock; the migration's policies deny writes.
const privacyCopyGrants: Partial<Record<string, { select: readonly string[]; lock: string }>> = {
  claim_authorities: {
    select: ['expires_at', 'granted_at', 'kind', 'purpose', 'revoked_at', 'scope'],
    lock: 'id',
  },
  claim_case_fields: {
    select: [
      'case_follow_up_at',
      'coverage_verification_status',
      'insurance_proof_reference',
      'other_vehicle_country_code',
      'outside_handling_party',
    ],
    lock: 'tenant_id',
  },
  claim_correspondence: {
    select: ['body', 'channel', 'direction', 'occurred_at', 'party_organisation'],
    lock: 'id',
  },
  legal_acceptances: {
    select: ['accepted_at', 'document_kind', 'document_version', 'locale'],
    lock: 'id',
  },
  membership_sales: {
    select: [
      'amount_mkd_minor',
      'channel',
      'due_on',
      'kind',
      'plan_members_included',
      'plan_tier',
      'price_currency',
      'price_minor',
      'sold_at',
      'sold_on',
      'voided_at',
    ],
    lock: 'id',
  },
  notification_deliveries: { select: ['channel', 'kind', 'sent_at', 'state'], lock: 'id' },
  sponsor_roster_entries: { select: ['left_company_at', 'opted_out_at'], lock: 'id' },
  user_locale_preferences: { select: ['locale'], lock: 'tenant_id' },
};

export function withPrivacyCopyColumnGrants(row: ReturnType<typeof withPrivacyColumnReads>) {
  const grant = privacyCopyGrants[row.relation];
  if (!grant) return row;
  const ownerRead = `${privacyOwner}=r/${row.owner}`;
  return sortColumnAcls({
    ...row,
    columns: row.columns.map(column => {
      const canLock = column.name === grant.lock;
      const canRead = grant.select.includes(column.name);
      if (!canLock && !canRead) return column;

      const previous = column.acl?.slice(1, -1);
      if (previous?.includes(ownerRead)) {
        const rights = canLock
          ? previous.replace(ownerRead, `${privacyOwner}=rw/${row.owner}`)
          : previous;
        return { ...column, acl: `{${rights}}` };
      }
      const added = `${privacyOwner}=${canRead ? 'r' : ''}${canLock ? 'w' : ''}/${row.owner}`;
      return { ...column, acl: `{${[previous, added].filter(Boolean).join(',')}}` };
    }),
  });
}
