import { SentNotice } from '../sent-notice';
import type { FreeStartCopy } from './types';
import type { useAnonymousDraftRecovery } from './use-anonymous-draft-recovery';

type Recovery = Pick<ReturnType<typeof useAnonymousDraftRecovery>, 'enabled' | 'ready' | 'state'>;

/** Only the recovery states that prove a kept copy, or prove that none was written, say so. */
function keptWhere({ enabled, ready, state }: Recovery): 'device' | 'page' | null {
  if (state === 'conflict' || state === 'retained' || state === 'saved') return 'device';
  return ready && !enabled && state === 'idle' ? 'page' : null;
}

type Props = Readonly<{
  recovery: Recovery;
  /** A summary was requested, so the facts have been sent once. */
  submitted: boolean;
  t: FreeStartCopy;
  /** A verified account saves on its own and says so in its own status. */
  verified: boolean;
}>;

export function NothingSentNotice({ recovery, submitted, t, verified }: Props) {
  if (submitted || verified) return null;
  const kept = keptWhere(recovery);
  return (
    <SentNotice
      testId="free-start-nothing-sent"
      title={t('sent.nothing')}
      detail={kept ? t(`sent.${kept}`) : undefined}
    />
  );
}
