import { types } from 'node:util';
import { matchesUploadFileKind, type UploadFileKind } from './upload-file-kind';

import {
  ACCESSOR,
  dateTime,
  denseArray,
  isOwnReadable,
  isSnapshotRecord,
  ownKeys,
  ownValue,
} from './safe-action.check-def';
import { assertPristineObjectPrototype, isIntegrityError } from './safe-action.recheck';
import type { ObjectShape, Shape } from './safe-action.shape';

export { issuesOf } from './safe-action.issues';

type Slot = { key: PropertyKey; type: string; object?: ObjectLayout };
type ObjectLayout = { prototype: object | null; slots: Slot[] };

function referenceLayout(object: object, nested = false): ObjectLayout {
  return {
    prototype: Object.getPrototypeOf(object),
    slots: ownKeys(object).map(key => {
      const value = ownValue(object, key);
      return {
        key,
        type: typeof value,
        ...(!nested && value !== null && typeof value === 'object'
          ? { object: referenceLayout(value, true) }
          : {}),
      };
    }),
  };
}

const fileLayout = referenceLayout(new File([], ''));
const filePrototype = File.prototype;
const blobPrototype = Blob.prototype;
const fileName = Object.getOwnPropertyDescriptor(filePrototype, 'name')!.get!;
const fileTime = Object.getOwnPropertyDescriptor(filePrototype, 'lastModified')!.get!;
const blobType = Object.getOwnPropertyDescriptor(blobPrototype, 'type')!.get!;
const blobSize = Object.getOwnPropertyDescriptor(blobPrototype, 'size')!.get!;
const blobBytes = blobPrototype.arrayBuffer;

function matchesLayout(value: unknown, layout: ObjectLayout): value is object {
  if (
    !isOwnReadable(value) ||
    Object.getPrototypeOf(value) !== layout.prototype ||
    ownKeys(value).length !== layout.slots.length
  )
    return false;
  return layout.slots.every(slot => {
    const field = ownValue(value, slot.key);
    return (
      Object.hasOwn(value, slot.key) &&
      field !== ACCESSOR &&
      typeof field === slot.type &&
      (slot.object === undefined || matchesLayout(field, slot.object))
    );
  });
}

/** Validate the backing descriptors before starting any intrinsic read of the submitted File. */
export async function privateFile(value: unknown): Promise<File | null> {
  try {
    if (!matchesLayout(value, fileLayout)) return null;
    const size = Reflect.apply(blobSize, value, []);
    const name = Reflect.apply(fileName, value, []);
    const options = {
      __proto__: null,
      type: Reflect.apply(blobType, value, []),
      lastModified: Reflect.apply(fileTime, value, []),
    };
    const bytes: unknown = await Reflect.apply(blobBytes, value, []);
    assertPristineObjectPrototype();
    if (!types.isArrayBuffer(bytes) || size !== bytes.byteLength) return null;
    return new File([bytes], name, options);
  } catch (error) {
    if (isIntegrityError(error)) throw error;
    assertPristineObjectPrototype();
    return null;
  }
}

// Both callers check the File layout, including its immediate prototype, first.
function hasFileGetter(value: object, key: 'name' | 'type' | 'size', getter: () => unknown) {
  if (!isOwnReadable(filePrototype) || Object.hasOwn(value, key)) return false;
  if (key === 'name') return Object.getOwnPropertyDescriptor(filePrototype, key)?.get === getter;
  return (
    !Object.hasOwn(filePrototype, key) &&
    Object.getPrototypeOf(filePrototype) === blobPrototype &&
    isOwnReadable(blobPrototype) &&
    Object.getOwnPropertyDescriptor(blobPrototype, key)?.get === getter
  );
}

/** Bound the file by its verified size before reading bytes. */
export function fileWithin(value: unknown, maxBytes: number): boolean {
  if (!matchesLayout(value, fileLayout) || !hasFileGetter(value, 'size', blobSize)) return false;
  const { size } = value as File;
  return Number.isSafeInteger(size) && size >= 0 && size <= maxBytes;
}

