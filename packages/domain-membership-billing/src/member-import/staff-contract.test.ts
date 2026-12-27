import { expect, it, vi } from 'vitest';
import { context, installPortalEnvironment } from './portal-unit.test-support';
import { answers } from './staff-contract.server';

installPortalEnvironment();

const written = { status: 'recorded' };

it('starts no work without a viewer tag, so no committed write can end as a refusal', async () => {
  const work = vi.fn().mockResolvedValue(written);
  vi.stubEnv('MEMBER_IMPORT_HMAC_KEY_V1', undefined);
  expect(await answers(context())(work)).toStrictEqual({ ok: false, code: 'import_unavailable' });
  expect(work).not.toHaveBeenCalled();
});

it('answers committed work also when the key disappears while it runs', async () => {
  const settled = answers(context());
  const work = vi.fn(() => {
    vi.stubEnv('MEMBER_IMPORT_HMAC_KEY_V1', undefined);
    return Promise.resolve(written);
  });
  expect(await settled(work)).toMatchObject({ ok: true, value: written });
  expect(work).toHaveBeenCalledOnce();
});
