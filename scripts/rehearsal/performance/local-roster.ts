// Performance rehearsal: prints a 13-session roster of the synthetic E2E accounts for a local server.
//   pnpm exec tsx scripts/rehearsal/performance/local-roster.ts > tmp/readiness/roster.json
import { E2E_CASE_FIXTURES } from '../../../packages/database/src/e2e-role-fixtures';
import { E2E_USERS } from '../../../packages/database/src/e2e-users';

const port = process.env.PORT ?? '3000';
const origin = {
  mk: `http://mk.127.0.0.1.nip.io:${port}`,
  ks: `http://ks.127.0.0.1.nip.io:${port}`,
};

function sessions(tenant: 'mk' | 'ks', role: 'member' | 'staff', count: number) {
  const mk = tenant === 'mk';
  const member = mk ? E2E_USERS.MK_MEMBER : E2E_USERS.KS_MEMBER;
  const staff = mk ? E2E_USERS.MK_STAFF : E2E_USERS.KS_STAFF;
  const { id: caseId } = mk ? E2E_CASE_FIXTURES.MK_FOREIGN_TENANT : E2E_CASE_FIXTURES.KS_ANCHOR;
  return Array.from({ length: count }, (_, index) => ({
    id: `${tenant}-${role}-${index + 1}`,
    tenant,
    role,
    locale: mk ? 'mk' : 'sq',
    origin: origin[tenant],
    email: (role === 'staff' ? staff : member).email,
    caseId,
  }));
}

console.log(
  JSON.stringify(
    [
      ...sessions('mk', 'member', 6),
      ...sessions('mk', 'staff', 3),
      ...sessions('ks', 'member', 3),
      ...sessions('ks', 'staff', 1),
    ],
    null,
    2
  )
);
