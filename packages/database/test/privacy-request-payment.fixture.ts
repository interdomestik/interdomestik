import { attachment } from './privacy-request-rows.fixture';
import { add, other, type Bench } from './privacy-request.fixture';
import { sharedPrefix } from './privacy-rights-shared.fixture';
import { subject, tenant } from './privacy-rights.fixture';

export const eligibleAttempt = 'privacy-payment-eligible';
export const competingAttempt = 'privacy-payment-competing-link';
export const candidateDocument = 'privacy-attempt-document';
export const candidatePath = 'pii/synthetic/attempt-document.pdf';
export const pendingLead = 'privacy-payment-unconverted-lead';
export const verification = 'Synthetic verification for the confirmed lead';

export async function seedLeadPayments({ admin }: Bench) {
  await admin`insert into member_leads
    (id, tenant_id, branch_id, agent_id, first_name, last_name, email, phone, status,
      consent_notice_version, consent_captured_at, capture_channel, updated_at)
    select ${pendingLead}, tenant_id, branch_id, agent_id, first_name, last_name,
      upper(${subject.email}), phone, 'paid', consent_notice_version, consent_captured_at, capture_channel, updated_at
    from member_leads where id = ${subject.user + '-lead'}`;
  await admin`insert into lead_payment_attempts
    (id, tenant_id, lead_id, method, status, amount, verification_note, updated_at)
    values (${eligibleAttempt}, ${tenant}, ${pendingLead},
              'cash', 'succeeded', 101, ${verification}, now()),
           ('privacy-payment-other-tenant', ${other.tenant}, ${pendingLead},
              'cash', 'succeeded', 102, 'Other tenant verification', now()),
           (${competingAttempt}, ${tenant}, ${sharedPrefix + 'lead'},
              'cash', 'succeeded', 103, 'Other account verification', now())`;
  const doc = attachment(candidateDocument, 'payment_attempt', eligibleAttempt, candidatePath);
  doc[1].mime_type = 'application/x-synthetic-privacy';
  await add(admin, doc);
}
