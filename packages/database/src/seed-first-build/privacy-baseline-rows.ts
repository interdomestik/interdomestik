import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CANONICAL_ROOT } from '../migration-corpus-root';
import { sha256 } from '../release-migration-journal';
import {
  deliveryOutcomesAnchor,
  privacyRequestsAnchor,
  recipientProofAnchor,
} from '../release-privacy-owner-pins';
import { freezeSnapshot } from './baseline-rows';

function readAnchoredMigration(anchor: { tag: string; hash: string }) {
  const migration = readFileSync(join(CANONICAL_ROOT, `${anchor.tag}.sql`), 'utf8');
  if (sha256(migration) !== anchor.hash) {
    throw new Error('Privacy baseline migration does not match its release anchor');
  }
  return migration;
}

const migration = readAnchoredMigration(privacyRequestsAnchor);
const recipientMigration = readAnchoredMigration(recipientProofAnchor);
const outcomesMigration = readAnchoredMigration(deliveryOutcomesAnchor);

// The anchored journal uses one tuple per line, with bare booleans, integers and NULL,
// simple quoted identifiers and brace-delimited identifier arrays.
function readRows(
  table: string,
  columns: readonly string[],
  keyLength: number,
  migrations = [migration]
) {
  const header = `INSERT INTO public.${table} (${columns.join(', ')}) VALUES\n`;
  const rows = migrations.flatMap(source => {
    const statements = source
      .split('--> statement-breakpoint')
      .map(statement => statement.trim().replace(/^(?:--[^\n]*\n)+/u, ''))
      .filter(statement => statement.startsWith(header));
    if (statements.length !== 1)
      throw new Error(`Expected one privacy baseline INSERT for ${table}`);
    const [statement] = statements;
    const values = statement.slice(header.length).split('\n');
    return values.map((line, index) => {
      const match = /^ {2}\((.+)\)([,;])$/u.exec(line);
      if (match?.[2] !== (index === values.length - 1 ? ';' : ',')) {
        throw new Error(`Invalid privacy baseline tuple for ${table}`);
      }
      const fields = match[1].split(', ');
      if (fields.length !== columns.length)
        throw new Error(`Invalid privacy baseline row for ${table}`);
      return fields.map(field => {
        if (field === 'NULL') return null;
        if (field === 'true' || field === 'false') return field === 'true';
        if (/^\d+$/u.test(field)) return Number(field);
        const array = /^'\{([A-Za-z0-9_,]*)\}'$/u.exec(field);
        if (array) return array[1] === '' ? [] : array[1].split(',');
        const word = /^'([A-Za-z0-9_*]+)'$/u.exec(field);
        if (word) return word[1];
        throw new Error(`Invalid privacy baseline field for ${table}`);
      });
    });
  });

  // Key fields are ASCII in the journal; NUL sorts before any character in a key field.
  const key = (fields: (typeof rows)[number]) => fields.slice(0, keyLength).join('\0');
  rows.sort((a, b) => {
    const left = key(a);
    const right = key(b);
    if (left < right) return -1;
    return left > right ? 1 : 0;
  });
  return freezeSnapshot(
    rows.map(fields => Object.fromEntries(columns.map((column, index) => [column, fields[index]])))
  );
}

export const privacyMapRows = readRows(
  'privacy_map',
  [
    'table_name',
    'holds',
    'action',
    'readable',
    'no_key',
    'step',
    'key_columns',
    'entity_names',
    'text_columns',
  ],
  1,
  [migration, recipientMigration, outcomesMigration]
);
export const privacyMapLinkRows = readRows(
  'privacy_map_links',
  ['table_name', 'column_name', 'parent_table', 'type_column', 'mode'],
  3
);
