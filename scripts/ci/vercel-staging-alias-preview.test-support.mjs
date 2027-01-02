import assert from 'node:assert/strict';
import test from 'node:test';
import { movePreview } from './vercel-staging-alias-state.mjs';
import { PREVIEW_PROJECT_ID } from './vercel-staging-preview-provider.mjs';

export function testPreviewMoves({ COMMIT, ENV, ALIAS_NAME, TEAM_ID, DEPLOYMENT }) {
  const moveEnv = {
    ...ENV,
    VERCEL_PROJECT_ID: PREVIEW_PROJECT_ID,
    CD_TARGET: 'staging',
    CD_STAGING_PREVIEW_MODE: 'canonical',
    CD_STAGING_PREVIEW_SHA: COMMIT,
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_REF: 'refs/heads/main',
    GITHUB_SHA: COMMIT,
    GITHUB_REPOSITORY: 'interdomestik/interdomestik',
    GITHUB_RUN_ATTEMPT: '1',
    GITHUB_RUN_ID: '13',
    GITHUB_WORKFLOW_REF: 'interdomestik/interdomestik/.github/workflows/cd.yml@refs/heads/main',
    GITHUB_WORKFLOW_SHA: COMMIT,
  };
  const endpoints = { source: DEPLOYMENT, candidate: { id: 'dpl_New' } };
  const moveReceipt = { ...endpoints, alias: ALIAS_NAME, teamId: TEAM_ID };
  const invalidIds = [
    'dpl_x/../../v1/projects',
    'dpl_x?teamId=other',
    'dpl_',
    ['dpl_x'],
    undefined,
  ];
  for (const restoring of [false, true]) {
    for (const side of ['source', 'candidate']) {
      test(`movePreview refuses invalid ${side} IDs before requests (restore=${restoring})`, async t => {
        const request = t.mock.fn();
        const error = { message: 'staging-preview-move-refused' };
        const move = id =>
          movePreview({ ...moveReceipt, [side]: { id } }, restoring, moveEnv, { request });
        await Promise.all(invalidIds.map(id => assert.rejects(move(id), error)));
        assert.equal(request.mock.callCount(), 0);
      });
    }
  }
}
