// Reviewed C1 admissions: exact, owner-authorized postimages of changed units that C1 may treat as
// reviewed where it otherwise requires an unchanged unit. A module, not JSON, so the protected
// required workflow loads it through its closed .mjs closure; changing it changes what the guard
// admits, so it is part of the owner-pinned guard source.
//
// Every listed file must match its SHA-256. Active admissions stand in for C1's unchanged-unit
// requirement on named closure units and caller-to-legacy-sink edges. Legacy sinks still propagate.
// Other rules see changed units and can use the same C1 closure comparison.
import { successor } from './c1-admission-successor.mjs';
import { ACQ2C_CREDENTIAL_HARDENING } from './c1-admissions-auth.mjs';
import {
  ACQ2C_BETTER_AUTH_17,
  WP10_CLOSED_PILOT_BETTER_AUTH_17,
} from './c1-admissions-better-auth-17.mjs';
import { DE_LOCALE_ADDITION } from './c1-admissions-i18n.mjs';
import { TX_LIFETIME_TRANSITION } from './c1-admissions-document-lifetime.mjs';
import { documentW3dSuccessors } from './c1-admissions-document-w3d.mjs';
import { WP10_CLOSED_PILOT, WP10_NEUTRAL_OTP_SESSION } from './c1-admissions-pilot.mjs';
import { DB_TRANSACTION_POOLER } from './c1-admissions-pooler.mjs';
import { RATE_VERIFICATION_RELEASE_ADMISSION } from './rate-verification-release-admissions.mjs';
import { SEC11_TRUSTED_HOSTS } from './c1-admissions-hosts.mjs';
import { SESSION_READ_FAILURE } from './c1-admissions-session-read.mjs';
import { MEMBER_FENCE_ADMISSIONS } from './member-fence-admission.mjs';
const deepFreeze = value => {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
};

const DOCUMENTS = 'apps/web/src/app/api/documents';
const documentEdges = (caller, pairs) =>
  pairs.map(([unit, sink]) => ({
    file: `${DOCUMENTS}/${caller}.ts`,
    unit,
    sink: `${DOCUMENTS}/${sink}`,
  }));

const DOCUMENTS_READ_RESTRICTION = {
  id: 'documents-read-restriction-2026-11',
  // Owner authorization 2026-11-04 (chat): "re-pin it is!" and "ok approved" for this admission.
  reason:
    'Reviewed document-read restriction: agent attribution additionally requires an active ' +
    'same-tenant client link and the existing workspace branch scope; the local polymorphic ' +
    'lookup excludes soft-deleted rows. Tenant transactions, the case-grant fallback, storage ' +
    'and audit boundaries are unchanged.',
  files: [
    {
      file: `${DOCUMENTS}/claim-document-access.ts`,
      sha256: '2b38e62b11fcacece454b2f737f457a545458eac93725a662ad961ab3a62c39c',
      units: [
        'canReadPolymorphicClaimDocument',
        'canReadLegacyClaimDocument',
        'hasScopedClaimDocumentAccess',
      ],
    },
    {
      file: `${DOCUMENTS}/agent-document-scope.ts`,
      sha256: '737b484c43c108aee209c2a51a33d15f7621d65ac73cc81e845ad213eac6e25e',
      units: ['hasAgentClaimDocumentScope'],
    },
    {
      file: `${DOCUMENTS}/access-policy.ts`,
      sha256: '20139d56b0f4cf2f1d3d862732f7d52d03c7d9d77a1b909cf75e5d9ad920290f',
      units: ['hasScopedClaimReadAccess'],
    },
    {
      file: `${DOCUMENTS}/document-access-reads.ts`,
      sha256: '609809923739d2adc4fc8dcf286527a8e112897fad6531468fd877e784e65dbe',
      units: ['readLocalDocumentAccess'],
    },
  ],
  sinkEdges: [
    ...documentEdges('claim-document-access', [
      ['canReadPolymorphicClaimDocument', 'claim-document-access.ts#hasAnyCaseScopedGrant'],
      ['canReadLegacyClaimDocument', 'claim-document-access.ts#hasAnyCaseScopedGrant'],
    ]),
    // The claim readers carry the case-grant sink to their caller, the local document read.
    ...documentEdges('document-access-reads', [
      ['readLocalDocumentAccess', 'claim-document-access.ts#canReadLegacyClaimDocument'],
      ['readLocalDocumentAccess', 'polymorphic-document-access.ts#canReadPolymorphicDocument'],
    ]),
  ],
};

