// WP-112.1 vehicle transition evidence: reviewed source-bound contracts, kept beside the base list
// so the base file stays within its modularity budget. Each entry pins the exact unit text.
export const VEHICLE_EVIDENCE_CONTRACTS = [
  {
    file: 'packages/domain-claims/src/claims/transition-evidence-document-digest.ts',
    unit: 'claimDocumentVersionReferenceSql',
    kinds: { 'sql.raw': 1 },
    sha256: '275b8289bb4b16f7987c1de735413e89d782562ac359677a650a8b021d36729b',
    reason:
      'Constant document-version digest expression over fixed claim_documents column names; no value or identifier reaches sql.raw.',
  },
  {
    // Successor of the reviewed reader: it also requires the digest of the current source document
    // version for a vehicle proof. The earlier entry stays until main carries this postimage.
    file: 'packages/domain-claims/src/claims/transition-evidence-read.ts',
    unit: 'lockTransitionEvidence',
    kinds: { execute: 1 },
    sha256: 'a531fd412536cc134281f777c9cda3da7465a1de177633000fb9ed32f0da4e52',
    reason:
      "Parameterized FOR UPDATE read of a claim's non-revoked transition evidence scoped by access/home tenant and claim inside the transition tenant transaction; a vehicle proof also needs the digest of the current source document version.",
  },
  {
    file: 'packages/domain-claims/src/staff-claims/vehicle-transition-evidence.ts',
    unit: 'recordEvidence',
    kinds: { execute: 1 },
    sha256: '23d764e7d9c7256fd893835905298b8a156ea488730f43b61e00fb7867b2ee37',
    reason:
      'Parameterized single-row INSERT naming only the granted runtime columns; the database guard fixes witness, document and reviewed-version digest inside the claim-locked tenant transaction.',
  },
];
