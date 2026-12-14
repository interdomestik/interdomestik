// A1-DG. Frozen A1 PR1: 62fc11230015fc8c0a09679482a83972182f542e.
const reset = 'packages/database/src/staging-pg17-reset';
const authority = `${reset}/authority.ts`;
const drop = `${reset}/drop.ts`;
const evidence = `${reset}/evidence.ts`;
const index = `${reset}/index.ts`;
const provenance = `${reset}/provenance.ts`;
const session = `${reset}/session.ts`;

export const A1_RESET_ADMISSION = {
  id: 'a1-disposable-pg17-reset',
  reason:
    'The seed-only reset uses one disposable client and one bound transaction. These callers ' +
    'read reset evidence, perform the reviewed drops and prepare the commit through that transaction.',
  files: [
    {
      file: authority,
      sha256: '9ff5d51084aa0940f31ea642694dcb0d1dca49e1cf70f636c19d04fc86b162db',
      units: [],
    },
    {
      file: `${reset}/catalog.ts`,
      sha256: '672ee65ec911debaf8ba6e2b14e17812dc2e3ba41ccf0418843154bee02e6be9',
      units: [],
    },
    {
      file: `${reset}/closure.ts`,
      sha256: '7af255c98e3533452bbc7c8fdc431bf020d5232e6516b57a2343746d73d738c0',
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
      sha256: '07ecd0e799f11d46958713946d1ff776312bd77726d239cc14ecad20905deb61',
      units: ['readResetEvidence'],
    },
    {
      file: index,
      sha256: 'dbb0aeb1b65ac6180eb54d7330f145dccbbd2daff51d91528cf9cf60ca98bce9',
      units: ['resetInTransaction', 'prepareResetCommit', 'runDisposablePg17Reset'],
    },
    {
      file: `${reset}/inventory.ts`,
      sha256: 'e91e25f194ddf84ac4979f210247f5646988fca63a36101d8e4601cc4514768e',
      units: [],
    },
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
