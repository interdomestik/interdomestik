export type UploadFileKind = Readonly<{ extension: string; mime: string }>;

export function matchesUploadFileKind(
  name: unknown,
  type: unknown,
  { extension, mime }: UploadFileKind
): boolean {
  return (
    typeof name === 'string' &&
    name.toLowerCase().endsWith(extension) &&
    (type === '' || type === mime)
  );
}
