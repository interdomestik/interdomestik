import type postgres from 'postgres';
import { quoteIdentifier } from './rls-test-connection';

/** One reversible difference from the reviewed access of a login. */
export type Drift = Readonly<{ name: string; apply: string; undo: string }>;

const relation = 'public.office_registration_receipts';
const sequence = 'public.office_test_posture_seq';
const procedure = 'public.office_test_posture_proc()';
const unlisted = 'public.office_decision_day()';
const other = 'interdomestik_k1_role_call';

/** Objects without any grant: their presence alone is no difference. */
export async function installDriftTargets(admin: postgres.Sql) {
  await admin.unsafe(`CREATE SEQUENCE ${sequence}`);
  await admin.unsafe(`CREATE PROCEDURE ${procedure} LANGUAGE sql AS 'SELECT 1'`);
  await admin.unsafe(`REVOKE ALL ON PROCEDURE ${procedure} FROM PUBLIC`);
}

const granted = (name: string, privilege: string, object: string, grantee: string): Drift => ({
  name: `${name} to ${grantee}`,
  apply: `GRANT ${privilege} ON ${object} TO ${grantee}`,
  undo: `REVOKE ${privilege} ON ${object} FROM ${grantee}`,
});

/** Every drift the design names, on each path by which the login could hold it. */
export function officeDrifts(
  login: string,
  capability: string,
  command: string,
  major: number,
  restoreOwner: string,
  database: string
): Drift[] {
  const role = quoteIdentifier(login);
  const tablePrivileges = ['DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
  if (major >= 17) tablePrivileges.push('MAINTAIN');
  const paths = [role, capability, 'PUBLIC'].flatMap(grantee => [
    ...tablePrivileges.map(privilege => granted(privilege, privilege, relation, grantee)),
    granted('column REFERENCES', 'REFERENCES (tenant_id)', relation, grantee),
    granted('column SELECT', 'SELECT (request_digest)', relation, grantee),
    ...['USAGE', 'SELECT', 'UPDATE'].map(privilege =>
      granted(`sequence ${privilege}`, privilege, `SEQUENCE ${sequence}`, grantee)
    ),
    granted('extra function', 'EXECUTE', `FUNCTION ${unlisted}`, grantee),
    granted('extra procedure', 'EXECUTE', `PROCEDURE ${procedure}`, grantee),
  ]);
  const attribute = (target: string, on: string, off: string): Drift => ({
    name: `${target} ${on}`,
    apply: `ALTER ROLE ${target} ${on}`,
    undo: `ALTER ROLE ${target} ${off}`,
  });
  const owned = (kind: string, object: string): Drift => ({
    name: `${kind} owned by the login`,
    apply: `ALTER ${kind} ${object} OWNER TO ${role}`,
    undo: `ALTER ${kind} ${object} OWNER TO ${restoreOwner}`,
  });
  return [
    ...paths,
    {
      name: 'direct EXECUTE with grant option',
      apply: `GRANT EXECUTE ON FUNCTION ${command} TO ${role} WITH GRANT OPTION`,
      undo: `REVOKE EXECUTE ON FUNCTION ${command} FROM ${role}`,
    },
    {
      name: 'inherited EXECUTE with grant option',
      apply: `GRANT EXECUTE ON FUNCTION ${command} TO ${capability} WITH GRANT OPTION`,
      undo: `REVOKE GRANT OPTION FOR EXECUTE ON FUNCTION ${command} FROM ${capability}`,
    },
    {
      name: 'a missing command',
      apply: `REVOKE EXECUTE ON FUNCTION ${command} FROM ${capability}`,
      undo: `GRANT EXECUTE ON FUNCTION ${command} TO ${capability}`,
    },
    {
      name: 'an unusable extra parent',
      apply: `GRANT ${other} TO ${role} WITH INHERIT FALSE, SET FALSE`,
      undo: `REVOKE ${other} FROM ${role}`,
    },
    {
      name: 'a parent of the capability',
      apply: `GRANT ${other} TO ${capability} WITH INHERIT FALSE, SET FALSE`,
      undo: `REVOKE ${other} FROM ${capability}`,
    },
    {
      name: 'membership with admin option',
      apply: `GRANT ${capability} TO ${role} WITH ADMIN TRUE`,
      undo: `REVOKE ADMIN OPTION FOR ${capability} FROM ${role}`,
    },
    {
      name: 'membership without inheritance',
      apply: `GRANT ${capability} TO ${role} WITH INHERIT FALSE`,
      undo: `GRANT ${capability} TO ${role} WITH INHERIT TRUE`,
    },
    ...['CREATEDB', 'CREATEROLE', 'REPLICATION', 'BYPASSRLS'].flatMap(flag => [
      attribute(role, flag, `NO${flag}`),
      attribute(capability, flag, `NO${flag}`),
    ]),
    attribute(capability, 'LOGIN', 'NOLOGIN'),
    attribute(capability, 'INHERIT', 'NOINHERIT'),
    owned('SEQUENCE', sequence),
    owned('PROCEDURE', procedure),
    owned('DATABASE', quoteIdentifier(database)),
    {
      name: 'CREATE on public',
      apply: `GRANT CREATE ON SCHEMA public TO ${role}`,
      undo: `REVOKE CREATE ON SCHEMA public FROM ${role}`,
    },
  ];
}
