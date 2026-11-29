// @vitest-environment node
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import vercel from '../../../vercel.json';
import publicEntries from '../public-entry-points.json';
import { scheduledJobs as jobs } from './scheduled-jobs';

const cronRoot = fileURLToPath(new URL('../../app/api/cron/', import.meta.url));
const routeModule = (url: string) => `apps/web/src/app${url}/route.ts`;

function comparePaths(left: string, right: string) {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

it('declares every cron route exactly once and matches the public-entry methods', () => {
  const routes = readdirSync(cronRoot, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name === 'route.ts')
    .map(
      entry => `/api/cron/${path.relative(cronRoot, entry.parentPath).split(path.sep).join('/')}`
    );
  const declaredRoutes = jobs.routes.map(job => job.path);
  declaredRoutes.sort(comparePaths);
  routes.sort(comparePaths);
  expect(declaredRoutes).toEqual(routes);

  for (const job of jobs.routes) {
    const entries = publicEntries.entries.filter(entry => entry.module === routeModule(job.path));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      method: job.method,
      authentication: job.state === 'closed' ? 'closed-410' : 'secret-header',
    });
  }
});

it('runs no Vercel cron and keeps forecast snapshots dormant', () => {
  expect(vercel.crons).toEqual([]);
  expect(jobs.routes.filter(job => String(job.state) === 'scheduled' || 'schedule' in job)).toEqual(
    vercel.crons
  );
  expect(jobs.routes).toContainEqual({
    path: '/api/cron/crm/forecast-snapshots',
    method: 'GET',
    state: 'dormant',
  });
  expect(jobs.routes).toContainEqual({
    path: '/api/cron/crm/forecast-snapshots/backfill',
    method: 'POST',
    state: 'manual-only',
  });
  expect(jobs.routes).toContainEqual({
    path: '/api/cron/sponsors',
    method: 'GET',
    state: 'dormant',
  });
});

it('declares a single unscheduled bearer GET that can drain notification deliveries', () => {
  expect(jobs.routes.filter(job => job.path === '/api/cron/notifications')).toEqual([
    { path: '/api/cron/notifications', method: 'GET', state: 'dormant' },
  ]);
  const entries = publicEntries.entries.filter(entry => entry.id === 'cron-notifications');
  expect(entries).toMatchObject([
    {
      kind: 'route',
      module: routeModule('/api/cron/notifications'),
      method: 'GET',
      authentication: 'secret-header',
      effect: 'runNotificationDeliverySchedule',
      writes: true,
      deniedTest: {
        path: 'apps/web/src/app/api/cron/notifications/route.test.ts',
        title: 'returns 401 when unauthorized',
      },
    },
  ]);
});
