import { dbAdmin } from '@interdomestik/database/db';
import { sql } from 'drizzle-orm';

// The only privileged reads of the member sign-in fence. Each runs one fixed statement.
// A missing or failed lookup is never permission. Keep the failure private and
// make the provider perform its normal missing-identity work on an outage too.
function unavailable() {
  console.error('[auth] member fence unavailable');
  return true;
}

export async function memberSignInClosed(subject: unknown) {
  if (typeof subject !== 'string' || !subject) return true;
  const id: string = subject;
  try {
    // db-access-guard: system-exempt -- reason: pre-session Better Auth identity check by ID
    const [row] = await dbAdmin.execute<{ closed: boolean }>(
      sql`select public.member_sign_in_closed(${id}) as closed`
    );
    return row?.closed !== false;
  } catch {
    return unavailable();
  }
}

export async function mailboxSignInClosed(email: string) {
  try {
    // db-access-guard: system-exempt -- reason: pre-session Better Auth identity check by mailbox
    const [row] = await dbAdmin.execute<{ closed: boolean }>(sql`
      select exists(select from public."user" where email = ${email.trim().toLowerCase()}
        and public.member_sign_in_closed(id)) as closed
    `);
    return row?.closed !== false;
  } catch {
    return unavailable();
  }
}
