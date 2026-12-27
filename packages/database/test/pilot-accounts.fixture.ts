import { proveK1Roster } from './k1-role-writer-approvals.fixture';
import { ids, withK1Login } from './k1-role-writer.fixture';
import {
  advanceTo,
  approveIdentityClass,
  attestOperators,
  issueScope,
  office,
  officeCast,
  seedOffice,
  withOfficeLogin,
} from './office-registration.fixture';
import type { ScratchClient } from './pg/scratch-database';

/** An account as one creation path left it: which path, which tenant, which person. */
export type CreatedAccount = Readonly<{ path: string; tenant: string; email: string }>;

const roster = { path: 'imported member', email: 'k1-test-member-first@example.invalid' };

/** The two pilot paths run through their database commands, each under its own restricted login. */
export async function createPilotAccounts(
  admin: ScratchClient,
  url: URL
): Promise<CreatedAccount[]> {
  const cast = officeCast(await seedOffice(admin));
  await approveIdentityClass(admin);
  await withOfficeLogin(admin, url, 'scope_issuer', issuer =>
    withOfficeLogin(admin, url, 'call', async call => {
      await attestOperators(issuer);
      const { registration } = await issueScope(admin, issuer);
      await advanceTo(admin, call, cast, registration, 'registered');
    })
  );
  await withK1Login(admin, url, 'approval', approver =>
    withK1Login(admin, url, 'roster_call', caller => proveK1Roster(admin, approver, caller))
  );
  return [
    { path: 'office registration', tenant: ids.pilot, email: office.email },
    { ...roster, tenant: ids.pilot },
  ];
}
