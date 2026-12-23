import { execFileSync } from 'node:child_process';
import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { inspectOfficeDriver, officeDriver } from '../tenant-guard/office-driver.mjs';
import { moduleEdges } from '../tenant-guard/seed-tls-import-graph.mjs';
import { sha256 } from '../tenant-guard/rules-digest.mjs';
import { schemaTreeFromBlobs, SOURCE } from '../tenant-guard/sources.mjs';

const test = 'packages/database/test/';
const writer = test + 'k1-role-writer.rls.test.ts';
const catalog = test + 'k1-role-writer-catalog.fixture.ts';

// A helper cannot acquire catalog credit independently or move to a different
// writer. The complete writer binds its named import and line 35 to 130 rows.
export function checkCatalog(sources, errors) {
  if (!sources.has(writer) && !sources.has(catalog)) return;
  if (
    sha256(sources.get(writer) ?? '') !==
      '1b63ca51aa405129e2af8e11aad2f8bce711df318c354cf311afeb6fea89fd58' ||
    sha256(sources.get(catalog) ?? '') !==
      'd28a4039ae25c1041473a607fdfda71c496dd80232d0049ce927b663c1b753ae'
  )
    errors.push(writer + ':35 unreviewed K1 catalog control');
}

function checkCatalogEdges({ allSources, inventory }, errors) {
  const pending = new Set([writer]);
  for (const [file, text] of allSources) {
    if (!text.includes('k1-role-writer-catalog') && !text.includes('proveK1Catalog')) continue;
    for (const [node, edge] of moduleEdges(inventory, file)) {
      if (!edge.targets.includes(catalog)) continue;
      const line = node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1;
      if (!pending.delete(file) || line !== 6 || edge.targets.length !== 1)
        errors.push(file + ':' + line + ' additional K1 catalog consumer');
    }
  }
  if (pending.size) errors.push(writer + ':6 missing K1 catalog binding');
}

// Check and read one descriptor. A symlink fails to open, so no later path lookup can differ.
export function readRegularFile(path) {
  const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
  const descriptor = openSync(path, flags);
  try {
    if (!fstatSync(descriptor).isFile()) throw new Error('pool-proof: non-regular office input');
    return readFileSync(descriptor, 'utf8');
  } finally {
    closeSync(descriptor);
  }
}

function trackedSources(base, sources) {
  const paths = execFileSync(
    '/usr/bin/git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    {
      cwd: base,
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
    }
  ).split('\0');
  const tracked = new Map();
  for (const file of paths) {
    if (!SOURCE.test(file) && !/(?:^|\/)(?:package|tsconfig[^/]*)\.json$/u.test(file)) continue;
    const text = readRegularFile(join(base, file));
    tracked.set(file, sources.get(file) ?? text);
  }
  return schemaTreeFromBlobs(tracked);
}

export function officeSelection(program, base, errors) {
  const sources = new Map(program.getSourceFiles().map(s => [relative(base, s.fileName), s.text]));
  checkCatalog(sources, errors);
  if (!sources.has(officeDriver) && !sources.has(writer)) return undefined;
  const tracked = trackedSources(base, sources);
  if (sources.has(writer)) checkCatalogEdges(tracked, errors);
  if (!sources.has(officeDriver)) return undefined;
  const admission = inspectOfficeDriver(tracked);
  if (admission.problem) errors.push(admission.problem + ' unreviewed office driver or consumer');
  return admission;
}
