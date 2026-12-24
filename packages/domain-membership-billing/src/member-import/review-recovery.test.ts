// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  admin,
  answer,
  approve,
  decided,
  effect,
  installReviewMocks,
  issued,
  late,
  listId,
  locked,
  mocks,
  pending,
  portal,
  reject,
  target,
} from './review-unit.test-support';
import { Refusal } from './protocol.server';

installReviewMocks();

describe('recovery', () => {
  it('returns the exact receipt to all callers without evidence, proof or a write', async () => {
    const { retained } = await issued();
    mocks.readReview.mockClear();
    mocks.readRecordedDecision.mockResolvedValue({ ...effect, current: 'revoked' });
    const expired = `1.${'a'.repeat(64)}`;
    for (const result of [
      await portal().outcome(retained),
      await portal().review({ mode: 'renew', ...retained }),
      await portal().decide({ ...retained, proof: expired, confirmed: true }),
    ])
      expect(result).toEqual({ ok: true, value: { ...answer, current: 'revoked' } });
    expect(mocks.readReview).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('refuses a changed list, choice, reason, key, session or actor before a receipt read', async () => {
    const { retained } = await issued(reject);
    const changed = [
      portal().outcome({ ...retained, listId: 'list-2' }),
      portal().outcome({ ...retained, reason: 'proof_invalid' }),
      portal().outcome({ ...target, ...approve, key: retained.key, intent: retained.intent }),
      portal().outcome({ ...retained, key: '00000000-0000-4000-8000-000000000000' }),
      portal('session-b').outcome(retained),
      portal('session-a', admin('peer')).outcome(retained),
    ];
    for (const result of await Promise.all(changed))
      expect(result).toEqual({ ok: false, code: 'conflict' });
    expect(mocks.readRecordedDecision).not.toHaveBeenCalled();
  });

  it('never reads an absent, incomplete or failed lookup as a rollback', async () => {
    const { retained } = await issued();
    expect(await portal().outcome(retained)).toEqual({
      ok: true,
      value: { status: 'unknown', viewer: expect.any(String) },
    });
    for (const failure of [new Error('connection lost'), new Refusal('conflict')]) {
      mocks.readRecordedDecision.mockRejectedValueOnce(failure);
      expect(await portal().outcome(retained)).toEqual({ ok: false, code: 'unknown' });
    }
    mocks.readRecordedDecision.mockRejectedValueOnce(new Refusal('forbidden'));
    expect(await portal().outcome(retained)).toEqual({ ok: false, code: 'forbidden' });
  });

  it('renews an expired attempt under its key and needs a new confirmation', async () => {
    const { retained, proof } = await issued(reject);
    mocks.readReview.mockResolvedValue(pending({}, late));
    const renewed = await portal().review({ mode: 'renew', ...retained });
    if (!renewed.ok || renewed.value.status !== 'ready') throw new Error('expected ready');
    expect(renewed.value).toMatchObject({ key: retained.key, intent: retained.intent });
    expect(renewed.value.proof).not.toBe(proof);
    expect(mocks.execute).not.toHaveBeenCalled();
    locked({}, late);
    expect(
      await portal().decide({ ...retained, proof: renewed.value.proof, confirmed: true })
    ).toMatchObject({ ok: true });
    mocks.readReview.mockResolvedValue(pending({ assignmentId: 'replaced' }));
    expect(await portal().review({ mode: 'renew', ...retained })).toMatchObject({
      code: 'conflict',
    });
  });

  it('shows a peer decision as terminal state, and an own late commit as recorded', async () => {
    const { retained } = await issued();
    mocks.readReview.mockResolvedValue(decided);
    expect(await portal().review({ mode: 'renew', ...retained })).toEqual({
      ok: true,
      value: { ...decided, viewer: expect.any(String) },
    });
    mocks.readRecordedDecision.mockResolvedValueOnce(null).mockResolvedValueOnce(effect);
    expect(await portal().review({ mode: 'renew', ...retained })).toEqual({
      ok: true,
      value: answer,
    });
  });
});
