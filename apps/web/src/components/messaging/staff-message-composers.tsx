import { StaffClaimSection } from '@/features/staff/claims/components/staff-claim-section';
import { Lock, Send } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { MessageInput } from './message-input';

export function StaffMessageComposers({
  panel,
  replyGuidance,
  audienceGuidance,
  publicLabel,
  internalLabel,
  errorLabel,
  onSendMessage,
}: Pick<ComponentProps<typeof MessageInput>, 'audienceGuidance' | 'onSendMessage'> &
  Readonly<{
    panel: ReactNode;
    replyGuidance?: ReactNode;
    publicLabel: string;
    internalLabel: string;
    errorLabel: string;
  }>) {
  return (
    <>
      <StaffClaimSection
        label={publicLabel}
        icon={Send}
        className="border-s-4 border-s-primary"
        childErrorLabel={errorLabel}
      >
        {replyGuidance}
        {panel}
      </StaffClaimSection>
      <StaffClaimSection
        label={internalLabel}
        icon={Lock}
        className="border-s-4 border-s-amber-700"
        childErrorLabel={errorLabel}
      >
        <div className="border-s-2 border-amber-700">
          <MessageInput
            allowInternal
            audience="internal"
            audienceGuidance={audienceGuidance}
            onSendMessage={onSendMessage}
          />
        </div>
      </StaffClaimSection>
    </>
  );
}
