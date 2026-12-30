import type { Answered } from './member-import-walk.test-support';

// How the walker writes a state and an event, for the marks it looks for and the path of a fault.

export const text = (value: unknown) =>
  JSON.stringify(value, (_key, part: unknown) => {
    if (part instanceof Map) return [...part];
    return part instanceof File ? part.name : part;
  });

export function describe(event: Answered): string {
  const { type, answer, id, says } = event;
  if (!answer) return text(event);
  const told = [says ?? answer.status, answer.code, answer.viewer].filter(Boolean).join(' ');
  return `${type}#${id} ${told}`;
}
