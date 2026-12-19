// W3d (WP-19 design r2 §8.1) successors of the pilot agent-denial document admissions, bound to
// the W3d candidate postimage (astra/w3d a8666cfbe). Kept separate to bound the admission module.
// Predecessors stay active for main; a successor activates only for its complete bundle.
import { successor } from './c1-admission-successor.mjs';

const DOCUMENTS = 'apps/web/src/app/api/documents';
const AUDIT = 'packages/database/src/case-grant-document-audit.ts';

const POSTIMAGE = {
  [`${DOCUMENTS}/[id]/route.ts`]:
    '4242b60901ae217bc3b10ac1f4a9c082480ad60d84a102bebd70742b1731ec18',
  [`${DOCUMENTS}/[id]/download/route.ts`]:
    'f76ac51905038b6e3ff22bc47792f690911196f26ab975f3dd8a717106fbe1fe',
  [`${DOCUMENTS}/_core.ts`]: '7666faddd14e46d549bedf6ca15c661bfe1e511de40e65939265c3899d3ca8a1',
  [`${DOCUMENTS}/claim-document-access.ts`]:
    '1ad2ad5613cf08393a26b888e340a366a380a4611d20ac3dc59ed192ed7929bf',
  [`${DOCUMENTS}/cross-tenant-document-lookup.ts`]:
    '665bc71110b91bf1f4f8ca6c021aaca4089d44247b292f62f6ac7c2bc782d70a',
  [`${DOCUMENTS}/document-access-reads.ts`]:
    'd361d5281c36098492e32c6001a0054696f754b0e72b66ede5168a754b135467',
  [`${DOCUMENTS}/durable-case-grants.ts`]:
    'b8d77f54bae5474eb7a7646c4ab0da557fb0e7cf4a9bd433571482df29e05d0e',
  [`${DOCUMENTS}/polymorphic-document-access.ts`]:
    '045dfc71f2ad8e087a43ee5ee21561a58917fe1846cbb651207f4f2acdba6341',
};
// Units the lifetime successor names: the changed closure of the admitted callers and the callers
// of its edges. Each listed unit and edge was measured necessary on a8666cfbe, except callers the
// documents successor also names (kept so every edge's caller is in the same bundle).
const UNITS = {
  [`${DOCUMENTS}/[id]/route.ts`]: ['GET', 'metadataHandler'],
  [`${DOCUMENTS}/[id]/download/route.ts`]: ['GET', 'downloadHandler'],
  [`${DOCUMENTS}/_core.ts`]: [
    'getDocumentAccessCore',
    'writeLocalAudit',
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
    'documentNotFound',
    'documentForbidden',
    'readLocalDocumentAccess',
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
    'recheckLocalDocumentGrant',
    'grantAllowsDocument',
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
const DELIVER = `${DOCUMENTS}/document-delivery.ts#deliverDocument`;
const edges = (file, pairs) =>
  pairs.map(([unit, sink]) => ({ file: `${DOCUMENTS}/${file}`, unit, sink }));
const SINK_EDGES = [
  ...edges('_core.ts', [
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
  ...edges('[id]/route.ts', [
    ['GET', `${DOCUMENTS}/[id]/route.ts#metadataHandler`],
    ['metadataHandler', DELIVER],
  ]),
  ...edges('[id]/download/route.ts', [
    ['GET', `${DOCUMENTS}/[id]/download/route.ts#downloadHandler`],
    ['downloadHandler', DELIVER],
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
          sha256: '9f2fd58da70d8ce2f6515b705d18bd771ed45594ae38dcfb26f240fb560bfd2c',
          units: ['deliverDocument'],
        },
        {
          file: `${DOCUMENTS}/document-role.ts`,
          sha256: '46d669e298581dea7474a4689222fe894223a01047d75c6b09e075b7291f69ef',
          units: ['documentRole', 'matchesDocumentPrincipal'],
        },
        {
          file: 'apps/web/src/lib/storage/document-ref.ts',
          sha256: 'efb1f7e426c78ec29183dc19d5c34fd770ba7e65267305a743f08454b5de1134',
          units: ['claimAttachment', 'approvedEntity', 'validId', 'parseDocumentRequest'],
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
          sha256: '76ba301e11443730db129923f93c0c5831d33cb029fee30a2d1c71d730b4ee71',
          units: [
            'readerOf',
            'valid',
            'hasDocumentIdCollision',
            'selectedParent',
            'selectedTarget',
            'allowedClass',
            'validEvent',
            'appendCaseGrantDocumentAudit',
          ],
        },
      ],
    }),
  ];
}

// Lead decision 5(a): each GET still hands the ambient client once, now to its named handler
// factory. Exact successor postimages of the reviewed GET contracts (contracts.mjs keeps the
// predecessors, value:db 2, for main): one predecessor and one successor per unit.
const getContract = (file, sha256, note) => ({
  file: `${DOCUMENTS}/${file}`,
  unit: 'GET',
  kinds: { 'value:db': 1 },
  sha256,
  reason:
    'W3d successor (WP-19 design r2 §8.1, lead decision 5a): the GET passes the ambient client ' +
    `once to ${note}, which hands it to deliverDocument only for the post-local cross-tenant ` +
    'grant fallback; local reads and the audit run in the admitted session tenant.',
});
export const W3D_GET_CONTRACTS = [
  getContract(
    '[id]/route.ts',
    '312e0d2972df717a193c9a151690ee894aeb100f8c56dc660338074a45e5c020',
    'metadataHandler'
  ),
  getContract(
    '[id]/download/route.ts',
    '663eb7a133744e30ae04fc66fb55c833d0c5516f75d7688d9b701fc54787068a',
    'downloadHandler'
  ),
];
