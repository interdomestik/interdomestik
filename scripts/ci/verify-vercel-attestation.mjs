function verifyLegacy() {
  const metadata = JSON.parse(process.env.METADATA ?? '{}');

  function assertField(field, expected, label) {
    if (metadata[field] !== expected) {
      throw new Error(
        `Deployment ${label} metadata mismatch: expected ${expected}, got ${metadata[field] ?? 'missing'}`
      );
    }
  }

  assertField('commitSha', process.env.COMMIT_SHA, 'commit');
  assertField('sourceImageDigest', process.env.ATTESTED_IMAGE_DIGEST, 'image digest');
  assertField('vercelOutputDigest', process.env.VERCEL_OUTPUT_DIGEST, 'Vercel output digest');
}

const [mode, requestPath, output, inventory, ...extra] = process.argv.slice(2);
if (mode === '--release-v2') {
  if (!requestPath || !output || !inventory || extra.length)
    throw new Error('OUTPUT_INVENTORY_REFUSED');
  const { inventoryRequest, verifyInventory } = await import('./release-identity/artifact.mjs');
  const { stamp, imageDigest, producer } = inventoryRequest(requestPath);
  const result = verifyInventory(output, inventory, stamp, imageDigest, producer);
  process.stdout.write(`${result.buildDigest}\n`);
} else {
  verifyLegacy();
}
