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
    kinds: { execute: 2 },
    sha256: '0982dbf2ea740505b72e6d583d22d9b801d87c2119e94e36597aea5c28781fa0',
    reason:
      "Parameterized shared lock of the claim's source documents in id order, then FOR UPDATE read of a claim's non-revoked transition evidence scoped by access/home tenant and claim inside the transition tenant transaction; a vehicle proof also needs the digest of the current source document version.",
  },
  {
    file: 'packages/domain-claims/src/staff-claims/vehicle-transition-evidence.ts',
    unit: 'recordEvidence',
    kinds: { execute: 1 },
    sha256: 'f6c4e17b07f240158037341b352223e396aa054bc1d5fa5895fb9bd09f0c60b0',
    reason:
      'Parameterized single-row INSERT naming only the granted runtime columns; the database guard fixes witness, document and reviewed-version digest inside the claim-locked tenant transaction.',
  },
];
