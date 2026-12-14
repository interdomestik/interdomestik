import { randomBytes } from 'node:crypto';

// Scratch-only envelope fixture: a well-formed v2 request built from a folded journal.
export const hex = char => char.repeat(64);
export const IDENTITY = {
  storeId: 'store-scratch-1',
  door: 'door.scratch.test',
  environment: 'scratch',
};
let counter = 0;

export function buildEnvelope(f, over = {}) {
  const action = over.action ?? 'fence';
  const now = Date.now();
  counter += 1;
  const fenceId = action === 'fence' ? `fence-${counter}` : (f.fenceId ?? 'fence-none');
  const base = {
    version: 2,
    action,
    environment: 'scratch',
    teamId: 'team_scratch',
    projectId: 'prj_scratch',
    door: IDENTITY.door,
    storeId: IDENTITY.storeId,
    generation: f.generation + 1,
    priorState: f.state,
    priorHeadSha256: f.headSha256,
    target: { doorRecordSha256: hex('a'), deploymentId: 'dpl_scratch', configSha256: hex('b') },
    alias: { uid: 'alias_scratch', updatedAt: now - 5000, deploymentId: 'dpl_scratch' },
    fenceId,
    attempt: randomBytes(32).toString('hex'),
    observedAt: now - 1000,
    expiresAt: now + 5 * 60_000,
    continuity: {
      fenceId,
      writersInventorySha256: hex('c'),
      exclusionEvidenceSha256: hex('d'),
      exclusiveFrom: now - 6000,
      exclusiveUntil: now + 6 * 60_000,
    },
  };
  const extra = {
    fence: {
      resolves: f.unresolved,
      drain: {
        evidenceSha256: hex('e'),
        fenceId,
        webEndpoints: ['web-1'],
        workers: [],
        schedulers: [],
        queues: [],
        outstandingWrites: 0,
        inFlightTransactions: 0,
        preparedTransactions: 0,
      },
    },
    contract: {
      manifestSha256: hex('f'),
      deployment: {
        id: 'dpl_scratch',
        hostname: 'scratch-door.vercel.app',
        imageDigest: `sha256:${hex('1')}`,
        buildDigest: `sha256:${hex('2')}`,
        aliasUid: 'alias_scratch',
        aliasUpdatedAt: now - 5000,
      },
      drain: {
        evidenceSha256: hex('e'),
        fenceId,
        webEndpoints: [],
        workers: [],
        schedulers: [],
        queues: [],
        outstandingWrites: 0,
        inFlightTransactions: 0,
        preparedTransactions: 0,
      },
    },
    verify: {},
    restore: { viaDoorRecordSha256: null },
    open: { releaseEvidenceSha256: hex('3') },
  }[action];
  return { ...base, ...extra, ...over.fields };
}
