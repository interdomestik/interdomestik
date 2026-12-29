import { test as base, type Page } from '@playwright/test';
import { connect } from 'node:net';
import path from 'node:path';
import { z } from 'zod';
import {
  fixtureSheet,
  registeredFixture,
} from '../../../../packages/domain-membership-billing/src/member-import/fixture.server';

// Shared by the managed WP-18 specs. The shared gate config also discovers gate/**/*.spec.ts, so
// managed cases register only in the WP-18 run.
export const managedRun = process.env.WP18_MANAGED_RUNTIME_ONLY === '1';
export type ManagedActor = 'staff' | 'peer' | 'broker' | 'direct' | 'idle' | 'agent' | 'decider';
type Tenant = 'ks' | 'mk';

const countsSchema = z.record(z.string(), z.number());
export type Effects = z.output<typeof countsSchema>;

function observe(operation: 'effects' | 'refuse-sessions' | 'restore-sessions'): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const socket = connect(process.env.WP18_OBSERVER_SOCKET ?? '');
    let text = '';
    socket.setTimeout(10_000, () => socket.destroy(new Error('WP-18 observer timed out')));
    socket.once('error', reject);
    socket.once('connect', () =>
      socket.end(JSON.stringify({ operation, run: process.env.WP18_MANAGED_RUN_ID }))
    );
    socket.on('data', chunk => (text += chunk.toString('utf8')));
    socket.once('end', () => {
      try {
        resolve(JSON.parse(text));
      } catch (error) {
        reject(error);
      }
    });
  });
}
export const committedEffects = async () => countsSchema.parse(await observe('effects'));

/** Runs `work` while PostgreSQL refuses the app's own session reads, then restores them. */
export async function withRefusedSessionReads(work: () => Promise<void>) {
  await observe('refuse-sessions');
  try {
    await work();
  } finally {
    await observe('restore-sessions');
  }
}

export function syntheticSheet(tenant: Tenant, ...rows: number[]) {
  const fixture = registeredFixture(`tenant_${tenant}`);
  if (!fixture) throw new Error('unregistered WP-18 fixture tenant');
  return {
    name: 'synthetic.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(fixtureSheet(fixture, ...rows)),
  };
}

type Fixtures = {
  tenant: Tenant;
  openAs(actor: ManagedActor, pathname: string): Promise<Page>;
};
/** Each actor gets its own browser context with the real cookies the harness obtained. */
export const test = base.extend<Fixtures>({
  tenant: ({}, use, info) => use(info.project.name === 'gate-mk-mk' ? 'mk' : 'ks'),
  openAs: async ({ browser, tenant }, use, info) => {
    const contexts: Awaited<ReturnType<typeof browser.newContext>>[] = [];
    await use(async (actor, pathname) => {
      const { baseURL, extraHTTPHeaders } = info.project.use;
      const context = await browser.newContext({
        baseURL,
        extraHTTPHeaders,
        storageState: path.join(process.env.WP18_STATE_DIR ?? '', `${tenant}-${actor}.json`),
      });
      contexts.push(context);
      const page = await context.newPage();
      await page.goto(`${baseURL}${pathname}`);
      return page;
    });
    await Promise.all(contexts.map(context => context.close()));
  },
});
export { expect } from '@playwright/test';
