import { quoteIdentifier } from './rls-test-connection';

export const platformJwtExpiry = 'app.settings.jwt_exp';
export const settingsRefusal = /Unsafe database or runtime role settings/u;

export function platformDatabaseDefault(database: string) {
  return `alter database ${quoteIdentifier(database)} set "${platformJwtExpiry}" = '900'`;
}

export function untrustedRuntimeDefaults(role: string, database: string) {
  const db = `alter database ${quoteIdentifier(database)}`;
  const rejected = (target: string, key: string, value: string) => ({
    name: `${key} through ${target}`,
    setup: `${target} set ${quoteIdentifier(key)} = '${value}'`,
    undo: `${target} reset ${quoteIdentifier(key)}`,
    message: settingsRefusal,
    superuser: true as const,
  });
  return [
    ...[
      'app.tenant_id',
      'app.current_tenant_id',
      'app.current_access_tenant_id',
      'app.foo',
      'app.settings.jwt_exp_extra',
      'app.settings.jwt_expiration',
    ].map(key => rejected(db, key, 'untrusted')),
    rejected(db, 'role', 'none'),
    rejected(db, 'session_replication_role', 'replica'),
    rejected('alter role all', platformJwtExpiry, '900'),
    rejected(`alter role ${quoteIdentifier(role)}`, platformJwtExpiry, '900'),
    rejected(
      `alter role ${quoteIdentifier(role)} in database ${quoteIdentifier(database)}`,
      platformJwtExpiry,
      '900'
    ),
  ];
}
