import { setTimeout as wait } from 'node:timers/promises';

export class CapacityError extends Error {}

// Queue all reservations before application work can race the probe. Holding
// the declared number also proves that an overlap pool isn't undersized.
export async function contention(pool, expected = 1) {
  const leases = new Set();
  let closed = false;
  const reserve = () =>
    pool.reserve().then(lease => {
      if (closed) lease.release();
      else leases.add(lease);
      return lease;
    });
  const pid = async lease => (await lease.unsafe('select pg_backend_pid() as pid'))[0].pid;
  const release = lease => {
    if (leases.delete(lease)) lease.release();
  };
  const held = Array.from({ length: expected }, reserve);
  const pending = reserve();
  const deadline = wait(5000, null, { ref: false }).then(() => {
    throw new CapacityError('capacity violation: acquisition timed out');
  });
  try {
    const sessions = await Promise.race([
      Promise.all(held.map(async lease => pid(await lease))),
      pending.then(() => {
        throw new CapacityError('capacity violation: extra acquisition did not wait');
      }),
      deadline,
    ]);
    const pids = new Set(sessions);
    if (pids.size !== expected || sessions.some(id => !Number.isSafeInteger(id) || id <= 0))
      throw new CapacityError('capacity violation: expected distinct backends');
    if (await Promise.race([pending.then(() => true), wait(400, false), deadline]))
      throw new CapacityError('capacity violation: extra acquisition did not wait');
    const reserved = await Promise.all(held);
    for (const lease of reserved) release(lease);
    const resumed = await Promise.race([pending, deadline]);
    if (!pids.has(await pid(resumed)))
      throw new CapacityError('capacity violation: backend changed');
  } finally {
    closed = true;
    for (const lease of leases) release(lease);
  }
}
