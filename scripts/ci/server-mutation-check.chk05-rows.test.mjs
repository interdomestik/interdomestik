// CHK-05: a `.map` callback or a function of the same file that returns only literals with plain keys
// names its columns, like an inline literal. Every form that can carry other keys stays refused.
import assert from 'node:assert/strict';
import test from 'node:test';

import { runCheck, tree } from './fixtures/server-mutation-check/harness.mjs';

const M = 'packages/domain-x/src/write.ts';
const HEAD = "import { db, things } from './db';\nimport { imported } from './rows';\n";
const ROW = 'function row(v: any) { return { id: v.id, name: v.name }; }\n';
const inF = body => `export async function f(body: any, ids: any[]) { ${body} }`;
const IDENTITY = "function row(v: any) { return { tenantId: 't', id: v.id }; }\n";
const S = "import { z } from 'zod';\nconst S = z.strictObject({ tenantId: z.string() });\n";
const rows = change =>
  inF(`const rows = ids.map(id => ({ id })); ${change} await db.insert(things).values(rows);`);
const insert = value => inF(`await db.insert(things).values(${value});`);
const messages = (t, body) => {
  const files = { [M]: HEAD + body, 'packages/domain-x/src/rows.ts': `export ${ROW}` };
  return runCheck('CHK-05', tree(t, files)).findings.map(finding => finding.message);
};

const ACCEPTED = {
  // The two shapes that were refused without cause (#2453, #2475).
  'map callback': insert("ids.map((id, i) => ({ id, slot: i, tenantId: 't' }))"),
  'local function in set': `${ROW}${inF('await db.update(things).set(row(body));')}`,
  'spread of a local function before the identity key': `${ROW}${insert("{ ...row(body), tenantId: 't' }")}`,
  'local function': ROW + insert('row(body)'),
  'local const arrow': `const row = (v: any) => ({ id: v.id }) as const;\n${insert('row(body)')}`,
  'local function as callback': ROW + insert('ids.map(row)'),
  'every branch returns a literal': `function row(v: any) { if (v) return { id: 1 }; return { id: 2 }; }\n${insert('row(body)')}`,
};
for (const [name, body] of Object.entries(ACCEPTED))
  test(`CHK-05 rows: accepts ${name}`, t => assert.deepEqual(messages(t, body), []));

const REFUSED = {
  'a spread in the callback': insert('ids.map(v => ({ ...v, id: 1 }))'),
  'a spread in the local function': `function row(v: any) { return { ...v }; }\n${insert('row(body)')}`,
  'request data itself': insert('body'),
  'request rows': insert('body.rows'),
  'a callback that returns request data': insert('body.rows.map((v: any) => v)'),
  'a function that returns request data on one path': `function row(v: any) { if (v.x) return v; return { id: 1 }; }\n${insert('row(body)')}`,
  'a function that returns nothing': `function row(v: any) {}\n${insert('row(body)')}`,
  'a computed key': insert('ids.map(([k, v]) => ({ [k]: v }))'),
  'a computed key in a direct literal': inF(
    'await db.update(things).set({ [body.field]: body.value });'
  ),
  'a prototype': insert('ids.map(v => ({ __proto__: v }))'),
  'an accessor': insert('ids.map(v => ({ get id() { return v; } }))'),
  'Object.assign in the callback': insert('ids.map(v => Object.assign({ id: 1 }, v))'),
  'an imported function': insert('imported(body)'),
  'an async function': `async function row(v: any) { return { id: 1 }; }\n${insert('await row(body)')}`,
  'a parameter that shadows the function': `${ROW}export async function f(row: any, body: any) { await db.insert(things).values(row(body)); }`,
  'a reassigned function': `let row = (v: any) => ({ id: 1 });\nrow = (v: any) => v;\n${insert('row(body)')}`,
  // A spread that follows can override an identity key which the accepted literals carry.
  'parsed data after literals with an identity key': `${IDENTITY}${S}${insert('{ ...row(body), ...S.parse(body) }')}`,
  'a second local function after literals with an identity key': `${IDENTITY}${insert('{ ...row(body), ...row(body) }')}`,
  // A named result can be changed before it is written.
  'rows changed in a loop': rows('for (const r of rows) { r.tenantId = body.tenantId; }'),
  'rows changed in forEach': rows('rows.forEach((r: any) => { r.tenantId = body.tenantId; });'),
  'rows changed by a helper': rows('imported(rows, body);'),
  'rows changed through an element': rows('Object.assign(rows.at(0), body);'),
  'a named row changed by a helper': `${ROW}${inF('const v = row(1); imported(v, body); await db.update(things).set(v);')}`,
  'a named list of accepted rows': `${ROW}${inF('const v = [row(1)]; imported(v, body); await db.insert(things).values(v);')}`,
  'rows changed after the map': inF(
    'const rows = ids.map(id => ({ id })); rows[0] = body; await db.insert(things).values(rows);'
  ),
  'a row changed before the update': `${ROW}${inF('const v = row(1); Object.assign(v, body); await db.update(things).set(v);')}`,
  'a map in an update': inF('await db.update(things).set(ids.map(id => ({ id })));'),
  flatMap: insert('ids.flatMap(id => ({ id }))'),
  'a spread after the identity key': `${ROW}${insert("{ tenantId: 't', ...row(body) }")}`,
};
for (const [name, body] of Object.entries(REFUSED))
  test(`CHK-05 rows: refuses ${name}`, t => assert.equal(messages(t, body).length, 1, name));
