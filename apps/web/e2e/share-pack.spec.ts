/**
 * Share Pack API E2E Tests
 *
 * Tests share pack creation and access using seeded document IDs.
 * Uses API-only approach without direct DB connections from test process.
 */
import { expect, test } from '../e2e-mac/closed-services.fixture';
import { getProjectUrlInfo } from './fixtures/auth.project';
import { sessionWriteHeaders } from './fixtures/session-write-headers';
import { signInAs } from './gate/nine-role-actor';

// Use hardcoded document IDs from seed (ks-workflow-pack.ts lines 263, 277)
const SEEDED_KS_DOC_IDS = ['doc-ks-1', 'doc-ks-2'];
const SEEDED_MK_DOC_IDS = ['doc-mk-1'];

// A valid pack response contains a bearer token.
test.use({ trace: 'off' });

test.describe('Share Pack API', () => {
  test('should create and access a share pack', async ({ request, adminPage }, testInfo) => {
    // 1. Create Share Pack using project-aware document IDs
    const isMk = testInfo.project.name.includes('mk');
    const docIds = isMk ? SEEDED_MK_DOC_IDS : SEEDED_KS_DOC_IDS;

    const createRes = await adminPage.request.post('/api/share-pack', {
      headers: sessionWriteHeaders(getProjectUrlInfo(testInfo).origin),
      data: { documentIds: docIds },
    });

    expect(createRes.status()).toBe(200);
    const { token, packId } = await createRes.json();
    expect(token).toBeTruthy();
    expect(packId).toBeTruthy();

    // 2. Access Share Pack (Public Access)
    const accessRes = await request.get(`/api/share-pack?token=${token}`);
    expect(accessRes.status()).toBe(200);
    const accessData = await accessRes.json();
    expect(accessData.documents).toHaveLength(docIds.length);
    expect(accessData.packId).toBe(packId);

    // 3. Test with invalid token
    const invalidTokenRes = await request.get('/api/share-pack?token=invalid-token-xyz');
    expect(invalidTokenRes.status()).toBe(404);

    // Exercise the same eligible documents with the authenticated agent role.
    await signInAs(adminPage, testInfo, isMk ? 'MK_AGENT' : 'KS_AGENT', '10.0.76.51');
    const { origin } = getProjectUrlInfo(testInfo, null);
    for (const documentIds of [
      [docIds[0]],
      [docIds[0], docIds[0]],
      [docIds[0], 'dr-missing-share-document'],
    ]) {
      const refused = await adminPage.request.post(`${origin}/api/share-pack`, {
        headers: sessionWriteHeaders(origin),
        data: { documentIds },
      });
      expect(refused.status()).toBe(403);
      expect((await refused.text()) === '{"error":"Invalid IDs"}').toBe(true);
    }

    // A valid bearer token admits the recipient even with an agent session.
    const redeemed = await adminPage.request.get(`${origin}/api/share-pack?token=${token}`);
    expect(redeemed.status()).toBe(200);
    const agentPack = await redeemed.json();
    expect(agentPack.packId === packId).toBe(true);
    expect(agentPack.documents.length).toBe(docIds.length);
  });

  test('should fail with invalid documentIds', async ({ adminPage }, testInfo) => {
    const res = await adminPage.request.post('/api/share-pack', {
      headers: sessionWriteHeaders(getProjectUrlInfo(testInfo).origin),
      data: { documentIds: [] },
    });
    expect(res.status()).toBe(400);
  });

  test('should fail with non-existent documentIds', async ({ adminPage }, testInfo) => {
    const res = await adminPage.request.post('/api/share-pack', {
      headers: sessionWriteHeaders(getProjectUrlInfo(testInfo).origin),
      data: { documentIds: ['non-existent-doc-id-1', 'non-existent-doc-id-2'] },
    });
    // Should return 403 (forbidden) since the docs don't belong to tenant
    expect(res.status()).toBe(403);
  });
});
