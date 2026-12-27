import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { LANE_STEPS } from './lane-steps.mjs';

export const DIGESTS = 'scripts/ci/test-lane-way-digests.json';
const EXTRA = {
  '.github/workflows/ci.yml': ['scripts/ci/main-coverage-reuse.mjs'],
  '.github/actions/validation-surface/action.yml': [
    'scripts/ci/main-e2e-reuse.mjs',
    'scripts/ci/legacy-validation-surface.mjs',
  ],
};

export function trackedActions(root) {
  return execFileSync('/usr/bin/git', ['ls-files', '-z', '--', '.github/actions'], {
    cwd: root,
    encoding: 'utf8',
  }).split('\0');
}

function* uses(node, seen = new Set()) {
  if (!node || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  for (const [key, value] of Object.entries(node)) {
    if (key === 'uses') yield value;
    else yield* uses(value, seen);
  }
}

function follow(ref, tracked, tags) {
  // A pattern would turn a list into text, so only a real text is read.
  const text = typeof ref === 'string' ? ref : '';
  if (!text.split('/').includes('..')) {
    if (/^\.\/\.github\/workflows\/[\w.-]+\.ya?ml$/u.test(text)) return [text.slice(2)];
    if (/^\.\/\.github\/actions\/[\w.-]+(?:\/[\w.-]+)*$/u.test(text)) {
      const dir = text.slice(2) + '/';
      const files = tracked.filter(file => file.startsWith(dir));
      if (files.includes(dir + 'action.yml') || files.includes(dir + 'action.yaml')) return files;
    }
  }
  // Only the form is read: whether Git would accept the name behind the @ is not judged.
  const [, path, name] = /^([\w-]+(?:\/[\w.-]+)+)@(\S+)$/u.exec(text) ?? [];
  if (path && !path.split('/').includes('..')) {
    if (!/^[\da-f]{40}$/iu.test(name)) tags.add(text);
    return [];
  }
  throw new Error(`unsupported or missing uses: ${JSON.stringify(ref)}`);
}

function readEntry(path, read, tracked, tags) {
  const entry = { lanes: [], next: [...(EXTRA[path] ?? [])] };
  try {
    const bytes = Buffer.from(read(path));
    // Latin-1 maps each byte one to one, including non-UTF-8 action assets.
    entry.digest = createHash('sha256')
      .update(bytes.toString('latin1').replaceAll('\r\n', '\n'), 'latin1')
      .digest('hex');
    if (path.startsWith('.github/workflows/') || /\/action\.ya?ml$/u.test(path)) {
      for (const ref of uses(yaml.load(bytes.toString()))) {
        entry.next.push(...follow(ref, tracked, tags));
      }
    }
  } catch (error) {
    entry.error = error.reason ?? error.message;
  }
  return entry;
}

// A file deleted from an action is on no way any more, yet an action whose directory held it
// may still need it. Actions can stand inside each other, so every such directory counts.
function actionLanes(path, files) {
  const around = [...files].filter(([file]) => {
    const [, directory] = /^(\.github\/actions\/.+\/)action\.ya?ml$/u.exec(file) ?? [];
    return directory && path.startsWith(directory);
  });
  return [...new Set(around.flatMap(([, { lanes }]) => lanes))];
}

// Parse each manifest once. A shared dependency belongs to every lane that reaches it.
function readWays(read, tracked) {
  const files = new Map();
  const tags = new Set();
  for (const [lane, { file }] of Object.entries(LANE_STEPS)) {
    const pending = new Set([`.github/workflows/${file}`]);
    for (const path of pending) {
      if (!files.has(path)) files.set(path, readEntry(path, read, tracked, tags));
      const entry = files.get(path);
      entry.lanes.push(lane);
      for (const next of entry.next) pending.add(next);
    }
  }
  return { files, tags };
}

function mismatch(entry, isRecorded) {
  if (!entry) return 'stale digest';
  return entry.error ?? (isRecorded ? 'changed' : 'missing digest');
}

export function checkWays(
  root,
  read = path => readFileSync(join(root, path)),
  tracked = trackedActions(root)
) {
  const recorded = JSON.parse(read(DIGESTS));
  if (!recorded || typeof recorded !== 'object' || Array.isArray(recorded))
    throw new Error(`${DIGESTS} must map paths to SHA-256 digests`);
  const { files, tags } = readWays(read, tracked);
  const blocked = new Set();
  const errors = [];
  for (const path of new Set([...files.keys(), ...Object.keys(recorded)])) {
    const entry = files.get(path);
    if (entry && !entry.error && entry.digest === recorded[path]) continue;
    const lanes = entry?.lanes ?? actionLanes(path, files);
    for (const lane of lanes) blocked.add(lane);
    const reason = mismatch(entry, Object.hasOwn(recorded, path));
    errors.push(
      `${path} (${lanes.join(', ') || 'no current lanes'}): ${reason}. read the change, then record the new digest`
    );
  }
  return { recorded, files, tags, blocked, errors };
}

export function recordWay(root, path, { recorded, files }) {
  const entry = files.get(path);
  if (!entry || entry.error)
    throw new Error(`Cannot record ${path}: ${entry?.error ?? 'not on a way'}`);
  recorded[path] = entry.digest;
  writeFileSync(join(root, DIGESTS), JSON.stringify(recorded, null, 2) + '\n');
}
