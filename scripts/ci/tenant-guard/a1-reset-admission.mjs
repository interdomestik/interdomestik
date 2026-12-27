const reset = 'packages/database/src/staging-pg17-reset';
const authority = `${reset}/authority.ts`;
const drop = `${reset}/drop.ts`;
const evidence = `${reset}/evidence.ts`;
const index = `${reset}/index.ts`;
const provenance = `${reset}/provenance.ts`;
const session = `${reset}/session.ts`;
const protectedReset = `${reset}/protected.ts`;
const readback = `${reset}/readback.ts`;
const transaction = `${reset}/transaction.ts`;

export const A1_RESET_PREFIX = `${reset}/`;

function resetCoreFiles(pins) {
  return [
    {
      file: authority,
      sha256: pins.authority,
      units: [],
    },
    {
      file: `${reset}/catalog.ts`,
      sha256: pins.catalog,
      units: [],
    },
    {
      file: `${reset}/closure.ts`,
      sha256: pins.closure,
      units: [],
    },
    {
      file: `${reset}/contract.ts`,
      sha256: '40211a0cbc430376c4b48967ccb9ea7fd388374c05575872282c2572ab661359',
      units: [],
    },
    {
      file: `${reset}/dependency-plan.ts`,
      sha256: 'f83836d674eb623c4e86125b084afa8878467db1e8cc80ca74c06f4cea1ccbf2',
      units: [],
    },
    {
      file: drop,
      sha256: 'dfd9261ec5cfd4b1c457c0ea8b3956b2afe85c80bbc5a6725eba773d3a01cbac',
      units: ['dropRoots', 'dropResetObjects'],
    },
    {
      file: evidence,
      sha256: pins.evidence,
      units: ['readResetEvidence'],
    },
    {
      file: index,
      sha256: pins.index,
      units: pins.indexUnits,
    },
    {
      file: `${reset}/inventory.ts`,
      sha256: 'e91e25f194ddf84ac4979f210247f5646988fca63a36101d8e4601cc4514768e',
      units: [],
    },
  ];
}

// A1-DG. Frozen A1 PR1: d15a47f700a741ce3d122d32b859e995c7688210.
export const A1_RESET_ADMISSION = {
  id: 'a1-disposable-pg17-reset',
  reason:
    'The seed-only reset uses one disposable client and one bound transaction. These callers ' +
    'read reset evidence, perform the reviewed drops and prepare the commit through that transaction.',
  files: [
    ...resetCoreFiles({
      authority: '9ff5d51084aa0940f31ea642694dcb0d1dca49e1cf70f636c19d04fc86b162db',
      catalog: 'a29c99766196d86ba9f85c4f2cd5de064889591b2028bf81bfafadc3f5761a03',
      closure: '7af255c98e3533452bbc7c8fdc431bf020d5232e6516b57a2343746d73d738c0',
      evidence: '07ecd0e799f11d46958713946d1ff776312bd77726d239cc14ecad20905deb61',
      index: '18db4dbe87cba8a14cc6cc5dfb18323b1f44bedc522f465ddbba792c0bcfbbde',
      indexUnits: ['resetInTransaction', 'prepareResetCommit', 'runDisposablePg17Reset'],
    }),
    {
      file: provenance,
      sha256: 'd169289f91b8d78164da6bdc6f5f4b2bb459432832b1bd0b0f659e33bdef45d3',
      units: ['fingerprintTable', 'readResetProvenance'],
    },
    {
      file: session,
      sha256: 'dae5b01e129ba587bf226d678988d46bb22d8a2df7a79581d8b6cd472ad4dd7c',
      units: [],
    },
  ],
  contracts: [
    {
      file: authority,
      unit: 'asRoutineOwner',
      kinds: { 'connection-control': 2 },
      sha256: '635b2f3f61582d449976ccbab1aaf4443019a4259e14930d5e7ead59c4662d4c',
      reason: 'Enters and resets the routine-owner role inside the reset transaction.',
    },
    {
      file: provenance,
      unit: 'readColumns',
      kinds: { 'connection-control': 1 },
      sha256: '8984d418478672c0c708068f5e5b0c149800b4075dff30b0ac154c4ba4d0faaf',
      reason: 'Reads column metadata for the sealed before-and-after table fingerprints.',
    },
    {
      file: session,
      unit: 'boundResetTransaction',
      kinds: { 'connection-control': 1 },
      sha256: '4d57f83af35eb9a5ee6db55a882697134b9767a6af019d6996920315d38725f2',
      reason: 'Sets the transaction-local posture for the bound disposable session.',
    },
  ],
  sinkEdges: [
    { file: drop, unit: 'dropRoots', sink: `${authority}#asRoutineOwner` },
    { file: drop, unit: 'dropResetObjects', sink: `${drop}#dropRoots` },
    { file: index, unit: 'resetInTransaction', sink: `${session}#boundResetTransaction` },
    { file: index, unit: 'resetInTransaction', sink: `${evidence}#readResetEvidence` },
    { file: index, unit: 'resetInTransaction', sink: `${drop}#dropResetObjects` },
    { file: index, unit: 'prepareResetCommit', sink: `${index}#resetInTransaction` },
    { file: index, unit: 'runDisposablePg17Reset', sink: `${index}#prepareResetCommit` },
    { file: provenance, unit: 'fingerprintTable', sink: `${provenance}#readColumns` },
    { file: provenance, unit: 'readResetProvenance', sink: `${provenance}#fingerprintTable` },
    { file: evidence, unit: 'readResetEvidence', sink: `${provenance}#readResetProvenance` },
  ],
  seedImport: {
    file: index,
    specifier: '../disposable-client',
    target: 'packages/database/src/disposable-client.ts',
  },
};

