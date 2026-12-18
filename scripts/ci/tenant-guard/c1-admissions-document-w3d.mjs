// W3d (WP-19 design r2 §8.1) successors of the pilot agent-denial document admissions, bound to
// the W3d candidate postimage (astra/w3d 64a914cdb). Kept separate to bound the admission module.
// Predecessors stay active for main; a successor activates only for its complete bundle.
import { successor } from './c1-admission-successor.mjs';

const DOCUMENTS = 'apps/web/src/app/api/documents';
const AUDIT = 'packages/database/src/case-grant-document-audit.ts';

const POSTIMAGE = {
  [`${DOCUMENTS}/[id]/route.ts`]:
    '0e6a7ccb56f8b53333c8521eacba64f0fabf23e7b7acb4b00d92253e49333e7f',
  [`${DOCUMENTS}/[id]/download/route.ts`]:
    'b42ac21b597a9d86b9b5314d5d41dd44fb7df644747d8ff8dc1ec6510eb936b2',
  [`${DOCUMENTS}/_core.ts`]: '11f62a7dba0134e8c32751552c501068a4ba693cdd4b5bde392c8e98ba4c2b2b',
  [`${DOCUMENTS}/claim-document-access.ts`]:
    'ba486303ff241c51420d968de432cd5818ea690c625e89383b5f7c75d4e99ea3',
  [`${DOCUMENTS}/cross-tenant-document-lookup.ts`]:
    '665bc71110b91bf1f4f8ca6c021aaca4089d44247b292f62f6ac7c2bc782d70a',
  [`${DOCUMENTS}/document-access-reads.ts`]:
    'f759b3e12e1a9c9a0eb6fe06e73ffd1d0bc2ad439df74165ee5d61db331e06ae',
  [`${DOCUMENTS}/durable-case-grants.ts`]:
    '0e3d4f9196a7757cf6efcd91e14139fc85eed0679b8110a547537b36c5f79ae5',
  [`${DOCUMENTS}/polymorphic-document-access.ts`]:
    '045dfc71f2ad8e087a43ee5ee21561a58917fe1846cbb651207f4f2acdba6341',
};
// Units newly admitted in the lifetime successor: the changed closure of the admitted callers.
const UNITS = {
  [`${DOCUMENTS}/_core.ts`]: [
    'getDocumentAccessCore',
    'writeLocalAudit',
    'writeCrossGrantAudit',
    'uniqueCandidate',
    'validTarget',
    'resolveBare',
    'authorizeDocumentDelivery',
  ],
  [`${DOCUMENTS}/claim-document-access.ts`]: [
    'eligibleClaim',
    'polymorphicClaimBasis',
    'claimBasis',
    'canReadPolymorphicClaimDocument',
    'canReadLegacyClaimDocument',
  ],
  [`${DOCUMENTS}/document-access-reads.ts`]: [
    'DOCUMENT_NOT_FOUND',
    'FORBIDDEN',
    'readLocalDocumentAccess',
    'readCrossGrantDocumentAccess',
    'polyRef',
    'readPoly',
    'readClaim',
    'veto',
  ],
  [`${DOCUMENTS}/polymorphic-document-access.ts`]: [
    'polymorphicBasis',
    'canReadPolymorphicDocument',
  ],
  [`${DOCUMENTS}/cross-tenant-document-lookup.ts`]: [
    'lookupCrossGrantDoc',
    'lookupGrantedDocument',
    'isSubmittedGrantCase',
    'lookupPoly',
    'lookupLegacy',
  ],
  [`${DOCUMENTS}/durable-case-grants.ts`]: [
    'findActorCrossGrantContexts',
    'hasDurableCaseScopedDocumentGrant',
    'selectActorCrossGrantContexts',
    'selectGrantRows',
  ],
};
const rebound = (files, units = {}) =>
  Object.fromEntries(
    files
      .filter(({ file }) => POSTIMAGE[file])
      .map(({ file }) => [
        file,
        { sha256: POSTIMAGE[file], ...(units[file] ? { units: units[file] } : {}) },
      ])
  );

const GRANT = `${DOCUMENTS}/durable-case-grants.ts#hasDurableCaseScopedDocumentGrant`;
const CORE = `${DOCUMENTS}/_core.ts#getDocumentAccessCore`;
const CLAIM_BASIS = `${DOCUMENTS}/claim-document-access.ts#claimBasis`;
const POLY_BASIS = `${DOCUMENTS}/claim-document-access.ts#polymorphicClaimBasis`;
const POLY = `${DOCUMENTS}/polymorphic-document-access.ts#polymorphicBasis`;
const edges = (file, pairs) =>
  pairs.map(([unit, sink]) => ({ file: `${DOCUMENTS}/${file}`, unit, sink }));
