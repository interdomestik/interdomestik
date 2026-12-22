// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  admin,
  answer,
  approve,
  confirmLocked,
  decided,
  effect,
  installReviewMocks,
  issued,
  item,
  late,
  listId,
  locked,
  mocks,
  pending,
  portal,
  reject,
  shown,
  target,
  view,
} from './review-unit.test-support';
import { at, authorityOf, context, live, tenant } from './portal-unit.test-support';
import { Refusal, type SyntheticEvidence } from './protocol.server';
import { openImportReviewPortal } from './review.server';

installReviewMocks();

describe('admission', () => {
  it('serves only a live tenant admin of a registered tenant', async () => {
    expect(
      openImportReviewPortal(context('s', authorityOf('a', 'tenant_admin', 'other')))
    ).toBeNull();
    for (const role of ['staff', 'admin', 'member', 'agent'])
      expect(
        await portal('session-a', authorityOf('delegate', role)).review({ mode: 'load', ...target })
      ).toEqual({ ok: false, code: 'forbidden' });
    live.mockResolvedValue({ tenantId: tenant, tenantActive: true, sessionActive: false });
    expect(await portal().list({ pendingPage: 1, historyPage: 1 })).toMatchObject({
      code: 'forbidden',
    });
    expect(mocks.readReview).not.toHaveBeenCalled();
    expect(mocks.readReviewLists).not.toHaveBeenCalled();
  });

  it('refuses unknown fields, an uncontrolled reason and an unconfirmed decision', async () => {
    const { retained, proof } = await issued();
    const invalid = [
      portal().review({ mode: 'load', ...target, digest: shown.digest }),
      portal().review({ mode: 'load', ...target, tenant }),
      portal().list({ pendingPage: 0, historyPage: 1 }),
      portal().decide({ ...retained, proof }),
      portal().decide({ ...retained, proof, confirmed: false }),
      portal().decide({ ...retained, proof, confirmed: true, reason: 'duplicate' }),
      portal().outcome({ ...retained, choice: 'rejected' }),
      portal().outcome({ ...retained, choice: 'rejected', reason: 'other' }),
    ];
    for (const result of await Promise.all(invalid))
      expect(result).toEqual({ ok: false, code: 'invalid' });
    expect(await portal().review({ mode: 'load', entity: 'other', listId })).toMatchObject({
      code: 'forbidden',
    });
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});

describe('review and preparation', () => {
  it('discloses evidence facts and opaque tokens only', async () => {
    // The complete answers, so any further field of the evaluated evidence fails here.
    const evidence = {
      approval: 'ready',
      capacity: null,
      rows: [{ position: 1, kind: 'receipt', through: '2040-12-31' }],
    };
    const expiresAt = late.getTime();
    const token = expect.stringMatching(/^\d+\.[0-9a-f]{64}$/u);
    const loaded = await portal().review({ mode: 'load', ...target });
    expect(loaded).toStrictEqual({
      ok: true,
      value: { status: 'pending', item, evidence, view: token, expiresAt },
    });
    if (!loaded.ok || loaded.value.status !== 'pending') throw new Error('expected pending');
    const prepare = { mode: 'prepare', ...target, ...reject, view: loaded.value.view };
    expect(await portal().review(prepare)).toStrictEqual({
      ok: true,
      value: {
        status: 'ready',
        item,
        evidence,
        key: expect.stringMatching(/^[0-9a-f-]{36}$/u),
        intent: expect.stringMatching(/^[0-9a-f]{64}\.[0-9a-f]{64}$/u),
        proof: token,
        expiresAt,
      },
    });
  });

  it('refuses a view of other evidence, another session, another actor or an expired one', async () => {
    const { view: token } = await view();
    const prepare = { mode: 'prepare', ...target, ...reject, view: token };
    for (const patch of [
      { assignmentId: 'replaced' },
      { digest: 'e'.repeat(64) },
      { approval: 'changed' as const },
      { verifier: 'another' },
      { rows: [{ ...shown.rows[0], through: '2026-01-01' }] },
    ]) {
      mocks.readReview.mockResolvedValueOnce(pending(patch));
      expect(await portal().review(prepare)).toEqual({ ok: false, code: 'stale' });
    }
    mocks.readReview.mockResolvedValueOnce(pending({}, late));
    expect(await portal().review(prepare)).toEqual({ ok: false, code: 'stale' });
    expect(await portal('session-b').review(prepare)).toMatchObject({ code: 'stale' });
    expect(await portal('session-a', admin('peer')).review(prepare)).toMatchObject({
      code: 'stale',
    });
    expect(await portal().review(prepare)).toMatchObject({ ok: true });
  });

  it.each([
    ['changed', 'conflict'],
    ['unavailable', 'import_unavailable'],
  ] as const)('offers only a rejection for %s evidence', async (approval, code) => {
    mocks.readReview.mockResolvedValue(pending({ approval }));
    const { view: token } = await view();
    const prepare = { mode: 'prepare', ...target, view: token };
    expect(await portal().review({ ...prepare, ...approve })).toEqual({ ok: false, code });
    expect(await portal().review({ ...prepare, ...reject })).toMatchObject({
      value: { status: 'ready' },
    });
  });
});

describe('decision', () => {
  it('rechecks proof and evidence at the locked list and records one effect', async () => {
    const { retained, proof } = await issued(reject);
    locked();
    expect(await portal().decide({ ...retained, proof, confirmed: true })).toEqual({
      ok: true,
      value: { status: 'recorded', listId, recorded: 'rejected', current: 'rejected' },
    });
    expect(mocks.execute).toHaveBeenCalledOnce();
    expect(mocks.execute.mock.calls[0][2]).toEqual({
      operation: 'decide',
      ...target,
      key: retained.key,
      digest: shown.digest,
      ...reject,
    });
  });

  it.each([
    ['a replaced delegation', { assignmentId: 'replaced' }, at, 'conflict'],
    ['changed evidence', { approval: 'changed' }, at, 'stale'],
    ['an expired proof', {}, late, 'stale'],
  ] as const)('refuses %s found at the locked list', async (_name, patch, now, code) => {
    const { retained, proof } = await issued(reject);
    locked(patch, now);
    expect(await portal().decide({ ...retained, proof, confirmed: true })).toEqual({
      ok: false,
      code,
    });
  });

  it('refuses a proof of another choice, and an expired one, before the attempt', async () => {
    const [yes, no] = [await issued(approve), await issued(reject)];
    expect(
      await portal().decide({ ...yes.retained, proof: no.proof, confirmed: true })
    ).toMatchObject({ code: 'stale' });
    mocks.readReview.mockResolvedValue(pending({}, late));
    expect(
      await portal().decide({ ...yes.retained, proof: yes.proof, confirmed: true })
    ).toMatchObject({ code: 'stale' });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('reports a competing decision as a conflict without an attempt', async () => {
    const { retained, proof } = await issued();
    mocks.readReview.mockResolvedValue(decided);
    expect(await portal().decide({ ...retained, proof, confirmed: true })).toEqual({
      ok: false,
      code: 'conflict',
    });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('answers unknown, never a rollback, once the locked checks have passed', async () => {
    const { retained, proof } = await issued();
    const attempt = { ...retained, proof, confirmed: true };
    mocks.pendingEvidence.mockResolvedValue(shown);
    for (const code of ['conflict', 'forbidden', 'import_unavailable']) {
      mocks.execute.mockImplementationOnce(async (_authority, provider: SyntheticEvidence) => {
        await confirmLocked(provider);
        return { ok: false, code };
      });
      expect(await portal().decide(attempt), code).toEqual({ ok: false, code: 'unknown' });
    }
    mocks.execute.mockResolvedValue({ ok: false, code: 'conflict' });
    expect(await portal().decide(attempt)).toEqual({ ok: false, code: 'conflict' });
    mocks.readRecordedDecision.mockResolvedValueOnce(null).mockResolvedValueOnce(effect);
    expect(await portal().decide(attempt)).toEqual({ ok: true, value: answer });
  });

  it('keeps the outcome unknown when the read after a passed locked check is refused', async () => {
    const { retained, proof } = await issued();
    const attempt = { ...retained, proof, confirmed: true };
    mocks.pendingEvidence.mockResolvedValue(shown);
    // The decision may have committed; its acknowledgement is lost and the principal has ended.
    for (const failure of [new Refusal('forbidden'), new Error('connection lost')]) {
      mocks.execute.mockImplementationOnce(async (_authority, provider: SyntheticEvidence) => {
        await confirmLocked(provider);
        return { ok: false, code: 'import_unavailable' };
      });
      mocks.readRecordedDecision.mockResolvedValueOnce(null).mockRejectedValueOnce(failure);
      expect(await portal().decide(attempt)).toEqual({ ok: false, code: 'unknown' });
    }
    // Without a passed check this request wrote nothing, so the refused read is the answer.
    mocks.execute.mockResolvedValueOnce({ ok: false, code: 'conflict' });
    mocks.readRecordedDecision
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Refusal('forbidden'));
    expect(await portal().decide(attempt)).toEqual({ ok: false, code: 'forbidden' });
  });

  it('never calls an own decision with a hidden receipt a conflict', async () => {
    const { retained, proof } = await issued();
    mocks.readReview.mockResolvedValue({ ...decided, hidden: true });
    expect(await portal().decide({ ...retained, proof, confirmed: true })).toEqual({
      ok: false,
      code: 'unknown',
    });
    // Renewal and review answer the authorized current state, without that internal fact.
    for (const input of [
      { mode: 'renew', ...retained },
      { mode: 'load', ...target },
    ])
      expect(await portal().review(input)).toStrictEqual({ ok: true, value: decided });
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});
