import { beforeEach, describe, expect, it } from 'vitest';
// The fixture registers module mocks, so it must be imported before the subject.
import {
  hoisted,
  mockSelectChains,
  resetOpsClaimDetailMocks,
} from './__tests__/getOpsClaimDetail.test-fixtures';
import { getOpsClaimDetail } from './getOpsClaimDetail';

describe('the record of an opened case on the admin page', () => {
  beforeEach(resetOpsClaimDetailMocks);

  it('records the opening under the authority that read the case', async () => {
    mockSelectChains();
    const result = await getOpsClaimDetail('claim-1');
    if (result.kind !== 'ok') throw new Error('Expected the case');
    expect(hoisted.recordCaseOpened).toHaveBeenCalledExactlyOnceWith(result.authorized.authority, {
      claimId: 'claim-1',
      surface: 'admin',
    });
    expect(hoisted.recordCaseOpenRefused).not.toHaveBeenCalled();
  });

  it('records a refusal when the case is not visible', async () => {
    hoisted.visibleClaimFrom.mockResolvedValueOnce([]);
    expect(await getOpsClaimDetail('claim-foreign')).toEqual({ kind: 'not_found' });
    expect(hoisted.recordCaseOpenRefused).toHaveBeenCalledExactlyOnceWith('claim-foreign');
    expect(hoisted.recordCaseOpened).not.toHaveBeenCalled();
  });

  it('returns no case when its opening cannot be recorded', async () => {
    mockSelectChains();
    hoisted.recordCaseOpened.mockRejectedValueOnce(new Error('not recorded'));
    await expect(getOpsClaimDetail('claim-1')).rejects.toThrow('not recorded');
  });
});