const SINK_EDGES = [
  ...edges('_core.ts', [
    ['getDocumentAccessCore', `${DOCUMENTS}/_core.ts#writeLocalAudit`],
    ['writeLocalAudit', GRANT],
    ['resolveBare', CORE],
    ['authorizeDocumentDelivery', CORE],
    ['authorizeDocumentDelivery', `${DOCUMENTS}/_core.ts#resolveBare`],
  ]),
  ...edges('claim-document-access.ts', [
    ['claimBasis', GRANT],
    ['polymorphicClaimBasis', CLAIM_BASIS],
    ['canReadLegacyClaimDocument', CLAIM_BASIS],
    ['canReadPolymorphicClaimDocument', POLY_BASIS],
  ]),
  ...edges('polymorphic-document-access.ts', [
    ['polymorphicBasis', POLY_BASIS],
    ['canReadPolymorphicDocument', POLY],
  ]),
  ...edges('document-access-reads.ts', [
    ['readPoly', POLY],
    ['readClaim', CLAIM_BASIS],
    ['readLocalDocumentAccess', `${DOCUMENTS}/document-access-reads.ts#readPoly`],
    ['readLocalDocumentAccess', `${DOCUMENTS}/document-access-reads.ts#readClaim`],
  ]),
  ...edges('document-delivery.ts', [
    ['deliverDocument', `${DOCUMENTS}/_core.ts#authorizeDocumentDelivery`],
  ]),
  ...edges('cross-tenant-document-lookup.ts', [
    ['lookupPoly', GRANT],
    ['lookupLegacy', GRANT],
  ]),
];

/** Successors of the documents and lifetime pilot admissions; both predecessors stay for main. */
export function documentW3dSuccessors(documents, lifetime) {
  const reason =
    'Owner-authorized WP-19 A7/A7g (design r2 §8.1): both GETs share one admitted delivery, ' +
    'typed local and cross-grant reads, transactional durable-grant revalidation and the fixed ' +
    'home-audit append with its collision-only compatibility check. ';
  return [
    successor(documents, {
      id: 'documents-w3d-typed-delivery-2026-12',
      reason: `${reason}The pilot document read restriction carries forward.`,
      rebind: rebound(documents.files),
    }),
    successor(lifetime, {
      id: 'tx-lifetime-w3d-typed-delivery-2026-12',
      reason: `${reason}The pilot lifetime, grant and handoff units carry forward.`,
      rebind: rebound(lifetime.files, UNITS),
      sinkEdges: SINK_EDGES,
      add: [
        {
          file: `${DOCUMENTS}/document-delivery.ts`,
          sha256: '57dcd387bc88c70ded501d2454d3efcf775a1a3eb8c28c7e708054530cc15bbf',
          units: ['storage', 'deliverDocument'],
        },
        {
          file: `${DOCUMENTS}/document-role.ts`,
          sha256: 'f6e7219304eaf5c7370adca4270e1b0b08fe6a138ef6a546aef4fc4c17af750a',
          units: ['permissions', 'documentRole', 'matchesDocumentPrincipal'],
        },
        {
          file: 'apps/web/src/lib/storage/document-ref.ts',
          sha256: '2d3427641310cbdf85ffaac87ee0d43bca871a3995554594e586412839165723',
          units: ['entities', 'claimAttachment', 'validId', 'parseDocumentRequest'],
        },
        {
          file: `${DOCUMENTS}/document-access-model.ts`,
          sha256: '599b7440b6f8c2651473555a581edc1046e0e9dd08be3a1192b035418ff87dc4',
          units: ['getDocumentAction', 'buildPolymorphicDocument', 'selectedDocument'],
        },
        {
          file: `${DOCUMENTS}/storage-service.server.ts`,
          sha256: '6a97a91244d504cf4ee183986a4d916133b9adc4a0df25ad994079bbf1d2177f',
          units: ['createDocumentDownloadStorageService'],
        },
        {
          file: AUDIT,
          sha256: '9fb47015a8c0130c8eead2d7bcbd3827244b7b87959af0463c08cc4bc743f3ab',
          units: [
            'readerOf',
            'valid',
            'hasDocumentIdCollision',
            'selectedTarget',
            'allowedClasses',
            'validEvent',
            'appendCaseGrantDocumentAudit',
          ],
        },
      ],
    }),
  ];
}
