import { expect, it, vi } from 'vitest';
import { expectMessageContextCleared } from './message-rls-effects.test-support';

const pool = vi.hoisted(() => ({ options: { max: 1 }, reserve: vi.fn() }));
vi.mock('./tenant-context.test-support', () => ({ fixture: { rlsClient: pool } }));

it.each([1, 2])('checks every session in a pool of %i before releasing any', async size => {
  pool.options.max = size;
  let held = 0;
  let inspected = 0;
  pool.reserve.mockImplementation(() => {
    if (held === size) throw new Error('capacity exceeded');
    held++;
    return Promise.resolve(
      Object.assign(
        () => {
          expect(held).toBe(size);
          inspected++;
          return Promise.resolve([{ tenant: null, access: null, role: null, visible: 0 }]);
        },
        { release: () => held-- }
      )
    );
  });
  await expectMessageContextCleared();
  expect(inspected).toBe(size);
  expect(held).toBe(0);
});

it('releases the first session if the second reservation fails', async () => {
  pool.options.max = 2;
  const release = vi.fn();
  pool.reserve.mockResolvedValueOnce({ release }).mockRejectedValueOnce(new Error('unavailable'));
  await expect(expectMessageContextCleared()).rejects.toThrow('unavailable');
  expect(release).toHaveBeenCalledOnce();
});

it('refuses a residual tenant on the second session and releases both leases', async () => {
  pool.options.max = 2;
  const release = vi.fn();
  const session = (tenant: string | null) =>
    Object.assign(() => Promise.resolve([{ tenant, access: null, role: null, visible: 0 }]), {
      release,
    });
  pool.reserve.mockResolvedValueOnce(session(null)).mockResolvedValueOnce(session('leftover'));
  await expect(expectMessageContextCleared()).rejects.toThrow(/leftover/u);
  expect(release).toHaveBeenCalledTimes(2);
});
