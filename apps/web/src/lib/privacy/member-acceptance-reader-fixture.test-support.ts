import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach } from 'vitest';
import { validateEntry } from './member-acceptance-entry-rules.test-support';
import {
  guardModule,
  loadInventory,
  member,
  web,
} from './member-acceptance-inventory.test-support';

let dir: string;
export const fixtureDirectory = () => dir;
export function write(file: string, code: string) {
  const target = path.join(dir, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, code);
}

export function useFixtureDirectory() {
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'acceptance-readers-'));
    write(guardModule, 'export const requireAdmittedMember = () => input;');
  });
  afterEach(() => rmSync(dir, { force: true, recursive: true }));
}

export const fixturePage = web + member + 'page.tsx';
export const fixtureReader = 'packages/domain-claims/src/claims/information-requests.ts';
export function fixture(
  barrel: string,
  imports: string,
  body: string,
  renamed?: string,
  declared = 'getInformationRequests'
) {
  const from = path.posix.relative(path.posix.dirname(fixturePage), fixtureReader).slice(0, -3);
  write(
    fixtureReader,
    `export function ${declared}(session: unknown, authority: TenantAuthority) {}`
  );
  write(web + member + 'barrel.ts', barrel.replaceAll('READER', from));
  if (renamed) write(web + member + 'renamed.ts', renamed);
  write(
    fixturePage,
    `
    ${imports.replaceAll('READER', from)}
    import { requireAdmittedMember } from '@/lib/privacy/require-member-acceptance';
    export default async function Page() {
      const admission = await requireAdmittedMember();
      if (!admission.ok) return null;
      const { session, authority } = admission.authorized;
      ${body.replaceAll('READER', from)}
    }
  `
  );
  return loadInventory(dir, []);
}
export function checkPage(inventory: ReturnType<typeof loadInventory>) {
  validateEntry(inventory, inventory.units[0], {
    disposition: 'checked',
    via: 'requireMemberAcceptancePage',
  });
}
