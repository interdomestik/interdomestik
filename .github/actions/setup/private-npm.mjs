import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const required = new Set(['package.json', 'bin/npm-cli.js', 'bin/npx-cli.js']);
const members = [...required, 'lib', 'node_modules'];

function regularFile(line, prefix) {
  const fields = line.split(/\s+/u);
  const member = fields.at(-1);
  // With numeric owners GNU tar prints uid/gid, bsdtar prints links uid gid.
  const gnu = fields[1]?.includes('/');
  const size = Number(fields[gnu ? 2 : 4]);
  if (
    !line.startsWith('-') ||
    fields.length !== (gnu ? 6 : 9) ||
    !member.startsWith(prefix) ||
    !Number.isSafeInteger(size) ||
    size < 0
  )
    throw new Error('invalid npm archive member');
  return { name: member.slice(prefix.length), size, mode: line[3] === 'x' ? 0o755 : 0o644 };
}

function archiveFiles(listing, prefix) {
  const files = new Map();
  for (const line of listing.trimEnd().split('\n')) {
    if (line.startsWith('d')) continue;
    const file = regularFile(line, prefix);
    const { name } = file;
    if (
      files.has(name) ||
      !name.split('/').every(part => /^[\w@.+-]+$/u.test(part) && part !== '.' && part !== '..') ||
      !(required.has(name) || name.startsWith('lib/') || name.startsWith('node_modules/'))
    )
      throw new Error('invalid npm archive path');
    files.set(name, file);
  }
  if (![...required, 'lib/cli.js'].every(name => files.get(name)?.size > 0))
    throw new Error('incomplete npm archive');
  return [...files.values()];
}

export function installPrivateNpm(archive, nodeMember, cache, options) {
  const prefix = `${dirname(dirname(nodeMember))}/lib/node_modules/npm/`;
  const selected = members.map(name => prefix + name);
  // Both passes visit the same members in archive order. Never let tar create files or links.
  const list = spawnSync(
    '/usr/bin/tar',
    ['-tJvf', archive, '--numeric-owner', ...selected],
    options
  );
  if (list.status !== 0) throw new Error('invalid npm archive listing');
  const files = archiveFiles(list.stdout.toString(), prefix);
  const data = spawnSync('/usr/bin/tar', ['-xOJf', archive, ...selected], options);
  if (data.status !== 0 || data.stdout.length !== files.reduce((sum, file) => sum + file.size, 0))
    throw new Error('npm archive extraction failed');

  mkdirSync(join(cache, 'lib'));
  let offset = 0;
  for (const { name, size, mode } of files) {
    const file = join(cache, 'lib/node_modules/npm', name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data.stdout.subarray(offset, offset + size), { flag: 'wx', mode });
    offset += size;
  }
  // The distribution's bin/npm and bin/npx are symlinks. Bind both to this private Node.
  for (const cli of ['npm', 'npx']) {
    const launcher = `#!/bin/sh
bin="\${0%/*}"
exec "$bin/node" "$bin/../lib/node_modules/npm/bin/${cli}-cli.js" "$@"
`;
    writeFileSync(join(cache, 'bin', cli), launcher, { flag: 'wx', mode: 0o755 });
  }
}
