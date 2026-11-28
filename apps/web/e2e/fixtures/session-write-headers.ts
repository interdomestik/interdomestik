export function sessionWriteHeaders(target: string): Record<string, string> {
  return { Origin: new URL(target).origin, 'Sec-Fetch-Site': 'same-origin' };
}
