import type { PublicBillingCheckoutConfig } from '@interdomestik/domain-membership-billing/paddle-server';
import type { EntityDisclosureNoticeModel } from '@/components/commercial/entity-disclosure-notice';
import type { RefObject } from 'react';

export type PricingTableProps = Readonly<{
  userId?: string;
  email?: string;
  tenantId?: string | null;
  billingTestMode?: boolean;
  isSessionPending?: boolean;
  checkoutConfig?: PublicBillingCheckoutConfig | null;
  entityDisclosure?: EntityDisclosureNoticeModel | null;
  neutralEntryPlan?: SelfServePlanId | null;
  neutralPricingEntryUrl?: string;
  navigateTopLevel?: (href: string) => void;
}>;

export const PLAN_IDS = ['standard', 'family', 'business'] as const;
export const SELF_SERVE_PLAN_IDS = ['standard', 'family'] as const;

export type PlanId = (typeof PLAN_IDS)[number];
export type SelfServePlanId = (typeof SELF_SERVE_PLAN_IDS)[number];

export type PricingPlan = {
  id: PlanId;
  priceId: string | null;
  name: string;
  price: string;
  period: string;
  description: string;
};

export type TranslateFn = (key: string, values?: Record<string, string | number | Date>) => string;

export type ResolvedCheckoutPriceIds = Readonly<{
  standardYear: string;
  familyYear: string;
  businessYear: string | null;
}>;

export type LocalCheckoutWarningProps = Readonly<{
  plan: PricingPlan;
  t: TranslateFn;
}>;

export type PrecheckoutConfirmationProps = Readonly<{
  plan: PricingPlan;
  entityDisclosure?: EntityDisclosureNoticeModel | null;
  loading: boolean;
  t: TranslateFn;
  onContinue: () => void;
  onCancel: () => void;
}>;

export type OtpError = 'missingEmail' | 'sendFailed' | 'verify' | 'accountStop';
export type PricingEmailOtpArgs = Readonly<{
  initialEmail?: string;
  locale: string;
  tenantId?: string | null;
  onVerified: (identity: { email: string; userId?: string }) => Promise<void>;
}>;

export type OtpCheckoutStepProps = Readonly<{
  email: string;
  maskedEmail: string;
  code: string;
  destinationLocked: boolean;
  error: OtpError | null;
  status: 'sent' | null;
  cooldownSeconds: number;
  sending: boolean;
  verifying: boolean;
  emailRef: RefObject<HTMLInputElement | null>;
  codeRef: RefObject<HTMLInputElement | null>;
  t: TranslateFn;
  onEmailChange: (email: string) => void;
  onCodeChange: (code: string) => void;
  onSend: () => void;
  onBack: () => void;
  onVerify: () => void;
  onChangeEmail: () => void;
  onResend: () => void;
}>;
