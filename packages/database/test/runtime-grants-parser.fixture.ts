export const privileges = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] as const;
export type RuntimePrivilege = (typeof privileges)[number];
type Grant = '*' | string[];

export function tableRows(text: string) {
  return text
    .split('\n')
    .filter(line => line.startsWith('| `'))
    .map(line =>
      line
        .split('|')
        .slice(1, -1)
        .map(cell => cell.trim())
    );
}

export function relationGrants(section: string) {
  return tableRows(section).map(
    ([relation, ...cells]) =>
      [
        relation.slice(1, -1),
        Object.fromEntries(
          privileges.flatMap((privilege, i): [RuntimePrivilege, Grant][] => {
            const scope = cells[i];
            if (scope === '—') return [];
            return [
              [
                privilege,
                scope === '*'
                  ? '*'
                  : scope
                      .slice(1, -1)
                      .split(', ')
                      .map(column => column.replaceAll('"', '')),
              ],
            ];
          })
        ),
      ] as const
  );
}