const STAFF_DRAFT =
  'Owner decision 2026-11-06 (chat): "Stafi nuk ka te drejt ne draft"; Plan070 standing approval ' +
  '2026-11-04 with Codex.';

const TX_LIFETIME_STAFF_DRAFT = successor(TX_LIFETIME_TRANSITION, {
  id: 'tx-lifetime-staff-draft-grants-2026-11',
  reason:
    `${STAFF_DRAFT} The reviewed lifetime transition, with the grant-bound document lookup ` +
    'refusing a member draft or a claim without a lifecycle inside the same home-tenant read ' +
    'context, so a grant issued before handoffs refused drafts reads none of its documents.',
  rebind: {
    [`${DOCUMENTS}/cross-tenant-document-lookup.ts`]: {
      sha256: 'e3e9a34d1b0f84987e7e139a85354fdf7ca0b34f8a67a7f0c445c6cc8cd3a43d',
      units: ['lookupCrossGrantDoc', 'lookupGrantedDocument', 'isSubmittedGrantCase'],
    },
  },
  sinkEdges: documentEdges('cross-tenant-document-lookup', [
    ['lookupGrantedDocument', 'cross-tenant-document-lookup.ts#lookupPoly'],
    ['lookupGrantedDocument', 'cross-tenant-document-lookup.ts#lookupLegacy'],
  ]),
});

const DOCUMENTS_STAFF_DRAFT = successor(DOCUMENTS_READ_RESTRICTION, {
  id: 'documents-staff-draft-denial-2026-11',
  reason:
    `${STAFF_DRAFT} The reviewed document-read restriction plus the staff draft denial: staff ` +
    'are denied every document of a member draft or a claim without a lifecycle, after the ' +
    'claimant-owner check and before the uploader, scope and grant paths, including the ' +
    'polymorphic uploader entry. Tenant transactions, the case-grant fallback, storage and ' +
    'audit boundaries are unchanged.',
  rebind: {
    [`${DOCUMENTS}/claim-document-access.ts`]: {
      sha256: 'b51256fd3d404f08c550684d218d28eabbc4f9b6c9d550e1b62b6b5c82a8c0ef',
    },
    // Unchanged from the trusted comparator: bound for the bundle, admitted as no unit.
    [`${DOCUMENTS}/agent-document-scope.ts`]: { units: [] },
    [`${DOCUMENTS}/access-policy.ts`]: {
      sha256: 'e3dbde4be395247019c12fe7410fee2c2a84c1eabd8b2a5e6106fe33c9114c68',
      units: ['hasScopedClaimReadAccess', 'isStaffBlockedFromClaim'],
    },
    [`${DOCUMENTS}/document-access-reads.ts`]: {
      sha256: 'adb7578ca3b0b8c8917502cce1bf9d129f100fe9a8a0b90f501bbff1f0644f36',
    },
  },
  add: [
    {
      file: `${DOCUMENTS}/polymorphic-document-access.ts`,
      sha256: '5e7c160ae08689a3dbff11721e351ebe4e6bd9c88b261893bcbf6c9641a4ba8c',
      units: ['canReadPolymorphicDocument'],
    },
  ],
  sinkEdges: documentEdges('polymorphic-document-access', [
    ['canReadPolymorphicDocument', 'claim-document-access.ts#canReadPolymorphicClaimDocument'],
  ]),
});

