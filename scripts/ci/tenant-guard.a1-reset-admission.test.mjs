import assert from 'node:assert/strict';
import test from 'node:test';
import {
  A1_RESET_ADMISSION,
  A1_RESET_PREFIX,
  A1_RESET_SUCCESSOR_ADMISSION,
} from './tenant-guard/a1-reset-admission.mjs';
import { createModuleGraph } from './tenant-guard/modules.mjs';
import { evaluate, sha256 } from './tenant-guard/rules.mjs';
import { seedPackageViolations } from './tenant-guard/seed-tls-package-policy.mjs';
import { fingerprint, topLevelDeclarations } from './tenant-guard/syntax.mjs';

const { files, contracts, sinkEdges, seedImport } = A1_RESET_ADMISSION;
const client = 'export function openDisposableClient() {}';
const graphOf = sources => createModuleGraph({ sources, packages: new Map(), appAliases: [] });

// Small sources exercise the admission and propagation machinery for both reviewed images.
function resetFixture(admission) {
  const { files, contracts, sinkEdges } = admission;
  const sources = new Map([[seedImport.target, client]]);
  for (const { file, units, sha256: pin } of files) {
    const imports = new Set();
    if (file === seedImport.file)
      imports.add(`import { openDisposableClient } from '${seedImport.specifier}';`);
    const callers = units.map(unit => {
      const calls = sinkEdges
        .filter(edge => edge.file === file && edge.unit === unit)
        .map(({ sink }) => {
          const [target, name] = sink.split('#');
          if (target !== file)
            imports.add(`import { ${name} } from './${target.split('/').at(-1)}';`);
          return `${name}(sql);`;
        });
      return `export function ${unit}(sql: any) { ${calls.join(' ')} }`;
    });
    const operations = contracts
      .filter(entry => entry.file === file)
      .map(({ unit, kinds }) => {
        const calls = "sql('SET LOCAL ROLE reset_owner'); ".repeat(kinds['connection-control']);
        return `export function ${unit}(sql: any) { ${calls}}`;
      });
    sources.set(file, [...imports, ...callers, ...operations, `// image: ${pin}`].join('\n'));
  }
  const graph = graphOf(sources);
  return {
    sources,
    record: {
      ...admission,
      files: files.map(entry => ({ ...entry, sha256: sha256(sources.get(entry.file)) })),
      contracts: contracts.map(entry => {
        const source = graph.sourceFileOf(entry.file);
        const unit = topLevelDeclarations(source).declarations.get(entry.unit);
        return { ...entry, sha256: sha256(fingerprint(unit, source)) };
      }),
    },
  };
}

const { sources: full, record } = resetFixture(A1_RESET_ADMISSION);
const { sources: successor, record: successorRecord } = resetFixture(A1_RESET_SUCCESSOR_ADMISSION);
const dormant = new Map([[seedImport.target, client]]);
function run(
  sources,
  { base, candidateFiles, admission = record, successorAdmission = successorRecord, seedTls } = {}
) {
  return evaluate({
    sources,
    trusted: new Map(),
    graph: graphOf(sources),
    seedTls,
    contracts: [],
    admissions: [],
    a1Reset: [admission, successorAdmission],
    legacyPins: null,
    lifetimeRunners: [],
    schemaAdmission: base && {
      base: { sources: base },
      candidate: candidateFiles && { files: candidateFiles },
      reason: 'fixture has no schema',
    },
  });
}

test('A1 registers only its reviewed units, connections and seed import', () => {
  assert.equal(files.length, 11);
  assert.equal(files.flatMap(({ units }) => units).length, 8);
  assert.equal(sinkEdges.length, 10);
  assert.deepEqual(
    contracts.map(({ unit, kinds }) => [unit, kinds]),
    [
      ['asRoutineOwner', { 'connection-control': 2 }],
      ['readColumns', { 'connection-control': 1 }],
      ['boundResetTransaction', { 'connection-control': 1 }],
    ]
  );
  assert.deepEqual(seedImport, {
    file: 'packages/database/src/staging-pg17-reset/index.ts',
    specifier: '../disposable-client',
    target: 'packages/database/src/disposable-client.ts',
  });
});

