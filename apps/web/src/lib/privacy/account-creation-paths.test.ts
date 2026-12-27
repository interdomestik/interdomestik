// @vitest-environment node
// Part 6.2, line 8. The acceptance gate covers the raw roles `member` and `user`. This list holds
// every place that creates an account; a new place is red until it is listed with its proof.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSources, root } from '@/lib/pilot-sales-admission.test-support';

type CreationPath = Readonly<{ paths: string; proof: string; title: string }>;

const everyPath = {
  proof: 'packages/database/test/account-paths-acceptance.rls.test.ts',
  title: 'every way an account is created leaves it closed until both acceptances are stored',
};

const creators: Readonly<Record<string, CreationPath>> = {
  'packages/database/drizzle/0126_k1_pilot_role_writer.sql': {
    paths: 'imported member (first definition, replaced by 0129)',
    ...everyPath,
  },
  'packages/database/drizzle/0129_office_registration.sql': {
    paths: 'office registration, imported member',
    ...everyPath,
  },
  'packages/domain-membership-billing/src/sponsors/provisioning-identity.ts': {
    paths: 'company roster',
    ...everyPath,
  },
  'apps/web/src/lib/actions/agent/register-member.core.ts': { paths: 'agent list', ...everyPath },
  'packages/domain-leads/src/convert.ts': {
    paths: 'agent sale, after a staff member verified the cash',
    ...everyPath,
  },
  'packages/domain-membership-billing/src/paddle-webhooks/handlers/utils/reconcile-checkout-user.ts':
    {
      paths: 'provider checkout, closed since the provider was parked',
      proof: 'apps/web/src/lib/privacy/account-creation-paths.test.ts',
      title: 'writes the member role at every place that creates an account',
    },
  'apps/web/src/lib/auth/user-authority-assignment.ts': {
    paths: 'self-service sign-up, closed unless public intake is open',
    proof: 'apps/web/src/lib/auth/better-auth-user-authority.test.ts',
    title: 'C02/C04/C06 canonicalizes create, rejects update atomically, and permits profile data',
  },
};

const typedInsert = /\.insert\((?:user|userTable|users|schema\.user)\)/u;
const signUpHook = /export async function assignUserAuthorityBeforeCreate\(/u;
const sqlInsert = /insert\s+into\s+(?:public\.)?"user"\s*\(/iu;

function creationSources(): Map<string, string> {
  const found = new Map<string, string>();
  for (const [file, text] of readSources()) {
    // Seeds write synthetic data on a disposable database only.
    if (/^packages\/database\/src\/(?:seed|e2e-|scripts\/)/u.test(file)) continue;
    if (typedInsert.test(text) || signUpHook.test(text) || sqlInsert.test(text)) {
      found.set(file, text);
    }
  }
  const migrations = 'packages/database/drizzle';
  for (const name of readdirSync(path.join(root, migrations))) {
    if (!name.endsWith('.sql')) continue;
    const text = readFileSync(path.join(root, migrations, name), 'utf8');
    if (sqlInsert.test(text)) found.set(`${migrations}/${name}`, text);
  }
  return found;
}

/** The written values, from each insert (or the sign-up hook) to the end of its statement. */
function writtenRows(file: string, text: string): string[] {
  if (file.endsWith('.sql')) {
    return [...text.matchAll(/insert\s+into\s+(?:public\.)?"user"\s*\([^;]*;/giu)].map(m => m[0]);
  }
  if (signUpHook.test(text)) return [text.slice(text.search(signUpHook))];
  return text.split(typedInsert).slice(1);
}

describe('account creation paths', () => {
  const sources = creationSources();

  it('lists every place that creates an account', () => {
    expect(new Set(sources.keys())).toEqual(new Set(Object.keys(creators)));
  });

  it('writes the member role at every place that creates an account', () => {
    for (const [file, text] of sources) {
      const rows = writtenRows(file, text);
      expect(rows.length, file).toBeGreaterThan(0);
      for (const written of rows) {
        const roleOf = file.endsWith('.sql') ? /'member'/u : /^[\s\S]{0,700}?\brole: 'member'/u;
        expect(written, file).toMatch(
          file.endsWith('authority-assignment.ts') ? /role: 'member'/u : roleOf
        );
      }
    }
  });

  it.each(Object.entries(creators))(
    'names a proof that exists for %s',
    (_file, { proof, title }) => {
      expect(readFileSync(path.join(root, proof), 'utf8')).toContain(title);
    }
  );

  it('finds a new writer in either language', () => {
    expect(typedInsert.test('await tx.insert(userTable).values({})')).toBe(true);
    expect(sqlInsert.test('INSERT INTO public."user" (id) VALUES (1);')).toBe(true);
    expect(sqlInsert.test('INSERT INTO public.user_roles (id) VALUES (1);')).toBe(false);
  });
});
