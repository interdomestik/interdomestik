import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../../../', import.meta.url));
export const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

export type Entry = Readonly<{
  class: string;
  holds: 'member' | 'staff' | 'company' | 'none';
  erasure: 'delete' | 'anonymise' | 'by trigger' | 'keep' | 'none';
  /** `yes`, or the reason why the export leaves the table out. */
  exported: string;
  personColumns: readonly string[];
  /** Text columns of a member's table that the procedure leaves as they are. */
  keptText: readonly string[];
  reason: string;
}>;
const unquoted = (cell: string) => cell.replaceAll('`', '');

const names = (cell: string) => (cell === '–' ? [] : unquoted(cell).split(', '));

/** The rows of one table of the register page, cell by cell. */
function registerRows(title: string): string[][] {
  const page = read('docs/runbooks/privacy-personal-data-register.md');
  const section = page.split(`\n## ${title}\n`)[1]?.split('\n## ')[0] ?? '';
  return section
    .split('\n')
    .filter(line => line.startsWith('| `'))
    .map(line =>
      line
        .slice(1, -1)
        .split('|')
        .map(cell => cell.trim())
    );
}

export const buckets = registerRows('Buckets').map(([name, family]) => ({
  name: unquoted(name),
  family,
}));
export const register: Record<string, Entry> = Object.fromEntries(
  registerRows('Tables').map(([name, group, holds, erasure, exported, columns, text, reason]) => [
    unquoted(name),
    {
      class: group,
      holds: holds as Entry['holds'],
      erasure: erasure as Entry['erasure'],
      exported,
      personColumns: names(columns),
      keptText: names(text),
      reason: reason === '–' ? '' : reason,
    },
  ])
);
