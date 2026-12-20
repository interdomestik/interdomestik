import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import { sql } from 'drizzle-orm';
import { lockOperation, principal } from './access.server';
import { decide } from './decide.server';
import type { Request, Scope } from './protocol.server';
import { submit } from './submit.server';

export async function attempt(s: Scope, q: Request, mode: 'write' | 'lookup' | 'race') {
  return withPrincipalTenantContext(s.authority, async tx => {
    await principal(tx, s);
    await lockOperation(tx, s, q.operation, q.key);
    await principal(tx, s);
    const lists =
      q.operation === 'submit'
        ? await submit(tx, s, q, mode)
        : await decide(tx, s, q, mode === 'write');
    await principal(tx, s);
    await tx.execute(sql`set constraints all immediate`);
    return { ok: true, lists } as const;
  });
}
