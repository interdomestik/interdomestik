import { closeSync, fstatSync, openSync, readSync, writeSync } from 'node:fs';
import { MAX_ARCHIVE, MAX_ENTRIES, MAX_PATH_BYTES, safePath } from './artifact.mjs';
import { artifactPath } from './paths.mjs';
import { check } from '../release-identity/schema.mjs';

const REFUSED = 'HANDOFF_RESTORE_REFUSED';
const PUBLISH_REFUSED = 'HANDOFF_PUBLISH_REFUSED';
const BLOCK = 512;
const MAX_PAX = 1024;
const TYPES = { 0: 'file', 2: 'symlink', 5: 'directory', x: 'pax' };
const FLAGS = { file: '0', symlink: '2', directory: '5', pax: 'x' };
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const padded = size => Math.ceil(size / BLOCK) * BLOCK;
const zero = bytes => bytes.every(value => value === 0);

export function readAt(fd, bytes, offset) {
  check(readSync(fd, bytes, 0, bytes.length, offset) === bytes.length, REFUSED);
  return bytes;
}

function field(header, offset, length) {
  const bytes = header.subarray(offset, offset + length);
  const end = bytes.indexOf(0);
  if (end === -1) return utf8.decode(bytes);
  check(zero(bytes.subarray(end)), REFUSED);
  return utf8.decode(bytes.subarray(0, end));
}

function octal(header, offset, length) {
  const value = field(header, offset, length);
  check(/^[0-7]+$/u.test(value), REFUSED);
  return Number.parseInt(value, 8);
}

function checksum(header) {
  return header.reduce(
    (total, byte, index) => total + (index >= 148 && index < 156 ? 32 : byte),
    0
  );
}

function parseHeader(header, data) {
  const sum = field(header, 148, 6);
  check(
    /^[0-7]{6}$/u.test(sum) &&
      header[154] === 0 &&
      header[155] === 32 &&
      Number.parseInt(sum, 8) === checksum(header),
    REFUSED
  );
  check(field(header, 257, 6) === 'ustar' && field(header, 263, 2) === '00', REFUSED);
  const type = TYPES[field(header, 156, 1)];
  check(type, REFUSED);
  const prefix = field(header, 345, 155);
  let name = field(header, 0, 100);
  if (type === 'directory' && name.endsWith('/')) name = name.slice(0, -1);
  const path = safePath(prefix ? `${prefix}/${name}` : name);
  const size = octal(header, 124, 12);
  const mode = octal(header, 100, 8);
  const target = field(header, 157, 100);
  check(
    size <= MAX_ARCHIVE &&
      mode <= 0o777 &&
      (type === 'file' || type === 'pax' || size === 0) &&
      (type === 'symlink' ? Boolean(target) : !target),
    REFUSED
  );
  return { path, type, size, mode, target, data };
}

function paxRecord(key, value) {
  const body = ` ${key}=${value}\n`;
  const bytes = Buffer.byteLength(body);
  let length = bytes + 1;
  while (length !== bytes + String(length).length) {
    length = bytes + String(length).length;
  }
  return Buffer.from(`${length}${body}`);
}

function parsePax(bytes) {
  const values = {};
  let offset = 0;
  while (offset < bytes.length) {
    const end = bytes.indexOf(10, offset);
    check(end !== -1, REFUSED);
    const record = bytes.subarray(offset, end + 1);
    const match = /^([1-9]\d{0,3}) (path|linkpath)=([^\n]+)\n$/u.exec(utf8.decode(record));
    check(match && Number(match[1]) === record.length, REFUSED);
    const [, , key, value] = match;
    const limit = key === 'path' ? MAX_PATH_BYTES : 255;
    check(!Object.hasOwn(values, key) && Buffer.byteLength(value) <= limit, REFUSED);
    values[key] = value;
    offset = end + 1;
  }
  return values;
}

export function scanArchive(fd) {
  const size = fstatSync(fd).size;
  check(size >= 2 * BLOCK && size <= MAX_ARCHIVE && size % BLOCK === 0, REFUSED);
  const entries = [];
  const header = Buffer.alloc(BLOCK);
  let pax;
  for (let offset = 0; offset < size;) {
    readAt(fd, header, offset);
    if (zero(header)) {
      check(!pax && size - offset >= 2 * BLOCK && size - offset <= 20 * BLOCK, REFUSED);
      check(zero(readAt(fd, Buffer.alloc(size - offset), offset)), REFUSED);
      return entries;
    }
    check(entries.length < MAX_ENTRIES, REFUSED);
    const entry = parseHeader(header, offset + BLOCK);
    offset = entry.data + padded(entry.size);
    check(offset <= size - 2 * BLOCK, REFUSED);
    if (entry.type === 'pax') {
      check(!pax && entry.size > 0 && entry.size <= MAX_PAX, REFUSED);
      const data = readAt(fd, Buffer.alloc(padded(entry.size)), entry.data);
      check(zero(data.subarray(entry.size)), REFUSED);
      pax = parsePax(data.subarray(0, entry.size));
      continue;
    }
    if (pax?.path !== undefined) entry.path = safePath(pax.path);
    if (pax?.linkpath !== undefined) {
      check(entry.type === 'symlink', REFUSED);
      entry.target = pax.linkpath;
    }
    entries.push(entry);
    pax = undefined;
  }
  check(false, REFUSED);
}

function makeHeader({ path, type, size = 0, mode, target = '' }) {
  const header = Buffer.alloc(BLOCK);
  header.write(path, 0, 100);
  header.write(mode.toString(8).padStart(7, '0'), 100);
  header.write('0000000', 108);
  header.write('0000000', 116);
  header.write(size.toString(8).padStart(11, '0'), 124);
  header.write('00000000000', 136);
  header.write(FLAGS[type], 156);
  header.write(target, 157, 100);
  header.write('ustar\0' + '00', 257);
  header.write(`${checksum(header).toString(8).padStart(6, '0')}\0 `, 148);
  return header;
}

export function writeArchive(root, path, tree) {
  const fd = openSync(path, 'wx', 0o600);
  try {
    let size = 0;
    const write = bytes => {
      size += bytes.length;
      check(size <= MAX_ARCHIVE && writeSync(fd, bytes) === bytes.length, PUBLISH_REFUSED);
    };
    const buffer = Buffer.alloc(256 * 1024);
    for (const item of tree) {
      const records = [];
      const header = { ...item };
      if (Buffer.byteLength(item.path) > 100) {
        records.push(paxRecord('path', item.path));
        header.path = 'PaxEntry';
      }
      if (item.type === 'symlink' && Buffer.byteLength(item.target) > 100) {
        records.push(paxRecord('linkpath', item.target));
        header.target = 'PaxTarget';
      }
      if (records.length) {
        const data = Buffer.concat(records);
        write(makeHeader({ path: 'PaxHeader', type: 'pax', size: data.length, mode: 0o600 }));
        write(data);
        write(Buffer.alloc(padded(data.length) - data.length));
      }
      write(makeHeader(header));
      if (item.type !== 'file') continue;
      const input = openSync(artifactPath(root, item.path, PUBLISH_REFUSED), 'r');
      try {
        check(fstatSync(input).size === item.size, PUBLISH_REFUSED);
        for (let offset = 0; offset < item.size; offset += buffer.length) {
          const bytes = buffer.subarray(0, Math.min(buffer.length, item.size - offset));
          write(readAt(input, bytes, offset));
        }
      } finally {
        closeSync(input);
      }
      write(Buffer.alloc(padded(item.size) - item.size));
    }
    write(Buffer.alloc(2 * BLOCK));
  } finally {
    closeSync(fd);
  }
}
