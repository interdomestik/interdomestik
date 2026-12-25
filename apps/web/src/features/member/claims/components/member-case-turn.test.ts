import {
  deriveCaseCompanionNextStep,
  type PublicInformationRequest,
} from '@interdomestik/domain-claims';
import { describe, expect, it } from 'vitest';

import { memberCaseTurnStatus, resolveMemberCaseTurn } from './member-case-turn';

function request(overrides: Partial<PublicInformationRequest> = {}): PublicInformationRequest {
  return {
    requestId: 'request-1',
    requestedInformation: 'Repair estimate',
    explanationForMember: 'For the comparison',
    dueAt: '2026-12-29T11:00:00.000Z',
    status: 'open',
    fulfilledAt: null,
    fulfilledDocumentId: null,
    slaPosture: 'incomplete',
    createdAt: '2026-12-22T10:00:00.000Z',
    evidence: [],
    progress: 'awaiting_evidence',
    ...overrides,
  };
}

describe('resolveMemberCaseTurn', () => {
  it('gives the member the open request with the earliest stored date', () => {
    const early = request({ requestId: 'early', dueAt: '2026-12-27T11:00:00.000Z' });
    const sent = request({
      requestId: 'sent',
      dueAt: '2026-12-01T11:00:00.000Z',
      progress: 'submitted',
    });
    expect(resolveMemberCaseTurn([request(), sent, early])).toEqual({
      kind: 'member',
      request: early,
    });
  });

  it('orders equal dates by id, as the read for the home does', () => {
    const turn = resolveMemberCaseTurn([request({ requestId: 'b' }), request({ requestId: 'a' })]);
    expect(turn).toMatchObject({ request: { requestId: 'a' } });
  });

  it.each(['submitted', 'acknowledged'] as const)(
    'gives the office the open request once a document is %s',
    progress => {
      expect(resolveMemberCaseTurn([request({ progress })])).toMatchObject({ kind: 'office' });
    }
  );

  it('leaves the turn to the state of the case without an open request', () => {
    expect(resolveMemberCaseTurn([])).toEqual({ kind: 'lifecycle' });
    expect(resolveMemberCaseTurn([request({ status: 'fulfilled' })])).toEqual({
      kind: 'lifecycle',
    });
  });

  it('never turns a failed read into "nothing asked"', () => {
    expect(resolveMemberCaseTurn(null)).toEqual({ kind: 'unread' });
  });
});

describe('memberCaseTurnStatus', () => {
  const lifecycle = { kind: 'lifecycle' } as const;
  it.each([
    ['draft', 'you', 'turn'],
    ['submitted', 'office', 'waiting'],
    ['verification', 'office', 'waiting'],
    ['negotiation', 'other', 'waiting'],
    ['court', 'other', 'waiting'],
    ['resolved', 'closed', 'done'],
    ['rejected', 'closed', 'done'],
  ] as const)('shows a case in %s as %s', (status, label, tone) => {
    const withDate = deriveCaseCompanionNextStep({ status, latestUpdateAt: new Date(0) });
    const withoutDate = deriveCaseCompanionNextStep({ status });
    expect(memberCaseTurnStatus(lifecycle, withDate)).toEqual({ label, tone });
    expect(memberCaseTurnStatus(lifecycle, withoutDate)).toEqual({ label, tone });
  });

  it('lets an open request and a failed read outrank the state of the case', () => {
    const step = deriveCaseCompanionNextStep({ status: 'evaluation' });
    expect(memberCaseTurnStatus({ kind: 'member', request: request() }, step).label).toBe('you');
    expect(memberCaseTurnStatus({ kind: 'office', request: request() }, step).label).toBe('office');
    expect(memberCaseTurnStatus({ kind: 'unread' }, step)).toEqual({
      label: 'unknown',
      tone: 'attention',
    });
  });
});
