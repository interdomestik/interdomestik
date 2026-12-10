import { authorizedSession, STAFF_A } from '@/test/safe-action-harness';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  capture: vi.fn(),
  fields: vi.fn(),
  authorities: vi.fn(),
  correspondence: vi.fn(),
  citationNames: vi.fn(),
  summary: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@sentry/nextjs', () => ({ captureException: mocks.capture }));
vi.mock('@interdomestik/domain-claims/claims/green-card-case-fields', () => ({
  getGreenCardCaseFields: mocks.fields,
}));
vi.mock('@interdomestik/domain-claims/claims/case-authorities', () => ({
  listCaseAuthorities: mocks.authorities,
}));
vi.mock('@interdomestik/domain-claims/claims/correspondence-read', () => ({
  listClaimCorrespondence: mocks.correspondence,
  listRegisterCitationNames: mocks.citationNames,
  getClaimCorrespondenceSummary: mocks.summary,
  REGISTER_CITATION_BATCH_SIZE: 1_004,
}));

import { readBranchCorrespondenceSummary, readStaffCaseRegister } from './case-register-read';

describe('case register reads', () => {
  beforeEach(() => vi.clearAllMocks());

  it('records an unexpected read failure and answers with a typed failure', async () => {
    const failure = new Error('read failed', {
      cause: { code: '57014', parameters: ['Synthetic insurance reference'] },
    });
    mocks.fields.mockResolvedValue({ ok: true, fields: {} });
    mocks.authorities.mockRejectedValue(failure);
    mocks.correspondence.mockResolvedValue({ ok: false, code: 'forbidden' });

    const [fields, authorities, correspondence] = await readStaffCaseRegister(null, null, 'c1');

    expect(fields).toEqual({ ok: true, fields: {} });
    expect(authorities).toEqual({ ok: false, code: 'INTERNAL_SERVER_ERROR' });
    expect(correspondence).toEqual({ ok: false, code: 'forbidden' });
    expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(
      new Error('Unexpected case register read failure (SQLSTATE 57014)')
    );
    expect(mocks.capture.mock.calls[0]?.[0]).not.toHaveProperty('cause');
  });

  it('does not record a domain refusal of the branch summary', async () => {
    mocks.summary.mockResolvedValue({ ok: false, code: 'forbidden' });
    expect(await readBranchCorrespondenceSummary(null, null, 'c1')).toEqual({
      ok: false,
      code: 'forbidden',
    });
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it('skips citation lookup when both register reads deny access', async () => {
    const denied = { ok: false, code: 'forbidden' };
    mocks.fields.mockResolvedValue(denied);
    mocks.authorities.mockResolvedValue(denied);
    mocks.correspondence.mockResolvedValue(denied);

    await expect(readStaffCaseRegister(null, null, 'c1')).resolves.toEqual([
      denied,
      denied,
      denied,
      { ok: true, documents: [] },
    ]);
    expect(mocks.citationNames).not.toHaveBeenCalled();
  });

  it.each([
    ['case authorities', { ok: true, authorities: [{ evidenceDocumentId: 'authority-doc' }] }],
    [
      'correspondence',
      { ok: true, entries: [{ receivedDocumentIds: ['received-doc'], sharedDocumentIds: [] }] },
    ],
  ] as const)(
    'loads citations from permitted %s when the other read is denied',
    async (allowed, result) => {
      const denied = { ok: false, code: 'forbidden' };
      const authorities = allowed === 'case authorities' ? result : denied;
      const correspondence = allowed === 'correspondence' ? result : denied;
      mocks.fields.mockResolvedValue({ ok: true, fields: {} });
      mocks.authorities.mockResolvedValue(authorities);
      mocks.correspondence.mockResolvedValue(correspondence);
      mocks.citationNames.mockResolvedValue({ ok: true, documents: [] });

      const [, authorityResult, correspondenceResult] = await readStaffCaseRegister(
        null,
        null,
        'c1'
      );

      expect(authorityResult).toEqual(authorities);
      expect(correspondenceResult).toEqual(correspondence);
      expect(mocks.citationNames).toHaveBeenCalledExactlyOnceWith(null, null, {
        claimId: 'c1',
        documentIds: [allowed === 'case authorities' ? 'authority-doc' : 'received-doc'],
      });
    }
  );

  it('resolves distinct authority and current-page citations in one read', async () => {
    const documents = [{ id: 'older', name: 'Older cited evidence.pdf' }];
    mocks.fields.mockResolvedValue({ ok: true, fields: {} });
    mocks.authorities.mockResolvedValue({
      ok: true,
      authorities: [{ evidenceDocumentId: 'older' }],
    });
    mocks.correspondence.mockResolvedValue({
      ok: true,
      entries: [{ sharedDocumentIds: ['recent', 'older'] }],
    });
    mocks.citationNames.mockResolvedValue({ ok: true, documents });
    const [, , , names] = await readStaffCaseRegister(null, null, 'c1', 2);
    expect(mocks.citationNames).toHaveBeenCalledExactlyOnceWith(null, null, {
      claimId: 'c1',
      documentIds: ['older', 'recent'],
    });
    expect(names).toEqual({ ok: true, documents });
  });

  it.each([
    {
      rejection: 'domain refusal',
      read: () => Promise.resolve({ ok: false, code: 'forbidden' }),
      code: 'forbidden',
      reports: [],
    },
    {
      rejection: 'database failure',
      read: () =>
        Promise.reject(
          new Error('citation query failed', {
            cause: { code: '57014', parameters: ['Synthetic citation reference'] },
          })
        ),
      code: 'INTERNAL_SERVER_ERROR',
      reports: [[new Error('Unexpected case register read failure (SQLSTATE 57014)')]],
    },
  ])('keeps citation names unavailable after a $rejection', async ({ read, code, reports }) => {
    const { session, authority } = authorizedSession({ ...STAFF_A, branchId: 'branch-a' });
    const authorities = { ok: true, authorities: [{ evidenceDocumentId: 'cited-doc' }] };
    const correspondence = { ok: false, code: 'forbidden' };
    mocks.fields.mockResolvedValue({ ok: true, fields: {} });
    mocks.authorities.mockResolvedValue(authorities);
    mocks.correspondence.mockResolvedValue(correspondence);

    mocks.citationNames.mockImplementationOnce(read);

    const [, authorityResult, correspondenceResult, names] = await readStaffCaseRegister(
      session,
      authority,
      'c1'
    );

    expect(authorityResult).toEqual(authorities);
    expect(correspondenceResult).toEqual(correspondence);
    expect(names).toEqual({ ok: false, code });
    expect(mocks.citationNames).toHaveBeenCalledExactlyOnceWith(session, authority, {
      claimId: 'c1',
      documentIds: ['cited-doc'],
    });
    expect(mocks.citationNames.mock.calls[0]?.[0]).toBe(session);
    expect(mocks.citationNames.mock.calls[0]?.[1]).toBe(authority);
    expect(mocks.capture.mock.calls).toEqual(reports);
    expect(mocks.capture.mock.calls[0]?.[0]?.cause).toBeUndefined();
  });

  it('resolves more cited documents than one lookup accepts in bounded batches', async () => {
    const authorityIds = Array.from({ length: 1_200 }, (_, index) => `authority-${index}`);
    const sharedIds = Array.from({ length: 900 }, (_, index) => `shared-${index}`);
    mocks.fields.mockResolvedValue({ ok: true, fields: {} });
    mocks.authorities.mockResolvedValue({
      ok: true,
      authorities: authorityIds.map(id => ({ evidenceDocumentId: id })),
    });
    mocks.correspondence.mockResolvedValue({
      ok: true,
      entries: [{ sharedDocumentIds: sharedIds, receivedDocumentIds: ['received-0'] }],
    });
    mocks.citationNames.mockImplementation(
      async (_session, _authority, input: { documentIds: string[] }) => ({
        ok: true,
        documents: input.documentIds.map(id => ({ id, name: `${id}.pdf` })),
      })
    );

    const [, , , names] = await readStaffCaseRegister(null, null, 'c1');

    const batches = mocks.citationNames.mock.calls.map(call => call[2].documentIds);
    expect(batches.length).toBeGreaterThan(1);
    expect(batches.every(batch => batch.length <= 1_004)).toBe(true);
    expect(batches.flat()).toHaveLength(2_101);
    expect(names.ok && names.documents).toHaveLength(2_101);
    expect(names.ok && names.documents.map(item => item.id)).toEqual(
      expect.arrayContaining(['authority-1199', 'shared-899', 'received-0'])
    );
  });

  it('returns the first failed batch instead of a partial list', async () => {
    mocks.fields.mockResolvedValue({ ok: true, fields: {} });
    mocks.authorities.mockResolvedValue({
      ok: true,
      authorities: Array.from({ length: 1_500 }, (_, index) => ({
        evidenceDocumentId: `a-${index}`,
      })),
    });
    mocks.correspondence.mockResolvedValue({ ok: false, code: 'forbidden' });
    mocks.citationNames
      .mockResolvedValueOnce({ ok: true, documents: [{ id: 'a-0', name: 'a.pdf' }] })
      .mockResolvedValueOnce({ ok: false, code: 'invalid' });
    const [, , , names] = await readStaffCaseRegister(null, null, 'c1');
    expect(names).toEqual({ ok: false, code: 'invalid' });
  });

  it('runs citation batches one after another and stops at the first failure', async () => {
    mocks.fields.mockResolvedValue({ ok: true, fields: {} });
    mocks.authorities.mockResolvedValue({
      ok: true,
      authorities: Array.from({ length: 3_100 }, (_, index) => ({
        evidenceDocumentId: `a-${index}`,
      })),
    });
    mocks.correspondence.mockResolvedValue({ ok: false, code: 'forbidden' });
    let running = 0;
    let overlapped = false;
    mocks.citationNames.mockImplementation(async () => {
      running += 1;
      overlapped ||= running > 1;
      await new Promise(resolve => setTimeout(resolve, 5));
      running -= 1;
      return mocks.citationNames.mock.calls.length === 3
        ? { ok: false, code: 'invalid' }
        : { ok: true, documents: [] };
    });
    const [, , , names] = await readStaffCaseRegister(null, null, 'c1');
    expect(overlapped).toBe(false);
    expect(names).toEqual({ ok: false, code: 'invalid' });
    expect(mocks.citationNames).toHaveBeenCalledTimes(3);
  });
});
