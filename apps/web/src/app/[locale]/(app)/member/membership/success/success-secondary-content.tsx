import { MemberHotlineNotice } from '@/components/member-page/member-hotline-notice';
import { Button, Card } from '@interdomestik/ui';
import { Phone } from 'lucide-react';

type SecondaryCopy = {
  hotlineLabel: string;
  hotlineHint: string;
  disclaimerTitle: string;
  disclaimerBody: string;
  benefitsTitle: string;
  benefits: string[];
};

export function SuccessSecondaryContent(props: {
  membershipActive: boolean;
  officePhone?: { telHref: `tel:${string}`; phoneDisplay: string } | null;
  copy: SecondaryCopy;
}) {
  return (
    <>
      {props.officePhone ? (
        <Card data-testid="success-hotline" className="grid min-w-0 gap-4 p-5">
          <div className="space-y-2">
            <h2>{props.copy.hotlineLabel}</h2>
            <p className="type-small">{props.copy.hotlineHint}</p>
          </div>
          <Button asChild variant="outline">
            <a href={props.officePhone.telHref}>
              <Phone className="h-5 w-5 shrink-0" aria-hidden="true" />
              {props.officePhone.phoneDisplay}
            </a>
          </Button>
        </Card>
      ) : null}
      <MemberHotlineNotice
        testId="success-hotline-disclaimer"
        title={props.copy.disclaimerTitle}
        body={props.copy.disclaimerBody}
      />

      {props.membershipActive ? (
        <Card data-testid="success-benefits" className="grid min-w-0 gap-4 p-5">
          <h2>{props.copy.benefitsTitle}</h2>
          <ol className="list-decimal space-y-2 ps-6">
            {props.copy.benefits.map(benefit => (
              <li key={benefit}>{benefit}</li>
            ))}
          </ol>
        </Card>
      ) : null}
    </>
  );
}
