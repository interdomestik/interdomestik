import assert from 'node:assert/strict';
import { privacyLookup, privacyOwner } from '../src/release-privacy-owner-pins';
import { compareCodeUnits, type RuntimeAcl } from './runtime-grants.manifest';

function sortAclItems(acl: string | null) {
  if (acl === null) return null;
  assert.match(acl, /^\{.*\}$/su);
  const body = acl.slice(1, -1);
  // A quoted PostgreSQL array element may itself contain commas or escaped quotes.
  const items = body.match(/"(?:[^"\\]|\\.)*"|[^",]+/gsu) ?? [];
  assert.equal(items.join(','), body);
  return `{${items.sort(compareCodeUnits).join(',')}}`;
}

export function sortColumnAcls<Row extends Pick<RuntimeAcl['relations'][number], 'columns'>>(
  row: Row
) {
  return {
    ...row,
    columns: row.columns.map(column => ({ ...column, acl: sortAclItems(column.acl) })),
  };
}

// The owner and lookup columns approved in 0131 on the relations retained from 0115.
const ownerColumns: Readonly<Record<string, readonly string[]>> = {
  claim_authorities: [
    'claim_id',
    'evidence_document_id',
    'id',
    'jurisdiction_attested_by_user_id',
    'recorded_by_staff_id',
    'revoked_by_user_id',
    'tenant_id',
  ],
  claim_case_fields: ['claim_id', 'tenant_id', 'updated_by_staff_id'],
  claim_correspondence: [
    'claim_id',
    'id',
    'in_reply_to_id',
    'recorded_by_staff_id',
    'recovery_authority_id',
    'representation_authority_id',
    'sharing_attested_by_user_id',
    'sharing_authority_id',
    'tenant_id',
  ],
  claim_correspondence_documents: [
    'claim_document_id',
    'claim_id',
    'correspondence_id',
    'tenant_id',
  ],
  claim_correspondence_received_documents: ['claim_document_id', 'correspondence_id', 'tenant_id'],
  claim_correspondence_received_seals: ['claim_id', 'correspondence_id', 'tenant_id'],
  claim_inbound_pilot_cases: ['claim_id', 'tenant_id'],
  claim_response_requests: [
    'answer_message_id',
    'answered_by',
    'claim_id',
    'id',
    'source_message_id',
    'tenant_id',
  ],
  legal_acceptances: ['id', 'subject_user_id', 'tenant_id'],
  membership_ledger_entries: ['id', 'sale_id', 'tenant_id'],
  membership_sales: [
    'agent_id',
    'id',
    'lead_id',
    'member_user_id',
    'sold_by',
    'tenant_id',
    'voided_by',
  ],
  notification_deliveries: [
    'claim_id',
    'id',
    'recipient_user_id',
    'subject_message_id',
    'tenant_id',
  ],
  notification_preview_restrictions: ['notification_id', 'tenant_id'],
  sponsor_handover_cancel_attempts: ['id', 'intent_id', 'tenant_id'],
  sponsor_handover_charges: ['id', 'intent_id', 'tenant_id'],
  sponsor_handover_intents: ['id', 'subscription_id', 'tenant_id'],
  sponsor_mail_outbox: ['handover_intent_id', 'id', 'roster_entry_id', 'tenant_id', 'user_id'],
  sponsor_roster_entries: [
    'added_at',
    'added_by',
    'email_normalized',
    'first_name',
    'handover_intent_id',
    'id',
    'last_name',
    'tenant_id',
    'user_id',
  ],
  sponsors: ['created_by', 'id', 'source_lead_id', 'tenant_id'],
  support_handoff_first_responses: ['handoff_id', 'tenant_id'],
  user_locale_preferences: ['tenant_id', 'user_id'],
};
const lookupColumns: Readonly<Record<string, readonly string[]>> = {
  claim_authorities: ['id', 'tenant_id', 'evidence_file_path'],
  claim_correspondence_documents: [
    'tenant_id',
    'correspondence_id',
    'claim_document_id',
    'document_file_path',
  ],
  claim_correspondence_received_documents: ['tenant_id', 'correspondence_id', 'claim_document_id'],
};

export function withPrivacyColumnReads(row: Omit<RuntimeAcl['relations'][number], 'triggers'>) {
  return {
    ...row,
    columns: row.columns.map(column => {
      const added = [];
      if (ownerColumns[row.relation]?.includes(column.name))
        added.push(`${privacyOwner}=r/${row.owner}`);
      if (lookupColumns[row.relation]?.includes(column.name))
        added.push(`${privacyLookup}=r/${row.owner}`);
      if (added.length === 0) return column;
      const previous = column.acl?.slice(1, -1);
      return { ...column, acl: sortAclItems(`{${previous ? [previous, ...added] : added}}`) };
    }),
  };
}