/** Verify both metadata getters before reading either property. */
export function fileKindMatches(file: unknown, accept: UploadFileKind): boolean {
  if (
    !matchesLayout(file, fileLayout) ||
    !hasFileGetter(file, 'name', fileName) ||
    !hasFileGetter(file, 'type', blobType)
  )
    return false;
  const { name, type } = file as File;
  return matchesUploadFileKind(name, type, accept);
}

type Copy =
  { kind: 'value'; value: unknown } | { kind: 'invalid'; path: string } | { kind: 'defect' };

const DEFECT = Object.freeze({ kind: 'defect' } as const);
const copied = (value: unknown): Copy => ({ kind: 'value', value });
const childPath = (path: string, key: string | number) => (path ? `${path}.${key}` : String(key));

type UnionShape = Extract<Shape, { type: 'union' }>;

function discriminatedBranch(shape: UnionShape, raw: unknown, discriminator: string) {
  const tag = ownValue(raw, discriminator);
  return shape.branches.find(candidate => {
    const field = candidate.type === 'object' ? candidate.fields[discriminator] : undefined;
    return (
      (field?.type === 'enum' || field?.type === 'literal') &&
      field.values.some(value => Object.is(value, tag) || value === tag)
    );
  });
}

function objectSnapshotIssue(shape: ObjectShape, raw: unknown, path: string): string | undefined {
  if (!isSnapshotRecord(raw)) return path || '_root';
  for (const [key, field] of Object.entries(shape.fields)) {
    const issue = snapshotIssue(field, ownValue(raw, key), childPath(path, key));
    if (issue !== undefined) return issue;
  }
  return undefined;
}

type ArrayShape = Extract<Shape, { type: 'array' | 'tuple' }>;

function arraySnapshotIssue(shape: ArrayShape, raw: unknown, path: string): string | undefined {
  if (!Array.isArray(raw)) return undefined;
  for (let i = 0; i < raw.length; i += 1) {
    const field = shape.type === 'array' ? shape.element : shape.items[i];
    if (!field) continue;
    const issue = snapshotIssue(field, ownValue(raw, i), childPath(path, i));
    if (issue !== undefined) return issue;
  }
  return undefined;
}

function unionSnapshotIssue(shape: UnionShape, raw: unknown, path: string): string | undefined {
  if (shape.discriminator === null) return undefined;
  if (!isSnapshotRecord(raw)) return path || '_root';
  const branch = discriminatedBranch(shape, raw, shape.discriminator);
  return branch ? snapshotIssue(branch, raw, path) : undefined;
}

export function snapshotIssue(shape: Shape, raw: unknown, path = ''): string | undefined {
  if ('inner' in shape) {
    if (
      (shape.type === 'nullable' && raw === null) ||
      (shape.type === 'optional' && raw === undefined)
    )
      return undefined;
    return snapshotIssue(shape.inner, raw, path);
  }
  if ('coerce' in shape && shape.coerce) {
    const type = typeof raw;
    const acceptable =
      type === 'string' ||
      type === 'number' ||
      type === 'boolean' ||
      (shape.type === 'bigint' && type === 'bigint');
    return acceptable ? undefined : path || '_root';
  }
  if (shape.type === 'object') return objectSnapshotIssue(shape, raw, path);
  if (shape.type === 'union') return unionSnapshotIssue(shape, raw, path);
  if (shape.type === 'array' || shape.type === 'tuple') return arraySnapshotIssue(shape, raw, path);
  return undefined;
}

function withFrozenState<T extends object>(source: object, copy: T): Copy {
  return copied(Object.isFrozen(source) ? Object.freeze(copy) : copy);
}

function canOmitObjectFields(shape: ObjectShape, copy: object, path: string): boolean {
  for (const [key, field] of Object.entries(shape.fields)) {
    if (Object.hasOwn(copy, key)) continue;
    if (
      key in copy ||
      exactParsedInput(field, undefined, undefined, childPath(path, key)).kind !== 'value'
    )
      return false;
  }
  return true;
}