const STORAGE_READ_AND_RECEIPT = {
  ...successor(DOCUMENTS_STAFF_DRAFT, {
    id: 'storage-read-and-inbound-receipt',
    reason:
      'Owner authorization 2026-11-26 and Astra combined Path-C design r2. Local and durable-grant ' +
      'document reads validate the stored coordinates against the authorized home tenant and row family.',
    rebind: {
      [`${DOCUMENTS}/document-access-reads.ts`]: {
        sha256: '352edfe724962a8ae816973a288134be74ff7723cba9f40e548c38ba3cc5fb6d',
        units: ['readLocalDocumentAccess', 'readCrossGrantDocumentAccess', 'checkedDocumentAccess'],
      },
    },
    add: [
      {
        file: 'apps/web/src/lib/storage/tenant-prefix.ts',
        sha256: '7ae75528a34da81729a028f52603a8b4e8e4d3b6de9b564615465d50408341ae',
        units: ['assertTenantStoragePath', 'splitCanonicalStoragePath'],
      },
      {
        file: `${DOCUMENTS}/document-access-model.ts`,
        sha256: '35ead871895e34c3adcf85a462866f3229759125c3ec8824ab5ceaf26254364d',
        units: ['getPolymorphicStorageFamily', 'getPolymorphicDocumentBucket'],
      },
    ],
    sinkEdges: documentEdges('document-access-reads', [
      ['readCrossGrantDocumentAccess', 'cross-tenant-document-lookup.ts#lookupCrossGrantDoc'],
    ]),
  }),
  requiresStorageReceiptBase: true,
};

const TX_LIFETIME_BRANCH_MANAGER = successor(TX_LIFETIME_STAFF_DRAFT, {
  id: 'tx-lifetime-branch-manager-content-denial-2026-11',
  reason:
    'Owner-approved D1 (SRS v0.9): branch managers have allocation authority only and no ' +
    'document preview, read, download or signed URL. The reviewed entrance veto precedes ' +
    'tenant transactions, local reads and cross-grant fallback. All staff-draft lifetime ' +
    'files, units and sink edges remain; route-owned forbidden auditing is unchanged.',
  rebind: {
    [`${DOCUMENTS}/_core.ts`]: {
      sha256: '6bb91b937859c42300909491703632a5f90118f5d9518bb9aad3cc3dba9fc3e0',
      units: ['getDocumentAccessCore'],
    },
  },
  add: [
    {
      file: `${DOCUMENTS}/branch-manager-document-boundary.ts`,
      sha256: 'eb035356d5c13bb548228c1c054ccb52d21893f81800b04e0c7f08281d6dcb96',
      units: ['deniesClaimDocumentContent'],
    },
  ],
});

const DOCUMENTS_PILOT_AGENT_DENIAL = successor(DOCUMENTS_STAFF_DRAFT, {
  id: 'documents-pilot-agent-denial-2026-12',
  reason:
    'Pilot agent veto before local and cross-grant lookups, bound to the frozen DR postimages.',
  omit: `${DOCUMENTS}/agent-document-scope.ts`,
  rebind: {
    [`${DOCUMENTS}/claim-document-access.ts`]: {
      sha256: '815be98990543dd53017a5baf96ede8fb55dd713990754d0f0285b80e2f959a8',
    },
    [`${DOCUMENTS}/access-policy.ts`]: {
      sha256: '1dba8f28c6f3bd8278c6721f26ff36cd150da4d4c26102ba2271edcc1927cfd1',
    },
    [`${DOCUMENTS}/document-access-reads.ts`]: {
      sha256: 'b570165682d84e208de89ce809bd9db7709a8874d57e7e12cf0e5b81e65f34dd',
      units: ['DOCUMENT_NOT_FOUND', 'readLocalDocumentAccess', 'readCrossGrantDocumentAccess'],
    },
    [`${DOCUMENTS}/polymorphic-document-access.ts`]: {
      sha256: '4ff981d79d69a8ff2586f74a6b42ee8b9fff073e4c3eb44f593ac9ab7b745a8a',
    },
  },
  add: [
    ...TX_LIFETIME_STAFF_DRAFT.files
      .filter(
        ({ file }) =>
          file === `${DOCUMENTS}/cross-tenant-document-lookup.ts` ||
          file === `${DOCUMENTS}/durable-case-grants.ts`
      )
      .map(({ file, sha256 }) => ({ file, sha256, units: [] })),
    {
      file: 'apps/web/src/lib/roles.core.ts',
      sha256: 'bb9619bd7c62fcb879ce5886d77396ecda915b32f84b80f158040654c7c4665b',
      units: [],
    },
  ],
  sinkEdges: documentEdges('document-access-reads', [
    ['readCrossGrantDocumentAccess', 'cross-tenant-document-lookup.ts#lookupCrossGrantDoc'],
  ]),
});

