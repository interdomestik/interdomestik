// @vitest-environment node
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { scheduledJobs } from './scheduled-jobs';
import { scheduledWork, type ScheduledWork } from './scheduled-work';

const root = fileURLToPath(new URL('../../../../../', import.meta.url));
const jobs: [string, ScheduledWork][] = Object.entries(scheduledWork);

describe('registry of scheduled work', () => {
  it('owns every open cron route and every timer exactly once', () => {
    const open = scheduledJobs.routes
      .filter(({ state }) => state === 'dormant')
      .map(({ path }) => path);
    const entryPoints = [...open, ...scheduledJobs.inngestTimers.map(({ id }) => id)];
    const owned = jobs.flatMap(([, job]) => job.entries);
    const byName = (a: string, b: string) => a.localeCompare(b);
    expect([...owned].sort(byName)).toEqual([...entryPoints].sort(byName));
  });

  it.each(jobs)('%s declares its schedule and how it is switched on', (_id, job) => {
    expect(job.schedule).toMatch(/^(TZ=[A-Za-z]+\/[A-Za-z]+ )?\S+( \S+){4}$/);
    // Only served timers run today; nothing here may claim a schedule that is not in force.
    const served = scheduledJobs.inngestTimers.filter(({ state }) => state === 'scheduled');
    expect(job.state === 'scheduled').toBe(served.some(({ id }) => job.entries.includes(id)));
    expect(job.activation === undefined).toBe(job.state === 'scheduled');
  });

  it.each(jobs)('%s names existing database proofs when it sends', (_id, job) => {
    if (job.deliveryProof === null) return;
    expect(job.deliveryProof.length).toBeGreaterThan(0);
    for (const proof of job.deliveryProof) expect(existsSync(`${root}${proof}`), proof).toBe(true);
  });
});
