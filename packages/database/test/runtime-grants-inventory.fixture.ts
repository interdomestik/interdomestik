import assert from 'node:assert/strict';
import { sha256 } from '../src/release-migration-journal';

const registrations = new Map<string, { sha256: string; reason: string }>([
  [
    'packages/database/drizzle/0116_wp15_runtime_grants.sql',
    {
      sha256: 'e58525a9b7a66ccb2cae0326fc60e46e72dc0d9634fe45f9b5513605b571365c',
      reason: 'Reviewed historical runtime grant provisioner and reapplication.',
    },
  ],
]);

// The inventory matches raw text, including comments and literals.
const migrationKeyword =
  /grant|execute|\bdo\b|security\s+definer|alter\s+default\s+privileges|set\s+role|set\s+session\s+authorization/iu;

export function checkRuntimeGrantInventory(sql: Buffer, path: string): boolean {
  const registration = registrations.get(path);
  if (registration) {
    assert.ok(
      registration.reason.trim(),
      `${path}: migration registration requires a review reason`
    );
    assert.equal(sha256(sql), registration.sha256, `${path}: registered migration bytes changed`);
    return true;
  }

  const keyword = migrationKeyword.exec(sql.toString('utf8'))?.[0];
  assert.ok(!keyword, `${path}: unregistered migration keyword ${keyword}`);
  return false;
}

export const keywordWitnesses = {
  GRANT: 'gRaNt',
  EXECUTE: 'eXeCuTe',
  DO: 'dO',
  'SECURITY DEFINER': 'sEcUrItY\tDeFiNeR',
  'ALTER DEFAULT PRIVILEGES': 'aLtEr\nDeFaUlT  PrIvIlEgEs',
  'SET ROLE': 'sEt\tRoLe',
  'SET SESSION AUTHORIZATION': 'sEt  SeSsIoN\r\nAuThOrIzAtIoN',
};

export const keywordPlacements = {
  comment: (keyword: string) => `/* ${keyword} */ SELECT 1;`,
  'escape string': (keyword: string) => `SELECT E'${keyword}';`,
  'dollar body': (keyword: string) =>
    `CREATE FUNCTION report() RETURNS text LANGUAGE sql AS $body$ SELECT '${keyword}' $body$;`,
  'after a breakpoint': (keyword: string) =>
    `SELECT 1;\n--> statement-breakpoint\nSELECT '${keyword}';`,
};
