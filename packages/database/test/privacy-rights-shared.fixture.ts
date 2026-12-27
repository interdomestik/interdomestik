// Rows of two persons, and the rows of one account that need the case or the sales contact first.
import type postgres from 'postgres';
import {
  agent,
  branch,
  neighbour,
  otherTenant,
  staff,
  subject,
  tenant,
  type Person,
  type Row,
} from './privacy-rights-persons.fixture';

/** Id prefix of seeded rows that carry subject values and belong to somebody else. */
export const sharedPrefix = 'privacy-test-shared-';
/** The subject's own entry on the neighbour's membership. */
export const ownEntryElsewhere = 'privacy-test-own-entry';

const pipeline = 'privacy-test-pipeline';
const stage = 'privacy-test-stage';
const now = new Date().toISOString();

export const salesPipeline: [string, Row][] = [
  ['crm_pipelines', { id: pipeline, tenant_id: tenant, name: 'Synthetic' }],
  [
    'crm_pipeline_stages',
    { id: stage, tenant_id: tenant, pipeline_id: pipeline, name: 'New', order: 1, probability: 10 },
  ],
];

/** The metadata that the member's own deletion request stores (data-deletion/_core.ts). */
export const deletionRequest = (person: Person) => ({
  reason: `Please erase ${person.email}`,
  source: 'self-service-api',
  ipAddress: '192.0.2.77',
  userAgent: 'Synthetic browser of the request',
  requestedAt: now,
  status: 'pending',
});

const eventRows = (id: string, subjectType: string, subjectId: string): [string, Row][] => [
  [
    'domain_events',
    {
      id: `${id}-event`,
      tenant_id: tenant,
      actor_id: staff,
      actor_role: 'staff',
      entity_type: subjectType,
      entity_id: subjectId,
      event_name: 'synthetic.event',
      event_version: 1,
      aggregate_version: 1,
      correlation_id: id,
      payload: '{}',
      created_at: now,
    },
  ],
  [
    'event_pii_references',
    {
      id: `${id}-reference`,
      tenant_id: tenant,
      event_id: `${id}-event`,
      subject_type: subjectType,
      subject_id: subjectId,
      reference_kind: 'synthetic',
      encrypted_payload: 'synthetic',
      created_at: now,
    },
  ],
  [
    'event_pii_keys',
    {
      id: `${id}-key`,
      tenant_id: tenant,
      reference_id: `${id}-reference`,
      key_ciphertext: 'synthetic key',
      key_version: 1,
      created_at: now,
    },
  ],
];

export function accountRows(admin: Pick<postgres.Sql, 'json'>, person: Person): [string, Row][] {
  const id = (part: string) => `${person.user}-${part}`;
  const text = `${person.name} wrote this`;
  const listed = { tenant_id: tenant, file_name: `${person.name} paid.pdf`, description: text };
  const file = { mime_type: 'application/pdf', file_size: 10, uploaded_by: person.user };
  const folder = `pii/tenants/${tenant}`;
  return [
    [
      'documents',
      {
        ...listed,
        ...file,
        id: id('policy-document'),
        entity_type: 'policy',
        entity_id: id('policy'),
        storage_path: `${folder}/policies/${person.user}/a.pdf`,
      },
    ],
    [
      'documents',
      {
        ...listed,
        ...file,
        id: id('payment-proof'),
        entity_type: 'payment_attempt',
        entity_id: id('cash'),
        storage_path: `${folder}/claims/${person.user}/proof.pdf`,
      },
    ],
    [
      'notification_deliveries',
      {
        id: id('delivery'),
        tenant_id: tenant,
        idempotency_key: id('delivery'),
        kind: 'claim_status_changed',
        channel: 'email',
        recipient_user_id: person.user,
        claim_id: person.case,
        facts: admin.json({}),
        state: 'failed',
        attempts: 1,
        terminal_at: now,
        last_error_code: 'smtp_rejected',
        last_error_detail: `${person.email} was refused`,
      },
    ],
    [
      'crm_deals',
      {
        id: id('deal'),
        tenant_id: tenant,
        lead_id: id('crm'),
        agent_id: agent,
        pipeline_id: pipeline,
        current_stage_id: stage,
        stage: 'new',
      },
    ],
    [
      'crm_deal_stage_history',
      {
        id: id('deal-stage'),
        tenant_id: tenant,
        deal_id: id('deal'),
        pipeline_id: pipeline,
        to_stage_id: stage,
        kind: 'created',
        actor_id: agent,
        reason: text,
        occurred_at: now,
      },
    ],
    [
      'audit_log',
      {
        id: id('deletion-request'),
        tenant_id: tenant,
        actor_id: person.user,
        actor_role: 'member',
        action: 'privacy.data_deletion_requested',
        entity_type: 'user',
        entity_id: person.user,
        metadata: JSON.stringify(deletionRequest(person)),
        created_at: now,
      },
    ],
    ...eventRows(person.user, 'user', person.user),
  ];
}

