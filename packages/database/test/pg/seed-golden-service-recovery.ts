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

type RecoveryState = { id?: string; uncertain: boolean; absent: number };

async function removeOwned(control: RecoveryControl, container: string, state: RecoveryState) {
  state.absent = 0;
  await control.verify(container);
  state.id = container;
  try {
    await control.invoke(['rm', '--force', '--volumes', container]);
  } catch {
    // rm may have succeeded despite a lost response. Still join the absence readback.
    state.uncertain = true;
  }
}

async function recoverOnce(control: RecoveryControl, state: RecoveryState, attempt: number) {
  try {
    const container = await discoverOwned(control, state.id);
    if (container) {
      await removeOwned(control, container, state);
      return false;
    }
    state.absent++;
    // A lost run reply can precede late creation: require a reconciliation window,
    // three consecutive empty readbacks, and an identity we actually observed.
    return Boolean(
      state.id && state.absent >= (state.uncertain ? 3 : 2) && (!state.uncertain || attempt >= 5)
    );
  } catch (error) {
    if (error instanceof GoldenOwnershipError) throw error;
    state.absent = 0;
    state.uncertain = true;
    return false;
  }
}

async function retryRecovery(control: RecoveryControl, state: RecoveryState, attempt: number) {
  if (await recoverOnce(control, state, attempt)) return;
  if (attempt === 8)
    throw new Error('GOLDEN_DOCKER_RECOVERY_REQUIRED: stable owned-container absence unproved');
  await control.delay();
  await retryRecovery(control, state, attempt + 1);
}

/** Reconcile uncertain Docker replies; only a full ownership readback authorizes removal. */
export async function reconcileGoldenContainer(control: RecoveryControl) {
  const state: RecoveryState = {
    id: control.handle.id,
    uncertain: !control.handle.id,
    absent: 0,
  };
  const report = () => {
    const handle = Object.freeze({ ...control.handle, id: state.id });
    if (control.reportRecovery) control.reportRecovery(handle);
    else process.stderr.write(`GOLDEN_RECOVERY_REQUIRED ${JSON.stringify(handle)}\n`);
  };
  try {
    const { id } = state;
    requireOwnership(!id || /^[a-f0-9]{64}$/u.test(id), 'recovery requires a complete recorded ID');
    await retryRecovery(control, state, 0);
  } catch (error) {
    report();
    throw error;
  }
}
