// Synthetic persons only (R-26). Both have a row in every table that the procedure erases, so the
// neighbour shows that nothing of another person changes.
export const tenant = 'privacy-test-tenant';
export const branch = 'privacy-test-branch';
export const staff = 'privacy-test-staff';
export const agent = 'privacy-test-agent';

export type Person = Readonly<{
  user: string;
  name: string;
  email: string;
  phone: string;
  case: string;
}>;
export const subject: Person = {
  user: 'privacy-test-subject',
  name: 'Synthetic Subjectperson',
  email: 'subject.person@example.invalid',
  phone: '+38970555001',
  case: 'privacy-test-case-subject',
};
export const neighbour: Person = {
  user: 'privacy-test-neighbour',
  name: 'Synthetic Neighbourperson',
  // The subject's address is a part of this one.
  email: 'othersubject.person@example.invalid',
  phone: '+38970555002',
  case: 'privacy-test-case-neighbour',
};

export type Row = Record<string, unknown>;

/** The rows of the person's closed case, in the order of their references. */
export function caseRows(person: Person): [string, Row][] {
  const id = (part: string) => `${person.case}-${part}`;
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
    ['claim_threads', { ...ofCase, id: id('thread'), subject: text, created_by: staff }],
    ['claim_tracking_tokens', { ...ofCase, token_hash: id('tracking'), expires_at: later }],
    ['claim_case_fields', { ...ofCase, outside_handling_party: text, updated_by_staff_id: staff }],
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
      },
    ],
    [
      'lead_downloads',
      { id: id('download'), tenant_id: tenant, email: person.email, resource_code: 'guide' },
    ],
  ];
}