const TX_LIFETIME_PILOT_AGENT_DENIAL = successor(TX_LIFETIME_BRANCH_MANAGER, {
  id: 'tx-lifetime-pilot-agent-denial-2026-12',
  reason:
    'Pilot agent veto and session authority binding before the tenant read. ' +
    'The reviewed grant and handoff units carry forward.',
  rebind: {
    [`${DOCUMENTS}/_core.ts`]: {
      sha256: '6cca4f31e61a6997e8d6aa09bdf3454dc907322dceaea40a26a2de5d5e779e65',
    },
  },
  add: DOCUMENTS_PILOT_AGENT_DENIAL.files
    .filter(({ file }) => !TX_LIFETIME_BRANCH_MANAGER.files.some(entry => entry.file === file))
    .map(({ file, sha256 }) => ({ file, sha256, units: [] })),
});

const W3D = documentW3dSuccessors(DOCUMENTS_PILOT_AGENT_DENIAL, TX_LIFETIME_PILOT_AGENT_DENIAL);

export const C1_ADMISSIONS = deepFreeze([
  ...MEMBER_FENCE_ADMISSIONS,
  DOCUMENTS_READ_RESTRICTION,
  TX_LIFETIME_TRANSITION,
  DOCUMENTS_STAFF_DRAFT,
  STORAGE_READ_AND_RECEIPT,
  TX_LIFETIME_STAFF_DRAFT,
  TX_LIFETIME_BRANCH_MANAGER,
  DOCUMENTS_PILOT_AGENT_DENIAL,
  TX_LIFETIME_PILOT_AGENT_DENIAL,
  ...W3D,
  {
    id: 'draft-handoff-and-airline-stage-2026-11',
    reason:
      `${STAFF_DRAFT} The jurisdiction handoff loads the claim lifecycle and refuses a member ` +
      'draft or a claim without a lifecycle for every role, so no recovery grant is issued on a ' +
      'draft. The ops pool negotiation stage also matches submitted_to_airline, as the shared ' +
      'lifecycle mapping already does. Tenant transactions, grant writes and the ' +
      'transferred-candidate scan are unchanged.',
    files: [
      {
        file: 'packages/domain-claims/src/claims/jurisdiction-handoff-auth.ts',
        sha256: '0c7dba6cfe47dfebd1ca96ab88453b11cab85f4064d5bbb4472c62cd3838ba6e',
        units: ['canInitiateHandoff'],
      },
      {
        file: 'packages/domain-claims/src/claims/jurisdiction-handoff-store.ts',
        sha256: '294ab8f572826fc77eff35421e721a91d08a61dd4250249d8672ba2aef193d2a',
        units: ['loadHandoffClaim'],
      },
      {
        file: 'apps/web/src/features/admin/claims/server/readOpsCenterPool.ts',
        sha256: '939a4cd3ea17619e41e59f087783ea927ca135dbd9555b124cbca03a6a38113d',
        units: ['LIFECYCLE_STATUS_MAP'],
      },
    ],
    sinkEdges: [],
  },
  ACQ2C_CREDENTIAL_HARDENING,
  DE_LOCALE_ADDITION,
  DB_TRANSACTION_POOLER,
  SEC11_TRUSTED_HOSTS,
  SESSION_READ_FAILURE,
  RATE_VERIFICATION_RELEASE_ADMISSION,
  WP10_CLOSED_PILOT,
  WP10_NEUTRAL_OTP_SESSION,
  ACQ2C_BETTER_AUTH_17,
  WP10_CLOSED_PILOT_BETTER_AUTH_17,
]);
