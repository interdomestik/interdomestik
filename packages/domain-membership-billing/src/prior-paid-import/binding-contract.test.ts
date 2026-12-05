import { expect, it } from 'vitest';
import {
  validatePriorPaidAddressMapping,
  validatePriorPaidCompanyAgreement,
} from './binding-contract';

const root = {
  tenantId: 'tenant',
  legalEntityId: 'entity',
  listId: 'list',
  origin: 'prior_paid_company',
  listDigest: 'a'.repeat(64),
} as const;
const mapping = {
  ...root,
  uploadKey: 'upload',
  uploadFingerprint: 'b'.repeat(64),
  importRowId: 'row',
  memberUserId: 'member',
  addressConfirmationVersion: 'confirmation-v1',
  approvedSourceVersion: 'source-v1',
  canonicalizationVersion: 'canonical-v1',
  confirmerUserId: 'confirmer',
  confirmedAt: '2026-12-01T10:00:00Z',
  withdrawn: false,
};
const address = {
  root,
  mapping,
  uploadKey: 'upload',
  uploadFingerprint: 'b'.repeat(64),
  importRowId: 'row',
  memberUserId: 'member',
  canonicalizationVersion: 'canonical-v1',
  addressConfirmationVersion: 'confirmation-v1',
  approvedSourceVersion: 'source-v1',
  confirmerUserId: 'confirmer',
  at: new Date('2026-12-05T12:00:00Z'),
};
const agreement = {
  tenantId: 'tenant',
  legalEntityId: 'entity',
  sponsorId: 'sponsor',
  termId: 'term',
  contractYearId: 'year',
  agreementVersionId: 'agreement-v1',
  revision: 1,
  digest: 'c'.repeat(64),
  approverUserId: 'approver',
  decisionId: 'decision',
  decidedAt: '2026-01-01T00:00:00Z',
  startsOn: '2026-01-01',
  endsBefore: '2027-01-01',
  signed: true,
  approved: true,
  withdrawn: false,
};
const company = {
  root,
  agreement,
  sponsorId: 'sponsor',
  termId: 'term',
  contractYearId: 'year',
  commercialRevision: 1,
  sourcePaidThrough: '2026-12-31',
  at: new Date('2026-12-05T12:00:00Z'),
};

it('requires a confirmed exact member/address version from the resolver', () => {
  expect(validatePriorPaidAddressMapping(address)).toEqual({ ok: true });
  expect(validatePriorPaidAddressMapping({ ...address, mapping: null })).toEqual({
    ok: false,
    code: 'mapping_unavailable',
  });
});
it.each(Object.keys(mapping).filter(key => key !== 'withdrawn'))(
  'rejects substituted address mapping %s',
  key => {
    expect(
      validatePriorPaidAddressMapping({ ...address, mapping: { ...mapping, [key]: 'substituted' } })
        .ok
    ).toBe(false);
  }
);
it('rejects a withdrawn address mapping and future confirmation', () => {
  expect(
    validatePriorPaidAddressMapping({ ...address, mapping: { ...mapping, withdrawn: true } }).ok
  ).toBe(false);
  expect(
    validatePriorPaidAddressMapping({
      ...address,
      mapping: { ...mapping, confirmedAt: '2027-01-01T00:00:00Z' },
    }).ok
  ).toBe(false);
});
it('accepts an authoritative exact agreement even when a commercial revision is absent', () => {
  expect(validatePriorPaidCompanyAgreement(company)).toEqual({ ok: true });
  expect(validatePriorPaidCompanyAgreement({ ...company, commercialRevision: null })).toEqual({
    ok: true,
  });
});
it('a NULL commercial revision never substitutes for agreement authority', () => {
  expect(
    validatePriorPaidCompanyAgreement({ ...company, commercialRevision: null, agreement: null })
  ).toEqual({ ok: false, code: 'agreement_unavailable' });
});
it.each([
  { tenantId: 'foreign' },
  { legalEntityId: 'foreign' },
  { sponsorId: 'other' },
  { termId: 'other' },
  { contractYearId: 'other' },
  { revision: 2 },
  { signed: false },
  { approved: false },
  { withdrawn: true },
  { decidedAt: '2027-01-01T00:00:00Z' },
  { agreementVersionId: '' },
  { digest: '' },
  { decisionId: '' },
  { approverUserId: '' },
  { startsOn: '2027-01-01' },
  { endsBefore: '2026-12-31' },
])('rejects company agreement %j', patch => {
  expect(
    validatePriorPaidCompanyAgreement({ ...company, agreement: { ...agreement, ...patch } }).ok
  ).toBe(false);
});
it.each(['infinity', '2026-02-30', '2025-12-31', '2027-01-01'])(
  'rejects company coverage day %s',
  sourcePaidThrough => {
    expect(validatePriorPaidCompanyAgreement({ ...company, sourcePaidThrough }).ok).toBe(false);
  }
);
