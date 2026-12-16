import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { sha256 } from '../../../../scripts/ci/release-identity/entry.mjs';
import { parseBytes } from '../../../../scripts/ci/release-identity/strict-json.mjs';
import { actorNames, resources, transfers } from './catalogue';
import { pdf } from './documents';
import { digest, hosted, id, requireProof, type Plan } from './hosted-origin';
import { complete } from './outcomes';

const fence = z.strictObject({
  signing: digest,
  multipart: digest,
  initial: digest,
  confirmation: digest,
  inbound: digest,
  grants: digest,
  picker: digest,
  sharePacks: digest,
  restrictedSql: digest,
  ordinaryControls: digest,
  bodyReads: z.literal(0),
  providerCalls: z.literal(0),
  disclosures: z.literal(0),
  publications: z.literal(0),
});
const receipt = z.strictObject({
  browserSha256: digest,
  audit: z.record(z.enum(actorNames), z.record(z.enum(resources), digest)),
  transfers: z.record(
    z.enum(transfers),
    z.strictObject({
      documentId: id,
      audit: digest,
      publications: z.literal(1),
      objectSha256: digest,
    })
  ),
  overwriteDenied: digest,
  lostResponseReconciled: digest,
  failedUploadRecovered: digest,
  uploadCredential: z.strictObject({
    outcome: z.enum(['expired', 'invalidated']),
    evidence: digest,
  }),
  office: fence.nullable(),
});

export function correlate(
  plan: Plan,
  approval: string,
  browser: Buffer,
  owner: Buffer,
  pin: string
) {
  requireProof(sha256(owner) === pin);
  const result = complete(plan, approval, parseBytes(browser, 'BROWSER', 65536));
  const evidence = receipt.parse(parseBytes(owner, 'OWNER', 65536));
  requireProof(evidence.browserSha256 === sha256(browser));
  requireProof(Boolean(evidence.office) === Boolean(plan.office));
  for (const scenario of transfers) {
    requireProof(evidence.transfers[scenario].documentId === result.published[scenario]);
    requireProof(evidence.transfers[scenario].objectSha256 === pdf(plan.run + '-' + scenario).hash);
  }
  return evidence;
}

export function verifyOwnerEvidence() {
  const { plan } = hosted();
  const read = (name: string) => readFileSync(join(process.env.PW_7B_RELEASE_DIR!, name));
  correlate(
    plan,
    process.env.PW_7B_APPROVAL_SHA256!,
    read('browser.json'),
    read('owner.json'),
    process.env.PW_7B_OWNER_SHA256 ?? ''
  );
}
