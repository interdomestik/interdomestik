import { PwaInstallButton } from '@/components/pwa/install-button';
import { Button, Card, MembershipCard } from '@interdomestik/ui';
import { Wallet } from 'lucide-react';

type AccountCopy = {
  registeredStatus: string;
  registeredBody: string;
  cardLabel: string;
  cardIdPrefix: string;
  wallet: string;
  install: string;
};

export function SuccessAccountPanel(props: {
  membershipActive: boolean;
  cardNeedsAttention: boolean;
  memberName: string;
  memberId: string;
  memberNumber?: string | null;
  copy: AccountCopy;
}) {
  if (!props.membershipActive) {
    return (
      <Card data-testid="success-account-neutral" className="space-y-2 p-5">
        <h2>{props.copy.registeredStatus}</h2>
        <p>{props.copy.registeredBody}</p>
      </Card>
    );
  }

  const visibleMemberNumber =
    props.memberNumber || `ID-${props.memberId.slice(0, 8).toUpperCase()}`;
  return (
    <div data-testid="success-card" className="grid min-w-0 gap-2.5">
      <MembershipCard
        tone={props.cardNeedsAttention ? 'attention' : 'valid'}
        label={props.copy.cardLabel}
        title={<span className="[overflow-wrap:anywhere]">{props.memberName}</span>}
        detail={
          <>
            <span className="block">Asistenca</span>
            <span className="block">{props.copy.cardIdPrefix}</span>
            <span className="block break-all font-mono">{visibleMemberNumber}</span>
          </>
        }
      />
      <Button variant="outline">
        <Wallet className="h-5 w-5 shrink-0" aria-hidden="true" />
        {props.copy.wallet}
      </Button>
      <PwaInstallButton label={props.copy.install} />
    </div>
  );
}
