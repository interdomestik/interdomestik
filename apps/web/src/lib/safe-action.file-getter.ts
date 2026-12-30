import { isOwnReadable } from './safe-action.check-def';

const filePrototype = File.prototype;
const blobPrototype = Blob.prototype;

/** Call after verifying the File layout, including its immediate prototype. */
export function hasFileGetter(
  value: unknown,
  key: 'name' | 'type' | 'size',
  getter: () => unknown
) {
  if (!isOwnReadable(filePrototype) || Object.hasOwn(value as object, key)) return false;
  if (key === 'name') return Object.getOwnPropertyDescriptor(filePrototype, key)?.get === getter;
  return (
    !Object.hasOwn(filePrototype, key) &&
    Object.getPrototypeOf(filePrototype) === blobPrototype &&
    isOwnReadable(blobPrototype) &&
    Object.getOwnPropertyDescriptor(blobPrototype, key)?.get === getter
  );
}
