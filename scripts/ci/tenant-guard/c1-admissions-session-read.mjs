// Reviewed C1 admission for the session-read failure change (see c1-admissions.mjs for the
// all-or-nothing semantics). Owner R-37 authorization and approval of this unit list, 2026-11-21
// ("Po, autorizoj"); design approved by independent review, design round 4; code head 97468bb8c.
const WEB = 'apps/web/src';

const SESSION_READ_FAILURE = {
  id: 'session-read-failure-2026-11',
  reason:
    'Reviewed session readers: Next control flow propagates, a clean absence stays null, and an ' +
    'operational session-read failure rejects with a typed error instead of becoming anonymous. ' +
    'Admin overview keeps its session-derived tenant and one credential-bearing retry through the ' +
    'request-scoped reader. Tenant authority minting, shell cache state and denials are unchanged.',
  files: [
    {
      file: `${WEB}/lib/auth.server.ts`,
      sha256: '7c070775bfbfd44cdc19a05832e2a2532905c5c550d367cbfaa0d16f033a3ea3',
      units: ['resolveSessionInner'],
    },
    {
      file: `${WEB}/lib/session-read.server.ts`,
      sha256: 'b72ba8f5b4b2262eeca54afd3d33e98f95f8e38b5b4bf5e1b84483737445f206',
      units: [
        'SESSION_READ_FAILED',
        'isSessionReadFailure',
        'throwSessionReadFailure',
        'hasSessionHint',
        'fetchSessionOnce',
        'fetchSessionWithRetry',
      ],
    },
    {
      file: `${WEB}/app/[locale]/admin/overview/page.tsx`,
      sha256: 'd6a26a431e1ef1cc9e7f949cd49a0d601d2f036cac09b5faff888abcc35a285b',
      units: ['AdminOverviewPage'],
    },
  ],
  sinkEdges: [
    {
      file: `${WEB}/app/[locale]/admin/overview/page.tsx`,
      unit: 'AdminOverviewPage',
      sink: `${WEB}/features/admin/overview/server/get-admin-overview-data.ts#getAdminOverviewData`,
    },
  ],
};

// Owner approval 2026-12-26 for the two admissions below ("3 yes": proposal A of the Ops Center and the
// page links of the admin case list). They are independent: each activates only on its own bytes.
const CLAIMS = `${WEB}/features/admin/claims`;
const OPS_PAGE = `${CLAIMS}/components/ops/OpsCenterPage.tsx`;
const OPS_DATA = `${CLAIMS}/server/getOpsCenterData.ts`;
const CLAIM_STATS = `${CLAIMS}/server/getAdminClaimStats.ts`;

const OPS_CENTER_READ_FAILURE = {
  id: 'ops-center-read-failure-2026-12',
  reason:
    'Reviewed Ops Center readers: a failed pool read is returned as a failure instead of an ' +
    'empty queue, a role without ops scope is refused before any read, and the page shows no error ' +
    'text or stack. Tenant source, role checks, predicates and the order of the sequential tenant ' +
    'transactions are unchanged.',
  files: [
    {
      file: OPS_PAGE,
      sha256: '76dc5383c67a05426edab6779eb979caf85f4db96620ec2425e970fdd3d5b914',
      units: ['OpsCenterPage'],
    },
    {
      file: OPS_DATA,
      sha256: '795cae616fd3f5b31cc60e6d1b77f5ecd1b6f1efe7ef6627ff605faf4bd1f1a7',
      units: ['getOpsCenterData'],
    },
  ],
  sinkEdges: [
    {
      file: OPS_DATA,
      unit: 'getOpsCenterData',
      sink: `${CLAIMS}/server/loadOpsCenterPool.ts#loadOpsCenterPool`,
    },
    { file: OPS_DATA, unit: 'getOpsCenterData', sink: `${CLAIM_STATS}#getAdminClaimStats` },
    { file: OPS_PAGE, unit: 'OpsCenterPage', sink: `${OPS_DATA}#getOpsCenterData` },
  ],
};

const CLAIMS_PAGE = `${CLAIMS}/components/AdminClaimsV2Page.tsx`;

const ADMIN_CASE_PAGES = {
  id: 'admin-case-pages-2026-12',
  reason:
    'Admin case list gets previous and next links and answers an address beyond the end with the ' +
    "last page. The tenant stays the session's own; the loader call, the roles and the refusal are " +
    'unchanged.',
  files: [
    {
      file: CLAIMS_PAGE,
      sha256: '008efb83aca607e90faf52842c1f03a06294bb84754f41e17fbe44099aecc5db',
      units: ['AdminClaimsV2Page'],
    },
  ],
  sinkEdges: [
    {
      file: CLAIMS_PAGE,
      unit: 'AdminClaimsV2Page',
      sink: `${CLAIMS}/server/getAdminClaimsV2.ts#getAdminClaimsV2`,
    },
    { file: CLAIMS_PAGE, unit: 'AdminClaimsV2Page', sink: `${OPS_PAGE}#OpsCenterPage` },
  ],
};

export const READ_ADMISSIONS = [SESSION_READ_FAILURE, OPS_CENTER_READ_FAILURE, ADMIN_CASE_PAGES];