// A1-DG2. Frozen A1 PR3: 22b90a23493ff008f558d8b56dc4d9cd4f6726b2.
export const A1_RESET_SUCCESSOR_ADMISSION = {
  id: 'a1-protected-pg17-reset',
  reason:
    'The reset core shares the reviewed transaction across disposable and protected execution. ' +
    'Protected readback independently verifies the result on its own bound read-only transaction.',
  files: [
    ...resetCoreFiles({
      authority: 'b4061568c8b6ae2200c9a7ea3c236b71c936f3b64d7c44d0f8be6fe7f211f3fc',
      catalog: '8ae68ab2e1f5793120d25142404992750322cbba60d1bde5edda57d8ec919404',
      closure: '7963f493b573998f1ede551f86908ca314fcad056bd0681182a060a3f62ee710',
      evidence: '59f14252523da30816c0e38a426af90bf1c8fb787e161d3871075681bd9fc99f',
      index: '950848af8c9aa9804c5e14d36f558a04b1ce534af7c9ab785718fe3cd069bce4',
      indexUnits: ['prepareResetCommit', 'runDisposablePg17Reset'],
    }),
    {
      file: protectedReset,
      sha256: 'a76f8cf8039974d58ebe6f180ed256624a7d54ceb6d1917243af3e8c5188ff5b',
      units: ['runProtectedReset'],
    },
    {
      file: provenance,
      sha256: 'd169289f91b8d78164da6bdc6f5f4b2bb459432832b1bd0b0f659e33bdef45d3',
      units: ['fingerprintTable', 'readResetProvenance'],
    },
    {
      file: readback,
      sha256: '80436b719237903117ca1aa29c81ba318a2804342c822596b57d65fce4b95824',
      units: ['readPostState', 'readProtectedReset'],
    },
    {
      file: session,
      sha256: 'b56718c79f51a8905cb017cadb74fd02698aa55411c95cb78992f95e26b1e2ff',
      units: [],
    },
    {
      file: transaction,
      sha256: '229d15eb8d4800d73cfc667c607e8c9708a1dc48ea096abc4a6f4fb1409b324e',
      units: ['resetInTransaction'],
    },
  ],
  contracts: [
    {
      file: authority,
      unit: 'asRoutineOwner',
      kinds: { 'connection-control': 2 },
      sha256: '635b2f3f61582d449976ccbab1aaf4443019a4259e14930d5e7ead59c4662d4c',
      reason: 'Enters and resets the routine-owner role inside the reset transaction.',
    },
    {
      file: provenance,
      unit: 'readColumns',
      kinds: { 'connection-control': 1 },
      sha256: '8984d418478672c0c708068f5e5b0c149800b4075dff30b0ac154c4ba4d0faaf',
      reason: 'Reads column metadata for the sealed before-and-after table fingerprints.',
    },
    {
      file: session,
      unit: 'boundResetTransaction',
      kinds: { 'connection-control': 1 },
      sha256: 'dd4f5a00f2c28550d7b1317ecd3008b7500c272e82b15b3664f3821e9c04a3f6',
      reason: 'Sets the executor transaction posture before registration and locking.',
    },
    {
      file: readback,
      unit: 'boundReader',
      kinds: { 'connection-control': 1 },
      sha256: '7ce6e9fd5bb9b91dad7a130ce50b26b978bf62e4b72a5545030e175c2b2b7141',
      reason: 'Sets the posture of the independently bound read-only verification transaction.',
    },
  ],
  sinkEdges: [
    { file: drop, unit: 'dropRoots', sink: `${authority}#asRoutineOwner` },
    { file: drop, unit: 'dropResetObjects', sink: `${drop}#dropRoots` },
    { file: evidence, unit: 'readResetEvidence', sink: `${provenance}#readResetProvenance` },
    { file: index, unit: 'prepareResetCommit', sink: `${session}#boundResetTransaction` },
    { file: index, unit: 'prepareResetCommit', sink: `${transaction}#resetInTransaction` },
    { file: index, unit: 'runDisposablePg17Reset', sink: `${index}#prepareResetCommit` },
    { file: protectedReset, unit: 'runProtectedReset', sink: `${session}#boundResetTransaction` },
    { file: protectedReset, unit: 'runProtectedReset', sink: `${transaction}#resetInTransaction` },
    { file: protectedReset, unit: 'runProtectedReset', sink: `${readback}#readPostState` },
    { file: provenance, unit: 'fingerprintTable', sink: `${provenance}#readColumns` },
    { file: provenance, unit: 'readResetProvenance', sink: `${provenance}#fingerprintTable` },
    { file: readback, unit: 'readPostState', sink: `${provenance}#readResetProvenance` },
    { file: readback, unit: 'readProtectedReset', sink: `${readback}#boundReader` },
    { file: readback, unit: 'readProtectedReset', sink: `${readback}#readPostState` },
    { file: readback, unit: 'readProtectedReset', sink: `${evidence}#readResetEvidence` },
    { file: transaction, unit: 'resetInTransaction', sink: `${evidence}#readResetEvidence` },
    { file: transaction, unit: 'resetInTransaction', sink: `${drop}#dropResetObjects` },
  ],
  seedImport: A1_RESET_ADMISSION.seedImport,
};

