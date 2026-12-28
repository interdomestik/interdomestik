import { z } from 'zod';
import {
  registerClaimInput,
  registerId,
  registerText,
  registerTimestamp,
  registerUuid,
} from './case-register-input';

type ProofTextRange = readonly [
  first: number,
  last: number,
  hidden?: false | { first?: number; last?: number },
];

// Migration 0132 checks the same sets. Each row is nonvisible. The third column
// narrows the hidden range or exempts the entire row from the hidden check.
const proofTextRanges = [
  [0x034f, 0x034f],
  [0xfe00, 0xfe0f],
  [0x0001, 0x0020, { last: 0x001f }], // Space
  [0x007f, 0x00a0, { last: 0x009f }], // No-break space
  [0x00ad, 0x00ad],
  [0x061c, 0x061c],
  [0x115f, 0x115f],
  [0x1160, 0x1160],
  [0x1680, 0x1680, false], // Ogham space mark
  [0x17b4, 0x17b4],
  [0x17b5, 0x17b5],
  [0x180b, 0x180f],
  [0x2000, 0x200f, { first: 0x200b }], // Typographic spaces U+2000–U+200A
  [0x2028, 0x202f, { last: 0x202e }], // Narrow no-break space
  [0x205f, 0x206f, { first: 0x2060 }], // Medium mathematical space
  [0x2800, 0x2800],
  [0x3000, 0x3000, false], // Ideographic space
  [0x3164, 0x3164],
  [0xfeff, 0xfeff],
  [0xffa0, 0xffa0],
  [0xfff0, 0xfffb],
  [0x13430, 0x1343f],
  [0x1bca0, 0x1bca3],
  [0x1d173, 0x1d17a],
  [0xe0000, 0xe0fff],
] as const satisfies readonly ProofTextRange[];

export function classifyProofText(text: string) {
  let hasVisible = false;
  let hasHidden = false;
  // String iteration keeps surrogate pairs together and yields lone surrogates as-is.
  for (const character of text) {
    const point = character.codePointAt(0)!;
    const range: ProofTextRange | undefined = proofTextRanges.find(
      ([first, last]) => point >= first && point <= last
    );
    if (!range) {
      hasVisible = true;
    } else {
      const [first, last, hidden] = range;
      if (
        hidden !== false &&
        point >= (hidden?.first ?? first) &&
        point <= (hidden?.last ?? last)
      ) {
        hasHidden = true;
      }
    }
    if (hasVisible && hasHidden) break;
  }
  return { hasVisible, hasHidden };
}

function describeCodePoint(point: number) {
  const hex = point.toString(16).toUpperCase();
  const escape = '\\';
  return point <= 0xffff ? `${escape}u${hex.padStart(4, '0')}` : `${escape}u{${hex}}`;
}

function describeRange([first, last]: ProofTextRange) {
  const start = describeCodePoint(first);
  return first === last ? start : `${start}-${describeCodePoint(last)}`;
}

// Keep the previous pattern text in Zod's invalid_format issue and default message.
const [joiner, selectors, ...otherRanges] = proofTextRanges;
const visibleProofDiagnostic = `/(?!${describeRange(joiner)}|[${describeRange(selectors)}])[^${otherRanges.map(describeRange).join('')}]/u`;

const proofText = (maxLength: number) =>
  registerText(maxLength).check(({ value, issues }) => {
    if (classifyProofText(value).hasVisible) return;
    issues.push({
      origin: 'string',
      code: 'invalid_format',
      format: 'regex',
      input: value,
      pattern: visibleProofDiagnostic,
      continue: true,
    });
  });
const proofReference = (maxLength: number) =>
  proofText(maxLength).refine(value => !classifyProofText(value).hasHidden);

export const recipientProofInput = z.strictObject({
  destination: proofText(500),
  addressSource: z.enum(['policy_or_contract', 'official_register', 'earlier_reply']),
  sourceReference: proofReference(1000),
});

export const recipientProofQuery = registerClaimInput
  .extend({ correspondenceId: registerUuid })
  .strict();
const eventInput = recipientProofQuery.extend({
  correlationId: registerUuid,
  eventAt: registerTimestamp,
});
const evidenceInput = z.union([
  z.strictObject({ documentId: registerId }),
  z.strictObject({ receiptReference: proofReference(200) }),
]);

export const recordCorrespondenceObservationInputSchema = eventInput.extend({
  kind: z.enum(['delivered', 'acknowledged']),
  evidence: evidenceInput,
  attestation: proofText(4000),
});

export const correctCorrespondenceObservationInputSchema = eventInput.extend({
  correctsId: registerUuid,
  reason: proofText(2000),
});

export type Observation = z.infer<typeof recordCorrespondenceObservationInputSchema>;
export type Correction = z.infer<typeof correctCorrespondenceObservationInputSchema>;
