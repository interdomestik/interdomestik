import { lstatSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readBounded } from './artifact.mjs';
import { releaseStamp, STAMP_PREFIX } from './build.mjs';
import { profileFromEnv } from './config.mjs';
import { preparationReceipt } from './dispatch.mjs';
import { encode } from '../release-identity/entry.mjs';
import { codeOf } from '../release-identity/errors.mjs';
import { check, exact } from '../release-identity/schema.mjs';
import { parseBytes } from '../release-identity/strict-json.mjs';

const REFUSED = 'OUTPUT_IDENTITY_REFUSED';
const HEALTH_ROUTE = '/server/app/api/health/route.js';
const JS_LIMIT = 32 * 1024 * 1024;

// Match the complete stamped reader, including its return, without evaluating bundle code.
// SWC inlines the stamp and prefix length and may reverse the second inequality.
const declaration = String.raw`(?:const|let|var)\s+`;
const literal = String.raw`["']${STAMP_PREFIX}(?<payload>[A-Za-z0-9_-]{1,16384})["']`;
const origin = String.raw`["'](?<origin>https:\/\/[a-z0-9.-]+)["']`;
function readerPattern(prologue, input, comparison) {
  const refuse = String.raw`throw\s+(?:new\s+)?Error\(["']Compiled\srelease\sorigin\smismatch\.["']\)\s*;?`;
  const source = String.raw`(?:\bfunction(?:\s+[$\w]+)?\s*\(\s*\)|\(\s*\)\s*=>)\s*\{\s*
    ${prologue}${declaration}(?<release>[$\w]+)\s*=\s*JSON\.parse\(Buffer\.from\(
    ${input}\s*,\s*["']base64url["']\)\.toString\(["']utf8["']\)\)\s*;\s*
    if\s*\(\s*\k<release>\.stamp\.origin\s*!==\s*\k<release>\.measured\.origin\s*\|\|\s*
    ${comparison}\s*\)\s*(?:\{\s*${refuse}\s*\}|${refuse})\s*
    return\s+\k<release>\.stamp\s*;?\s*\}`;
  return new RegExp(source.split(/\n\s*/u).join(''), 'gu');
}

const stampOrigin = String.raw`\k<release>\.stamp\.origin`;
const comparison = String.raw`\s*!==\s*`;
const readers = [
  readerPattern(
    String.raw`${declaration}compiled\s*=\s*${literal}\s*;\s*if\s*\(compiled\s*===\s*null\)\s*return\s+null\s*;\s*${declaration}prefix\s*=\s*["']${STAMP_PREFIX}["']\s*;\s*`,
    String.raw`compiled\.slice\(prefix\.length\)`,
    `${stampOrigin}${comparison}${origin}`
  ),
  readerPattern(
    '',
    String.raw`${literal}\.slice\(${STAMP_PREFIX.length}\)`,
    `${origin}${comparison}${stampOrigin}`
  ),
  readerPattern(
    '',
    String.raw`${literal}\.slice\(${STAMP_PREFIX.length}\)`,
    `${stampOrigin}${comparison}${origin}`
  ),
];

function internal(root, path) {
  const rel = relative(root, realpathSync(path));
  check(rel && rel !== '..' && !rel.startsWith('../'), REFUSED);
  return resolve(root, rel);
}

function findHealth(root, path = root, out = [], limit = { visits: 0 }) {
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    check(++limit.visits <= 80_000, REFUSED);
    const child = join(path, entry.name);
    if (entry.isDirectory() && entry.name !== 'node_modules') findHealth(root, child, out, limit);
    if (entry.isFile() && child.endsWith(HEALTH_ROUTE)) out.push(internal(root, child));
  }
  return out;
}

function reachableFiles(root, start, server) {
  const pending = [start];
  const seen = new Set();
  while (pending.length) {
    const path = internal(root, pending.pop());
    if (seen.has(path)) continue;
    seen.add(path);
    check(seen.size <= 2000, REFUSED);
    const source = readBounded(path, JS_LIMIT).toString('utf8');
    for (const [, target] of source.matchAll(/\brequire\(["'](\.{1,2}\/[^"'\r\n]+\.js)["']\)/gu)) {
      // Restrict local JavaScript inspection to the server runtime and its chunks.
      const file = resolve(dirname(path), target);
      if (file.startsWith(`${server}/`)) pending.push(file);
    }
    for (const [, ids] of source.matchAll(/\.X\(\s*\d+\s*,\s*\[([0-9, ]*)\]/gu)) {
      for (const id of ids
        .split(',')
        .map(part => part.trim())
        .filter(Boolean)) {
        pending.push(join(server, 'chunks', `${id}.js`));
      }
    }
  }
  return seen;
}

export function inspectPackagedHealth(directory, stamp, measured) {
  const root = realpathSync(directory);
  check(lstatSync(root).isDirectory(), REFUSED);
  const routes = findHealth(root);
  check(routes.length === 1, REFUSED);
  const [route] = routes;
  const server = route.slice(0, -'/app/api/health/route.js'.length);
  const expected = encode({ stamp, measured });
  let evidence = 0;
  for (const file of reachableFiles(root, route, server)) {
    const source = readBounded(file, JS_LIMIT).toString('utf8');
    if (!source.includes(STAMP_PREFIX)) continue;
    const literals = source.match(/["']INTERDOMESTIK_RELEASE_STAMP_V1:[A-Za-z0-9_-]+["']/gu);
    const matches = readers.flatMap(reader => [...source.matchAll(reader)]);
    check(literals?.length === 1 && matches.length === 1, REFUSED);
    const { payload, origin } = matches[0].groups;
    const bytes = Buffer.from(payload, 'base64url');
    const parsed = parseBytes(bytes, 'COMPILED_RELEASE');
    exact(parsed, ['stamp', 'measured'], REFUSED);
    check(
      bytes.toString('base64url') === payload &&
        bytes.equals(expected) &&
        parsed.stamp.origin === parsed.measured.origin &&
        parsed.stamp.origin === origin,
      REFUSED
    );
    evidence += 1;
  }
  check(evidence === 1, REFUSED);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [builder, directory, buildId] = process.argv.slice(2);
    check(builder === 'docker' || builder === 'vercel', REFUSED);
    const env = process.env;
    const stamp = releaseStamp(preparationReceipt(env), env.RELEASE_CONFIG_SHA256, buildId);
    const profile = profileFromEnv(process.env);
    const expected =
      builder === 'vercel' ? join(directory, 'functions/api/health.func') : directory;
    inspectPackagedHealth(expected, stamp, profile[builder]);
  } catch (error) {
    console.error(codeOf(error));
    process.exitCode = 1;
  }
}
