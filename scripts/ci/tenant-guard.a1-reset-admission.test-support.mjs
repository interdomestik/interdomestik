import {
  A1_RESET_ADMISSION,
  A1_RESET_SUCCESSOR_ADMISSION,
} from './tenant-guard/a1-reset-admission.mjs';
import { createModuleGraph } from './tenant-guard/modules.mjs';
import { evaluate, sha256 } from './tenant-guard/rules.mjs';
import { fingerprint, topLevelDeclarations } from './tenant-guard/syntax.mjs';

const { seedImport } = A1_RESET_ADMISSION;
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

export { dormant, full, graphOf, record, run, successor, successorRecord };