const [firstName, lastName] = neighbour.name.split(' ');

export const sharedRows: [string, Row][] = [
  // The neighbour's converted lead still has the address that the subject uses today.
  [
    'member_leads',
    {
      id: `${sharedPrefix}lead`,
      tenant_id: tenant,
      branch_id: branch,
      agent_id: agent,
      first_name: firstName,
      last_name: lastName,
      email: subject.email,
      phone: neighbour.phone,
      company_name: 'Synthetic company of the neighbour',
      notes: 'Synthetic note',
      status: 'converted',
      converted_user_id: neighbour.user,
      consent_notice_version: 'v1',
      consent_captured_at: now,
      capture_channel: 'public_form',
      updated_at: now,
    },
  ],
  [
    'membership_family_members',
    {
      id: `${sharedPrefix}family`,
      tenant_id: tenant,
      subscription_id: `${subject.user}-sub`,
      user_id: neighbour.user,
      name: neighbour.name,
      relationship: 'spouse',
    },
  ],
  [
    'membership_family_members',
    {
      id: ownEntryElsewhere,
      tenant_id: tenant,
      subscription_id: `${neighbour.user}-sub`,
      user_id: subject.user,
      name: subject.name,
      relationship: 'spouse',
    },
  ],
  // Another entity keeps a payment that points to the subject's lead, and the file that proves it.
  [
    'lead_payment_attempts',
    {
      id: `${sharedPrefix}payment`,
      tenant_id: otherTenant,
      lead_id: `${subject.user}-lead`,
      method: 'cash',
      status: 'succeeded',
      amount: 100,
      verification_note: `${sharedPrefix}note about ${subject.name}`,
      updated_at: now,
    },
  ],
  [
    'documents',
    {
      id: `${sharedPrefix}proof`,
      tenant_id: otherTenant,
      entity_type: 'payment_attempt',
      entity_id: `${sharedPrefix}payment`,
      file_name: `${subject.name} paid there.pdf`,
      mime_type: 'application/pdf',
      file_size: 10,
      storage_path: `pii/tenants/${otherTenant}/claims/${sharedPrefix}payment/proof.pdf`,
      uploaded_by: staff,
    },
  ],
  // A case with the same id as the account.
  ...eventRows(`${sharedPrefix}${subject.user}`, 'claim', subject.user),
];

const listEntry = (
  id: string,
  person: Person,
  email: string,
  account: string | null = person.user
): [string, Row] => {
  const [first, last] = person.name.split(' ');
  return [
    'sponsor_roster_entries',
    {
      id,
      tenant_id: tenant,
      term_id: `${id}-term`,
      first_name: first,
      last_name: last,
      email_normalized: email,
      email_hmac: `${id}-hmac`,
      optout_token_hash: `${id}-hash`,
      user_id: account,
      added_by: staff,
      outcome: 'seated',
    },
  ];
};
export const companyListRows = [
  listEntry(`${subject.user}-listed`, subject, subject.email),
  listEntry(`${subject.user}-by-mail`, subject, subject.email.toUpperCase(), null),
  listEntry(`${neighbour.user}-listed`, neighbour, neighbour.email),
  listEntry(`${sharedPrefix}listed`, neighbour, subject.email),
];
