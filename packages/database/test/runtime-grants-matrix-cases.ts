import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  type Case,
  createBases,
  documentInput,
  grantInput,
  inboundInput,
  insertDocument,
  linkInput,
  outboundInput,
} from './claim-correspondence.fixture';
import { decisionDocument } from './claim-correspondence-inbound-pilot.fixture';
import type { FixtureContext } from './runtime-grants-matrix-fixture';
import type { Override } from './runtime-grants-matrix-overrides';

const beforeRls = (code: string, message: RegExp) => ({ insertDenial: { code, message } });
const invisibleClaim = beforeRls('P1201', /visible non-draft claim/u);

async function makeCase({ scope, parent }: FixtureContext): Promise<Case> {
  const { id } = await parent('claim', {
    staffId: scope.actor.id,
    case_lifecycle_state: 'submitted',
  });
  assert.ok(typeof id === 'string', 'claim fixture must have a text ID');
  return { id, tenant: scope.tenant, user: scope.actor.id };
}

async function outbound(context: FixtureContext, count = 0) {
  const claim = await makeCase(context);
  const document = await insertDocument(context.tx, documentInput(claim));
  const bases = await createBases(context.tx, claim, document);
  return { entry: outboundInput(claim, bases, count), document };
}

async function enrolled(context: FixtureContext) {
  const claim = await makeCase(context);
  await context.parent('claim_inbound_pilot_cases', { claim_id: claim.id });
  return claim;
}

async function verifiedDecision(context: FixtureContext, claim?: Case) {
  const row = await context.parent(
    'claim_inbound_upload_decisions',
    claim ? { claim_id: claim.id } : {}
  );
  await context.parent('claim_inbound_object_verifications', { decision_id: row.id });
  return row;
}

export const caseOverrides: Record<string, Override> = {
  claim: ({ values }) => {
    values.category = 'vehicle';
  },
  async case_scoped_access_grants({ scope, values, parent }) {
    Object.assign(values, {
      document_classes: ['evidence'],
      case_id: (await parent('claim')).id,
      actor_id: scope.actor.id,
      created_by_id: scope.actor.id,
    });
  },
  async claim_authorities(context) {
    const claim = await makeCase(context);
    const document = await insertDocument(context.tx, documentInput(claim));
    Object.assign(context.values, grantInput(claim, document));
    return invisibleClaim;
  },
  async claim_correspondence(context) {
    // Outbound rows allow follow-up edits. Inbound rows require follow_up_at to stay NULL.
    Object.assign(context.values, (await outbound(context)).entry);
    return { ...invisibleClaim, serverColumns: ['decided_at'] };
  },
  async claim_correspondence_documents(context) {
    const { entry, document } = await outbound(context, 1);
    Object.assign(context.values, linkInput(entry, document));
    return {
      before: [{ name: 'claim_correspondence', values: entry }],
      ...beforeRls('P1204', /sent document requires an outbound record/u),
    };
  },
  async claim_correspondence_received_seals(context) {
    const claim = await enrolled(context);
    const entry = inboundInput(claim);
    Object.assign(context.values, {
      claim_id: claim.id,
      correspondence_id: entry.id,
      document_count: 0,
    });
    return {
      after: [{ name: 'claim_correspondence', values: entry }],
      ...beforeRls('P1205', /Received set must precede the inbound record/u),
    };
  },
  async claim_correspondence_received_documents(context) {
    const claim = await enrolled(context);
    const { document_id: documentId, file_name: fileName } = await verifiedDecision(context, claim);
    assert.ok(typeof documentId === 'string', 'upload decision must have a text document ID');
    assert.ok(typeof fileName === 'string', 'upload decision must have a text file name');
    const entry = inboundInput(claim);
    await insertDocument(context.tx, {
      ...documentInput(claim, documentId),
      name: fileName,
      category: 'evidence',
    });
    Object.assign(context.values, {
      claim_id: claim.id,
      correspondence_id: entry.id,
      claim_document_id: documentId,
    });
    return {
      before: [
        {
          name: 'claim_correspondence_received_seals',
          values: {
            tenant_id: claim.tenant,
            claim_id: claim.id,
            correspondence_id: entry.id,
            document_count: 1,
          },
        },
        { name: 'claim_correspondence', values: entry },
      ],
      ...beforeRls('P1203', /inbound link requires approved case evidence/u),
    };
  },
  async claim_documents({ scope, values, parent }) {
    const id = values.claim_id || (await parent('claim')).id;
    assert.ok(typeof id === 'string', 'claim document fixture must have a text claim ID');
    Object.assign(values, documentInput({ id, tenant: scope.tenant, user: scope.actor.id }));
  },
  claim_inbound_pilot_cases: ({ values }) => {
    Object.assign(values, {
      enrolled_at: new Date().toISOString(),
      legacy_credential_disposition: 'none-issued',
    });
  },
  async claim_inbound_upload_decisions(context) {
    const { tx, scope, values } = context;
    const claimId = values.claim_id || (await enrolled(context)).id;
    assert.ok(typeof claimId === 'string', 'upload decision fixture must have a text claim ID');
    const claim = { id: claimId, tenant: scope.tenant, user: scope.actor.id };
    const [{ userId }] = await tx<
      { userId: string }[]
    >`select "userId" from claim where id = ${claim.id}`;
    const document = decisionDocument(claim);
    Object.assign(values, {
      claim_id: claim.id,
      correlation_id: randomUUID(),
      classification: 'intended-for-member',
      decided_by: scope.actor.id,
      role_basis: 'staff',
      recipient_id: userId,
      uploader_id: scope.actor.id,
      office_receipt_ref: 'matrix-receipt',
      document_id: document.id,
      bucket: document.bucket,
      file_path: document.file_path,
      file_name: document.name,
      mime_type: document.file_type,
      file_size: document.file_size,
      sha256: 'a'.repeat(64),
    });
    return {
      identity: ['document_id'],
      ...beforeRls('P1210', /Pilot visibility decision refused/u),
    };
  },
  async claim_document_ai_extraction_consents({ parent, values }) {
    const document = await parent('claim_documents');
    Object.assign(values, {
      claim_id: document.claim_id,
      document_id: document.id,
      consent_type: 'ai_document_extraction',
      processing_purpose: 'ai_document_extraction',
      status: 'accepted',
    });
  },
  claim_information_requests: ({ scope, values }) => {
    Object.assign(values, {
      sla_posture: 'incomplete',
      responsible_staff_id: scope.actor.id,
      created_by_staff_id: scope.actor.id,
    });
  },
  async claim_response_requests({ parent, values }) {
    Object.assign(values, { claim_id: (await parent('claim')).id, kind: 'claim_submitted' });
  },
  claim_recovery_no_fee_evidence: ({ values }) => {
    values.reason_code = 'no_recovery';
  },
  async claim_transition_evidence(context) {
    const claim = await makeCase(context);
    const document = await insertDocument(context.tx, documentInput(claim));
    delete context.values.access_tenant_id;
    Object.assign(context.values, {
      claim_id: claim.id,
      evidence_type: 'vehicle_valuation_delta',
      evidence_status: 'reviewed',
      recorded_by_id: context.scope.actor.id,
      source_document_id: document.id,
    });
    return {
      ...beforeRls('42501', /Vehicle transition evidence scope refused/u),
      serverColumns: ['recorded_at', 'created_at', 'updated_at'],
    };
  },
};