test('A1 is dormant before landing and active on landing and the next base', () => {
  const before = run(dormant, { base: dormant, admission: A1_RESET_ADMISSION });
  assert.deepEqual(before.violations, []);
  assert.equal(before.telemetry.contractsUsed, 0);
  assert.equal(before.telemetry.c1Admissions, 0);
  for (const base of [dormant, full]) {
    const result = run(full, { base });
    assert.deepEqual(result.violations, []);
    assert.equal(result.telemetry.contractsUsed, 3);
    assert.equal(result.telemetry.c1Admissions, 1);
  }
  const testImport = [
    'packages/database/test/a1-reset.test.ts',
    "import { runDisposablePg17Reset } from '../src/staging-pg17-reset';",
  ];
  assert.deepEqual(run(new Map([...full, testImport])).violations, []);
});

test('A1 activates only the successor on a predecessor or successor base', () => {
  for (const base of [full, successor]) {
    const result = run(successor, { base });
    assert.deepEqual(result.violations, []);
    assert.equal(result.telemetry.contractsUsed, successorRecord.contracts.length);
    assert.equal(result.telemetry.c1Admissions, 1);
  }
});

test('A1 refuses a direct successor landing, a rollback and removal after the successor lands', () => {
  for (const [base, candidate, detail] of [
    [dormant, successor, /requires the reviewed predecessor/u],
    [successor, full, /cannot restore the reviewed predecessor/u],
    [successor, dormant, /candidate.*reviewed image/u],
  ]) {
    const result = run(candidate, { base });
    assert.equal(result.telemetry.c1Admissions, 0);
    assert.equal(result.telemetry.contractsUsed, 0);
    assert.ok(result.violations.some(v => v.rule === 'C1' && detail.test(v.detail)));
  }
});

test('A1 refuses each missing or drifted file and refuses total removal from a landed base', () => {
  for (const { file } of files) {
    for (const change of ['missing', 'drift']) {
      const sources = new Map(full);
      if (change === 'missing') sources.delete(file);
      else sources.set(file, full.get(file) + '\n');
      const result = run(sources, { base: dormant });
      assert.equal(result.telemetry.c1Admissions, 0);
      assert.ok(
        result.violations.some(v => v.file === file && /candidate.*reviewed image/u.test(v.detail)),
        file
      );
    }
  }
  const result = run(dormant, { base: full });
  assert.equal(result.telemetry.c1Admissions, 0);
  assert.ok(result.violations.some(v => /candidate.*reviewed image/u.test(v.detail)));
  const partialBase = new Map(full);
  partialBase.delete(files[0].file);
  assert.ok(
    run(full, { base: partialBase }).violations.some(v => /base.*reviewed image/u.test(v.detail))
  );
});

test('A1 refuses partial, byte-drifted and mixed successor images on either side', () => {
  for (const { file } of successorRecord.files) {
    const missing = new Map(successor);
    missing.delete(file);
    const changed = new Map(successor).set(file, `${successor.get(file)} `);
    const variants = [missing, changed];
    if (full.has(file) && full.get(file) !== successor.get(file))
      variants.push(new Map(successor).set(file, full.get(file)));
    for (const variant of variants) {
      for (const [base, candidate, side] of [
        [full, variant, 'candidate'],
        [variant, successor, 'base'],
      ]) {
        const result = run(candidate, { base });
        assert.equal(result.telemetry.c1Admissions, 0);
        assert.ok(
          result.violations.some(v => v.rule === 'C1' && v.detail.includes(`A1 reset ${side}`)),
          `${side}: ${file}`
        );
      }
    }
  }
});

test('A1 refuses extra reset files in the checkout source and the tracked inventory', () => {
  const sourceFile = `${A1_RESET_PREFIX}extra.ts`;
  const trackedFile = `${A1_RESET_PREFIX}extra.json`;
  const source = new Map(successor).set(sourceFile, 'export const extra = 1;');
  const candidateFiles = new Map([...successor, [trackedFile, {}]]);
  for (const result of [
    run(source, { base: full }),
    run(successor, { base: full, candidateFiles }),
  ]) {
    assert.equal(result.telemetry.c1Admissions, 0);
    assert.ok(
      result.violations.some(v => v.rule === 'C1' && /candidate.*reviewed image/u.test(v.detail))
    );
  }
});

