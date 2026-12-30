// Rows that several tests of the privacy request need. Synthetic persons only (R-26).
import assert from 'node:assert/strict';
import type { CopyPart } from './privacy-request-approval.proofs';
import { add, digest, type Bench, type Line } from './privacy-request.fixture';
import { neighbour, staff, subject, tenant, type Row } from './privacy-rights-persons.fixture';

type Named = [string, Row];
const later = new Date(Date.now() + 86_400_000).toISOString();

export const attachment = (id: string, entity: string, key: string, path: string): Named => [
  'documents',
  {
    id,
    tenant_id: tenant,
    entity_type: entity,
    entity_id: key,
    file_name: `${id}.pdf`,
    mime_type: 'application/pdf',
    file_size: 10,
    storage_path: path,
    uploaded_by: staff,
  },
];
export const pack = (id: string, creator: string, more: Row = {}): Named => [
  'share_packs',
  {
    id,
    tenant_id: tenant,
    created_by_user_id: creator,
    document_ids: [],
    expires_at: later,
    ...more,
  },
];
/** An analysis that staff asked for. */
export const run = (id: string, more: Row): Named => [
  'ai_runs',
  {
    id,
    tenant_id: tenant,
    workflow: 'policy_extract',
    model: 'synthetic',
    prompt_version: 'v1',
    input_hash: id,
    requested_by: staff,
    ...more,
  },
];

const policyId = 'withheld-copy-policy';
const policyPath = `pii/tenants/${tenant}/policies/${neighbour.user}/withheld-policy-path.pdf`;
export const withheldCasePath = `pii/tenants/${tenant}/claims/${subject.case}/withheld-case-path.pdf`;
const claimFileName = 'withheld-claim-filename.pdf';
const documentId = 'withheld-document-filename';
const policyProvider = 'withheld-policy-provider';
const policyNumber = 'withheld-policy-number';
const policyAnalysis = 'withheld-policy-analysis';

export async function addWithheldCopyRows({ admin }: Bench) {
  await add(
    admin,
    [
      'claim_documents',
      {
        id: 'withheld-copy-claim-document',
        tenant_id: tenant,
        access_tenant_id: tenant,
        claim_id: subject.case,
        name: claimFileName,
        file_path: withheldCasePath,
        file_type: 'application/pdf',
        file_size: 10,
        uploaded_by: staff,
      },
    ],
    attachment(documentId, 'claim', subject.case, withheldCasePath),
    [
      'policies',
      {
        id: policyId,
        tenant_id: tenant,
        user_id: subject.user,
        file_url: policyPath,
        provider: policyProvider,
        policy_number: policyNumber,
        analysis_json: { holder: policyAnalysis },
      },
    ]
  );
}

// Valid canonical syntax with dummy digests. This slice cannot verify either kind.
const unavailableDigest = '0'.repeat(64);
const confirmation = (kind: string, key: string) => `["${kind}", "${key}", "${unavailableDigest}"]`;
export const withheldConfirmationCases: [string, string[]][] = [
  [
    'file and policy values',
    [confirmation('file', digest(policyPath)), confirmation('policy_values', policyId)],
  ],
  ['policy values alone', [confirmation('policy_values', policyId)]],
  ['a file without a value confirmation', [confirmation('file', digest(policyPath))]],
];

export function assertWithheldCopy(rows: CopyPart[], review: readonly Line[]) {
  const text = JSON.stringify(rows);
  for (const value of [
    claimFileName,
    `${documentId}.pdf`,
    withheldCasePath,
    policyPath,
    policyProvider,
    policyNumber,
    policyAnalysis,
  ]) {
    assert.ok(!text.includes(value), `The copy discloses ${value}`);
  }

  const part = (n: number) => rows.find(row => row.n === n)?.records ?? [];
  for (const n of [32, 38, 50]) assert.ok(part(n).length > 0, `Part ${n} was empty`);
  assert.deepEqual(rows.find(row => row.n === 54)?.records, []);
  const fileKeys = new Set(review.filter(line => line.item === 'file').map(line => line.name));
  const values = review.filter(line => line.item === 'values');
  assert.ok(fileKeys.has(digest(withheldCasePath)) && fileKeys.has(digest(policyPath)));
  assert.ok(values.some(line => line.facts?.key === policyId));
  const withheld = part(55).filter(
    notice =>
      typeof notice === 'object' &&
      notice !== null &&
      'kind' in notice &&
      (notice.kind === 'files_withheld' || notice.kind === 'policy_values_withheld')
  );
  assert.deepEqual(withheld, [
    { kind: 'files_withheld', count: fileKeys.size },
    { kind: 'policy_values_withheld', count: values.length },
  ]);
}
