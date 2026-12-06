export type GoldenRecoveryHandle = Readonly<{
  name: string;
  label: string;
  reference: string;
  imageId: string;
  id?: string;
}>;

export class GoldenOwnershipError extends Error {}

type RecoveryControl = {
  invoke(args: string[]): Promise<string>;
  delay(): Promise<unknown>;
  discover(): Promise<string>;
  verify(id: string): Promise<unknown>;
  handle: GoldenRecoveryHandle;
  reportRecovery?(handle: GoldenRecoveryHandle): void;
};

function requireOwnership(condition: unknown, message: string): asserts condition {
  if (!condition) throw new GoldenOwnershipError(message);
}

async function discoverOwned(control: RecoveryControl, id?: string) {
  const found = (await control.discover()).split('\n').filter(Boolean);
  requireOwnership(
    found.length <= 1,
    'at most one container matches this owned random name and label'
  );
  if (found[0]) {
    requireOwnership(/^[a-f0-9]{64}$/u.test(found[0]), 'recovery requires a complete container ID');
    requireOwnership(!id || found[0] === id, 'recovery keeps the recorded container identity');
    return found[0];
  }
  if (!id) return;
  // A changed name/label does not permit us to silently forget the recorded container.
  const remaining = await control.invoke([
    'ps',
    '--all',
    '--no-trunc',
    '--filter',
    `id=${id}`,
    '--format',
    '{{.ID}}',
  ]);
  requireOwnership(!remaining || remaining === id, 'recovery found only the recorded ID');
  return remaining || undefined;
}

/** Reconcile uncertain Docker replies; only a full ownership readback authorizes removal. */
export async function reconcileGoldenContainer(control: RecoveryControl) {
  let id = control.handle.id;
  let uncertain = !id;
  let absent = 0;
  const report = () => {
    const handle = Object.freeze({ ...control.handle, id });
    if (control.reportRecovery) control.reportRecovery(handle);
    else process.stderr.write(`GOLDEN_RECOVERY_REQUIRED ${JSON.stringify(handle)}\n`);
  };
  try {
    requireOwnership(!id || /^[a-f0-9]{64}$/u.test(id), 'recovery requires a complete recorded ID');
    for (let attempt = 0; attempt < 9; attempt++) {
      try {
        const container = await discoverOwned(control, id);
        if (container) {
          absent = 0;
          await control.verify(container);
          id = container;
          try {
            await control.invoke(['rm', '--force', '--volumes', container]);
          } catch {
            // rm may have succeeded despite a lost response. Still join the absence readback.
            uncertain = true;
          }
        } else {
          absent++;
          // A lost run reply can precede late creation: require a reconciliation window,
          // three consecutive empty readbacks, and an identity we actually observed.
          if (id && absent >= (uncertain ? 3 : 2) && (!uncertain || attempt >= 5)) return;
        }
      } catch (error) {
        if (error instanceof GoldenOwnershipError) throw error;
        absent = 0;
        uncertain = true;
      }
      if (attempt < 8) await control.delay();
    }
    throw new Error('GOLDEN_DOCKER_RECOVERY_REQUIRED: stable owned-container absence unproved');
  } catch (error) {
    report();
    throw error;
  }
}