function checkContractsAndEdges(sources, admission, runImage) {
  for (const contract of admission.contracts) {
    for (const delta of [-1, 1]) {
      const changed = {
        ...contract,
        kinds: { 'connection-control': contract.kinds['connection-control'] + delta },
      };
      const changedAdmission = {
        ...admission,
        contracts: admission.contracts.map(entry => (entry === contract ? changed : entry)),
      };
      const { violations } = runImage(sources, changedAdmission);
      assert.ok(
        violations.some(v => v.file === contract.file && ['contract', 'R-d'].includes(v.rule))
      );
    }
  }
  for (const edge of admission.sinkEdges) {
    const changedAdmission = {
      ...admission,
      sinkEdges: admission.sinkEdges.filter(entry => entry !== edge),
    };
    assert.ok(
      runImage(sources, changedAdmission).violations.some(
        v =>
          v.rule === 'C1' &&
          v.file === edge.file &&
          v.unit === edge.unit &&
          v.detail.includes(edge.sink)
      ),
      edge.sink
    );
  }
}

test('Both A1 images require their exact operation counts and specified caller edges', () => {
  checkContractsAndEdges(full, record, (sources, admission) => run(sources, { admission }));
  checkContractsAndEdges(successor, successorRecord, (sources, successorAdmission) =>
    run(sources, { base: full, successorAdmission })
  );
});

test('A1 successor refuses new production callers and a second seed-only import', () => {
  const caller = 'packages/database/src/runtime.ts';
  for (const [module, unit] of [
    ['protected', 'runProtectedReset'],
    ['readback', 'readProtectedReset'],
  ]) {
    const sources = new Map(successor).set(
      caller,
      `import { ${unit} } from './staging-pg17-reset/${module}'; export const call = sql => ${unit}(sql);`
    );
    assert.ok(
      run(sources, { base: full }).violations.some(
        v => v.file === caller && v.rule === 'C1' && v.detail.includes(unit)
      )
    );
  }

  const secondImport = `${successor.get(seedImport.file)}\nimport '../disposable-client.ts';`;
  const sources = new Map(successor).set(seedImport.file, secondImport);
  const successorAdmission = {
    ...successorRecord,
    files: successorRecord.files.map(entry =>
      entry.file === seedImport.file ? { ...entry, sha256: sha256(secondImport) } : entry
    ),
  };
  assert.ok(
    run(sources, { base: full, successorAdmission }).violations.some(
      v =>
        v.file === seedImport.file &&
        v.rule === 'R-a' &&
        /exactly one seed-only import/u.test(v.detail)
    )
  );
});

test('A1 only admits the exact unambiguous import and remains unreachable from runtime code', () => {
  const graph = graphOf(full);
  const seedTls = {
    graph: {
      ...graph,
      resolveSpecifier(from, specifier) {
        if (from === seedImport.file && specifier === seedImport.specifier)
          return { files: [seedImport.target, files[0].file] };
        return graph.resolveSpecifier(from, specifier);
      },
    },
    runtimeEntries: [],
    violations: [],
  };
  assert.ok(
    run(full, { seedTls }).violations.some(v => /exactly one seed-only import/u.test(v.detail))
  );

  const runtime = 'packages/database/src/runtime.ts';
  for (const text of [
    "import './staging-pg17-reset';",
    "export * from './staging-pg17-reset';",
    "export const load = () => import('./staging-pg17-reset');",
    "import type { runDisposablePg17Reset } from './staging-pg17-reset';",
    "import './staging-pg17-reset/index';",
    "import './disposable-client';",
  ]) {
    assert.ok(
      run(new Map([...full, [runtime, text]])).violations.some(
        v => v.file === runtime && v.rule === 'R-a' && /seed-only/u.test(v.detail)
      ),
      text
    );
  }
  const manifest = {
    file: 'packages/database/package.json',
    dir: 'packages/database',
    name: '@interdomestik/database',
    exports: { './reset': './src/staging-pg17-reset/index.ts' },
  };
  assert.ok(
    seedPackageViolations([manifest], graph.resolveSpecifier).some(v =>
      /exports mapping exposes seed-only closure/u.test(v.detail)
    )
  );
});
