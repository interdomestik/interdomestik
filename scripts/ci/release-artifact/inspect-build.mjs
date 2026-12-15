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
const BASE64 = /^[A-Za-z0-9_-]+$/u;
const JS_LIMIT = 32 * 1024 * 1024;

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
  const evidence = [];
  for (const file of reachableFiles(root, route, server)) {
    const source = readBounded(file, JS_LIMIT).toString('utf8');
    for (const [, payload] of source.matchAll(
      /["']INTERDOMESTIK_RELEASE_STAMP_V1:([A-Za-z0-9_-]+)["']/gu
    )) {
      check(BASE64.test(payload) && payload.length <= 16_384, REFUSED);
      const bytes = Buffer.from(payload, 'base64url');
      const parsed = parseBytes(bytes, 'COMPILED_RELEASE');
      exact(parsed, ['stamp', 'measured'], REFUSED);
      check(
        bytes.toString('base64url') === payload &&
          bytes.equals(expected) &&
          source.includes(JSON.stringify(stamp.origin)) &&
          source.includes('Compiled release origin mismatch.') &&
          source.includes(STAMP_PREFIX),
        REFUSED
      );
      evidence.push(file);
    }
  }
  check(evidence.length === 1, REFUSED);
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