function isCopyableRecord(parsed: unknown): parsed is object {
  if (!isOwnReadable(parsed) || Array.isArray(parsed)) return false;
  const prototype = Object.getPrototypeOf(parsed);
  return prototype === null || prototype === Object.prototype;
}

function copyObject(shape: ObjectShape, raw: unknown, parsed: unknown, path: string): Copy {
  if (!isCopyableRecord(parsed)) return DEFECT;
  const copy: Record<string, unknown> = {};
  for (const key of ownKeys(parsed)) {
    if (typeof key !== 'string' || !Object.hasOwn(shape.fields, key)) return DEFECT;
    const field = shape.fields[key];
    const next = childPath(path, key);
    if (!isOwnReadable(raw)) return DEFECT;
    if (!Object.hasOwn(raw, key)) return { kind: 'invalid', path: next };
    const value = ownValue(parsed, key);
    const rawValue = ownValue(raw, key);
    if (value === ACCESSOR || rawValue === ACCESSOR) return DEFECT;
    const result = exactParsedInput(field, rawValue, value, next);
    if (result.kind !== 'value') return result;
    Object.defineProperty(copy, key, {
      value: result.value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  if (!canOmitObjectFields(shape, copy, path)) return DEFECT;
  return withFrozenState(parsed, copy);
}

function copyArray(shape: ArrayShape, raw: unknown, parsed: unknown, path: string): Copy {
  const values = denseArray(parsed, 10000);
  const source = denseArray(raw, 10000);
  if (!values || !source || !Array.isArray(parsed)) return DEFECT;
  const count = shape.type === 'tuple' ? shape.items.length : values.length;
  if (values.length > count) return DEFECT;
  const copy: unknown[] = [];
  for (let index = 0; index < count; index += 1) {
    const field = shape.type === 'array' ? shape.element : shape.items[index];
    const key = childPath(path, index);
    if (index < values.length && index >= source.length) return { kind: 'invalid', path: key };
    const result = exactParsedInput(field, source[index], values[index], key);
    if (result.kind !== 'value') return result;
    if (index < values.length) copy.push(result.value);
  }
  return withFrozenState(parsed, copy);
}

function copyUnion(shape: UnionShape, raw: unknown, parsed: unknown, path: string): Copy {
  if (shape.discriminator !== null) {
    const branch = discriminatedBranch(shape, raw, shape.discriminator);
    return branch ? exactParsedInput(branch, raw, parsed, path) : DEFECT;
  }
  for (const branch of shape.branches) {
    const result = exactParsedInput(branch, raw, parsed, path);
    if (result.kind !== 'defect') return result;
  }
  return DEFECT;
}

export function exactParsedInput(shape: Shape, raw: unknown, parsed: unknown, path = ''): Copy {
  switch (shape.type) {
    case 'optional':
      return parsed === undefined
        ? copied(parsed)
        : exactParsedInput(shape.inner, raw, parsed, path);
    case 'nullable':
      return parsed === null ? copied(parsed) : exactParsedInput(shape.inner, raw, parsed, path);
    case 'readonly':
      return exactParsedInput(shape.inner, raw, parsed, path);
    case 'object':
      return copyObject(shape, raw, parsed, path);
    case 'array':
    case 'tuple':
      return copyArray(shape, raw, parsed, path);
    case 'union':
      return copyUnion(shape, raw, parsed, path);
    case 'enum':
    case 'literal':
      return shape.values.some(value => Object.is(value, parsed) || value === parsed)
        ? copied(parsed)
        : DEFECT;
    case 'date': {
      const time = dateTime(parsed);
      return time === undefined ? DEFECT : withFrozenState(parsed as Date, new Date(time));
    }
    case 'file':
      return parsed === raw && matchesLayout(parsed, fileLayout) ? copied(parsed) : DEFECT;
    default:
      return typeof parsed === shape.type ? copied(parsed) : DEFECT;
  }
}
