import { lstatSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileFunction, createContext, runInContext } from 'node:vm';
import { readBounded } from './artifact.mjs';
import { releaseStamp, STAMP_PREFIX } from './build.mjs';
import { profileFromEnv } from './config.mjs';
import { preparationReceipt } from './dispatch.mjs';
import { artifactPath, runnerPath } from './paths.mjs';
import { encode } from '../release-identity/entry.mjs';
import { codeOf } from '../release-identity/errors.mjs';
import { check } from '../release-identity/schema.mjs';

const REFUSED = 'OUTPUT_IDENTITY_REFUSED';
const HEALTH_ROUTE = '/server/app/api/health/route.js';
const JS_LIMIT = 32 * 1024 * 1024;

// This function and the packaged module run in the same guest context. None of the
// module's arguments are host objects. Only the isolated identity factory is invoked.
function exerciseIdentity(runPackaged, prefix, payload, inputs) {
  const module = { id: 0, exports: {} };
  const factories = [];
  const runtime = {
    C: entry => factories.push(...Object.values(entry.modules)),
    X: () => {},
  };
  const require = path => {
    if (!path.endsWith('/webpack-runtime.js')) throw new Error('Unexpected runtime import');
    return runtime;
  };
  let input;
  const Buffer = {
    from(value, encoding) {
      if (value !== payload || encoding !== 'base64url')
        throw new Error('Unexpected stamp encoding or payload');
      return {
        toString(format) {
          if (format !== 'utf8') throw new Error('Unexpected stamp text format');
          return input;
        },
      };
    },
  };
  runPackaged(module, module.exports, require, Buffer);
  factories.push(...Object.values(module.exports?.modules ?? {}));
  let exported = module.exports;
  if (factories.length) {
    const matches = factories.filter(factory =>
      Function.prototype.toString.call(factory).includes(prefix + payload)
    );
    if (matches.length !== 1) throw new Error('Expected exactly one stamp factory');
    const inner = { id: 0, exports: {} };
    const load = () => {
      throw new Error('Unexpected import from the stamp factory');
    };
    load.d = (exports, entries) =>
      Object.defineProperties(
        exports,
        Object.fromEntries(
          Object.entries(entries).map(([name, get]) => [name, { get, enumerable: true }])
        )
      );
    load.r = exports => Object.defineProperty(exports, '__esModule', { value: true });
    matches[0](inner, inner.exports, load);
    exported = inner.exports;
  }
  const exports = Object.values(exported);
  if (exports.length !== 1 || typeof exports[0] !== 'function')
    throw new Error('Expected a single stamp reader export');
  const [readIdentity] = exports;
  const [approved, ...mismatches] = inputs;
  input = approved;
  const identity = JSON.stringify(readIdentity());
  for (const mismatch of mismatches) {
    input = mismatch;
    try {
      readIdentity();
    } catch {
      continue;
    }
    throw new Error('Stamp reader accepted an origin mismatch');
  }
  return identity;
}

function probeIdentity(source, payload, stamp, measured) {
  const differentOrigin = 'https://inspection.invalid';
  const changedMeasurement = { ...measured, origin: differentOrigin };
  const inputs = [
    { stamp, measured },
    { stamp, measured: changedMeasurement },
    { stamp: { ...stamp, origin: differentOrigin }, measured: changedMeasurement },
  ].map(input => encode(input).toString('utf8'));
  try {
    const context = createContext(Object.create(null), {
      codeGeneration: { strings: false, wasm: false },
      microtaskMode: 'afterEvaluate',
    });
    context.runPackaged = compileFunction(source, ['module', 'exports', 'require', 'Buffer'], {
      parsingContext: context,
    });
    const args = [STAMP_PREFIX, payload, inputs].map(argument => JSON.stringify(argument));
    // Executing the isolated compiled stamp reader is the inspector's purpose (owner A14 decision 2026-12-15).
    const invocation = `(${exerciseIdentity})(runPackaged, ${args.join(', ')})`;
    // eslint-disable-next-line sonarjs/code-eval -- intended (owner A14 decision 2026-12-15)
    const result = runInContext(invocation, context, { timeout: 500 }); // NOSONAR -- intended (A14)
    return encode(JSON.parse(result)).equals(encode(stamp));
  } catch {
    return false;
  }
}

function findHealth(root) {
  let visits = 0;
  const routes = [];
  function walk(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      check(++visits <= 80_000, REFUSED);
      const child = join(directory, entry.name);
      if (entry.isDirectory() && entry.name !== 'node_modules') {
        walk(artifactPath(root, child, REFUSED));
      }
      if (entry.isFile() && child.endsWith(HEALTH_ROUTE)) {
        routes.push(artifactPath(root, child, REFUSED));
      }
    }
  }
  walk(root);
  return routes;
}

function reachableFiles(root, start, server) {
  const pending = [start];
  const seen = new Set();
  while (pending.length) {
    const path = artifactPath(root, pending.pop(), REFUSED, 'follow');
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
  const payload = encode({ stamp, measured }).toString('base64url');
  let evidence = 0;
  for (const file of reachableFiles(root, route, server)) {
    const source = readBounded(file, JS_LIMIT).toString('utf8');
    if (!source.includes(STAMP_PREFIX)) continue;
    const literals = source.match(/["']INTERDOMESTIK_RELEASE_STAMP_V1:[A-Za-z0-9_-]+["']/gu);
    check(literals?.length === 1 && literals[0].slice(1, -1) === STAMP_PREFIX + payload, REFUSED);
    check(probeIdentity(source, payload, stamp, measured), REFUSED);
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
    const root = runnerPath(directory, REFUSED);
    const expected =
      builder === 'vercel'
        ? artifactPath(root, 'functions/api/health.func', REFUSED, 'follow')
        : root;
    inspectPackagedHealth(expected, stamp, profile[builder]);
  } catch (error) {
    console.error(codeOf(error));
    process.exitCode = 1;
  }
}
