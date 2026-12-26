// The rows of a person's closed case and of the time before the membership.
import { randomUUID } from 'node:crypto';

import {
  agent,
  branch,
  staff,
  tenant,
  type Person,
  type Row,
} from './privacy-rights-persons.fixture';

export const citedPath = (person: Person) =>
  `pii/tenants/${tenant}/claims/${person.case}/${person.case}-cited.pdf`;

/** One file that a kept authority cites and that three other rows carry by the same path. */
function citedDocument(person: Person): [string, Row][] {
  const id = `${person.case}-cited`;
  const path = citedPath(person);
  const file = { file_size: 10, uploaded_by: person.user };
  const listed = { ...file, tenant_id: tenant, storage_path: path, mime_type: 'application/pdf' };
  const name = `${person.name} signed.pdf`;
  const ofCase = { tenant_id: tenant, claim_id: person.case };
  return [
    [
      'claim_documents',
      {
        ...ofCase,
        ...file,
        id,
        access_tenant_id: tenant,
        name,
        file_path: path,
        file_type: 'application/pdf',
        bucket: 'claim-evidence',
      },
    ],
    [
      'claim_authorities',
      {
        ...ofCase,
        correlation_id: randomUUID(),
        kind: 'signed_assignment',
        scope: 'recovery',
        evidence_document_id: id,
        evidence_bucket: 'claim-evidence',
        evidence_file_path: path,
        version: 'v1',
        granted_at: '2025-01-01T00:00:00Z',
        recorded_by_staff_id: staff,
      },
    ],
    [
      'documents',
      {
        ...listed,
        id: `${id}-case`,
        entity_type: 'claim',
        entity_id: person.case,
        file_name: name,
      },
    ],
    [
      'documents',
      {
        ...listed,
        id: `${id}-person`,
        entity_type: 'member',
        entity_id: person.user,
        file_name: name,
      },
    ],
  ];
}

/** The rows of the person's closed case, in the order of their references. */
export function caseRows(person: Person): [string, Row][] {
  const id = (part: string) => `${person.case}-${part}`;
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 86_400_000).toISOString();
  const ofCase = { tenant_id: tenant, claim_id: person.case };
  const text = `${person.name} wrote this`;
  return [
    [
      'claim',
      {
        id: person.case,
        tenant_id: tenant,
        access_tenant_id: tenant,
        userId: person.user,
        title: `Damage of ${person.name}`,
        description: text,
        category: 'vehicle',
        companyName: `Insurer named by ${person.name}`,
        case_lifecycle_state: 'resolved',
        recovery_lifecycle_state: 'resolved',
      },
    ],
    [
      'claim_documents',
      {
        ...ofCase,
        id: id('evidence'),
        access_tenant_id: tenant,
        name: `${person.name}-photo.jpg`,
        file_path: `pii/tenants/${tenant}/claims/${person.case}/${id('evidence')}.jpg`,
        file_type: 'image/jpeg',
        file_size: 10,
        uploaded_by: person.user,
      },
    ],
    [
      'claim_transition_evidence',
      {
        ...ofCase,
        id: id('consent'),
        evidence_type: 'service_consent',
        evidence_status: 'signed',
        recorded_by_id: staff,
        source_document_id: id('evidence'),
      },
    ],
    ['claim_messages', { ...ofCase, id: id('message'), sender_id: person.user, content: text }],
    [
      'claim_stage_history',
      { ...ofCase, id: id('stage'), to_status: 'resolved', changed_by_id: staff, note: text },
    ],
    [
      'claim_threads',
      {
        ...ofCase,
        id: id('thread'),
        subject: text,
        external_reference: text,
        insurer_claim_no: text,
        policy_no: text,
        created_by: staff,
      },
    ],
    ['claim_tracking_tokens', { ...ofCase, token_hash: id('tracking'), expires_at: later }],
    [
      'claim_case_fields',
      {
        ...ofCase,
        outside_handling_party: text,
        insurance_proof_reference: text,
        updated_by_staff_id: staff,
      },
    ],
    [
      'claim_information_requests',
      {
        ...ofCase,
        correlation_id: randomUUID(),
        requested_information: text,
        explanation_for_member: text,
        due_at: later,
        responsible_staff_id: staff,
        created_by_staff_id: staff,
        sla_posture: 'incomplete',
      },
    ],
    [
      'claim_escalation_agreements',
      {
        ...ofCase,
        id: id('agreement'),
        accepted_by_id: staff,
        accepted_at: now,
        decision_reason: text,
      },
    ],
    [
      'claim_recovery_no_fee_evidence',
      {
        ...ofCase,
        id: id('no-fee'),
        reason_code: 'no_recovery',
        reason: text,
        documented_by_id: staff,
      },
    ],
    [
      'share_packs',
      {
        id: id('pack'),
        tenant_id: tenant,
        created_by_user_id: staff,
        entity_type: 'claim',
        entity_id: person.case,
        document_ids: [id('evidence')],
        expires_at: later,
      },
    ],
    [
      'case_scoped_access_grants',
      {
        id: id('grant'),
        tenant_id: tenant,
        access_tenant_id: tenant,
        case_id: person.case,
        actor_id: agent,
        document_classes: ['evidence'],
        created_by_id: staff,
        correlation_id: id('grant'),
      },
    ],
    ...citedDocument(person),
  ];
}

/** What the office knew of the person before the membership. */
export function contactRows(person: Person): [string, Row][] {
  const id = (part: string) => `${person.user}-${part}`;
  const now = new Date().toISOString();
  const [firstName, lastName] = person.name.split(' ');
  const text = `${person.name} wrote this`;
  const crmLead = id('crm');
  const lead = id('lead');
  return [
    [
      'member_leads',
      {
        id: lead,
        tenant_id: tenant,
        branch_id: branch,
        agent_id: agent,
        first_name: firstName,
        last_name: lastName,
        email: person.email,
        phone: person.phone,
        notes: text,
        company_name: text,
        status: 'converted',
        converted_user_id: person.user,
        consent_notice_version: 'v1',
        consent_captured_at: now,
        capture_channel: 'public_form',
        updated_at: now,
      },
    ],
    [
      'lead_payment_attempts',
      {
        id: id('cash'),
        tenant_id: tenant,
        lead_id: lead,
        method: 'cash',
        status: 'succeeded',
        amount: 100,
        verified_by: staff,
        verification_note: text,
        updated_at: now,
      },
    ],
    [
      'crm_leads',
      {
        id: crmLead,
        tenant_id: tenant,
        agent_id: agent,
        type: 'individual',
        stage: 'new',
        full_name: person.name,
        company_name: text,
        email: person.email,
        phone: person.phone,
        notes: text,
      },
    ],
    [
      'crm_lead_ownership_history',
      {
        id: id('owner'),
        tenant_id: tenant,
        lead_id: crmLead,
        agent_id: agent,
        branch_id: branch,
        effective_from: now,
        reason: text,
      },
    ],
    [
      'crm_activities',
      {
        id: id('crm-call'),
        tenant_id: tenant,
        lead_id: crmLead,
        agent_id: agent,
        type: 'call',
        summary: text,
        description: text,
      },
    ],
    [
      'lead_downloads',
      { id: id('download'), tenant_id: tenant, email: person.email, resource_code: 'guide' },
    ],
  ];
}