// Each reviewed office image has the complete DG file set and the same units,
// seed import, contracts and sinks. A catalog or closure alone is not an image.
function officeImage(authorityDigest, catalog, closure) {
  const changes = new Map([
    [authority, authorityDigest],
    [`${reset}/catalog.ts`, catalog],
    [`${reset}/closure.ts`, closure],
  ]);
  return {
    ...A1_RESET_ADMISSION,
    files: A1_RESET_ADMISSION.files.map(entry => ({
      ...entry,
      sha256: changes.get(entry.file) ?? entry.sha256,
    })),
  };
}

export const OFFICE_RESET_IMAGES = [
  officeImage(
    'd4b259a3bb9153687863df5b0b96aaa4f29f9c9e67fcaf9de00713c3791a5782',
    '92f54a5c359f54d4582612424544ea518dceb17b34c49e2f5989595d582c00fb',
    '7af255c98e3533452bbc7c8fdc431bf020d5232e6516b57a2343746d73d738c0'
  ),
  officeImage(
    'd4b259a3bb9153687863df5b0b96aaa4f29f9c9e67fcaf9de00713c3791a5782',
    'b04da803a55e36e5f9ddf2b02f45f52597ae45de4cc43327bf1cf1e04176b6c3',
    '7af255c98e3533452bbc7c8fdc431bf020d5232e6516b57a2343746d73d738c0'
  ),
];
