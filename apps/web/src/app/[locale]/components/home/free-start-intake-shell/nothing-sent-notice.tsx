import { SentNotice } from '../sent-notice';
import type { FreeStartCopy } from './types';
import type { useAnonymousDraftRecovery } from './use-anonymous-draft-recovery';

type Recovery = Pick<
  ReturnType<typeof useAnonymousDraftRecovery>,
  'enabled' | 'offer' | 'ready' | 'state'
>;

/**
 * Only a stored copy of the facts in view, or the proof that none was written, says so. An older
 * copy (retained, conflict) is not these facts; the recovery band explains it.
 */
function keptWhere({ enabled, ready, state }: Recovery): 'device' | 'page' | null {
  if (state === 'saved') return 'device';
  return ready && !enabled && state === 'idle' ? 'page' : null;
}

type Props = Readonly<{
  recovery: Recovery;
  /** A summary was requested, or the facts come from an earlier visit that may have done so. */
  maybeSent: boolean;
  t: FreeStartCopy;
  /** A verified account saves on its own and says so in its own status. */
  verified: boolean;
}>;

export function NothingSentNotice({ maybeSent, recovery, t, verified }: Props) {
  if (verified) return null;
  const kept = keptWhere(recovery);
  const unsent = !maybeSent && !recovery.offer;
  if (!unsent && kept !== 'device') return null;
  return (
    <SentNotice
      testId="free-start-nothing-sent"
      title={unsent ? t('sent.nothing') : undefined}
      detail={kept ? t(`sent.${kept}`) : undefined}
    />
  );
}
