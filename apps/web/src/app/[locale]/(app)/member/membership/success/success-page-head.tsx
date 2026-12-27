import { PageHead, Status } from '@interdomestik/ui';

/** The welcome heading and, for an active membership, its status and the two notes under it. */
export function SuccessPageHead({
  membershipActive,
  cardNeedsAttention,
  copy,
}: Readonly<{
  membershipActive: boolean;
  cardNeedsAttention: boolean;
  copy: (key: string) => string;
}>) {
  if (!membershipActive) return <PageHead title={copy('registered_title')} />;

  return (
    <PageHead
      title={copy('title')}
      status={
        <Status tone={cardNeedsAttention ? 'attention' : 'done'}>{copy('status_active')}</Status>
      }
      description={copy('subtitle')}
    />
  );
}
