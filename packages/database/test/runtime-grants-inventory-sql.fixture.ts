import assert from 'node:assert/strict';

export function createdRelations(sql: string) {
  const creation =
    /^CREATE (?:OR REPLACE )?(?:TABLE|VIEW|SEQUENCE) (?:IF NOT EXISTS )?(?:(?:"public"|public)\.)?"?(\w+)"?/iu;
  return sql.split(/\r\n|[\r\n\u2028\u2029]/u).flatMap(line => {
    const match = creation.exec(line.trimStart());
    return match ? [match[1]] : [];
  });
}

export function provisionerGrants(list: string) {
  const granted = new Map<string, Record<string, string[] | '*'>>();
  for (const [, statement] of list.matchAll(/'(GRANT [^']+)'/gu)) {
    const [, operations, objects] =
      /^GRANT (.+?) ON (.+?) TO %I$/u.exec(statement.replaceAll(/\s+/gu, ' ')) ?? [];
    assert.ok(operations && objects, statement);
    for (const relation of objects.split(', ')) {
      const name = relation.replace(/^public\./u, '').replaceAll('"', '');
      const values = granted.get(name) ?? {};
      for (const [, operation, columns] of operations.matchAll(/([A-Z]+)(?: \(([^)]+)\))?/gu)) {
        assert.equal(values[operation], undefined, `${name} ${operation} appears twice`);
        values[operation] = columns ? columns.replaceAll('"', '').split(', ') : '*';
      }
      granted.set(name, values);
    }
  }
  return granted;
}
