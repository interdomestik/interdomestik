import type { Commission } from '@/actions/commissions.types';
import en from '@/messages/en/common.json';
import { beforeEach, vi } from 'vitest';

const intl = vi.hoisted(() => ({ locale: 'en' }));

vi.mock('@/actions/commissions.admin', () => ({
  bulkApproveCommissions: vi.fn(),
  getAllCommissions: vi.fn(),
  getGlobalCommissionSummary: vi.fn(),
  updateCommissionStatus: vi.fn(),
}));

vi.mock('@/actions/member-referrals', () => ({
  getMemberReferralProgramSettings: vi.fn(),
  listMemberReferralRewards: vi.fn(),
  updateMemberReferralProgramSettings: vi.fn(),
  updateMemberReferralRewardStatus: vi.fn(),
}));

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));

vi.mock('@interdomestik/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/ui')>()),
  Checkbox: ({
    checked,
    onCheckedChange,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
    checked?: boolean;
    onCheckedChange?: (checked: boolean) => void;
  }) => (
    <button
      type="button"
      aria-pressed={checked}
      onClick={() => onCheckedChange?.(!checked)}
      {...props}
    />
  ),
  Select: ({
    children,
    disabled,
    value,
    onValueChange,
  }: {
    children: React.ReactNode;
    disabled?: boolean;
    value: string;
    onValueChange: (value: string) => void;
  }) => (
    <div>
      <input
        aria-label="Select value"
        value={value}
        disabled={disabled}
        onChange={event => onValueChange(event.target.value)}
      />
      {children}
    </div>
  ),
  SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  SelectValue: () => <span>Select value</span>,
}));

vi.mock('lucide-react', () => ({
  Check: () => <span>Check</span>,
  Clock: () => <span>Clock</span>,
  DollarSign: () => <span>Dollar</span>,
  PackageOpen: () => <span>Empty</span>,
}));

vi.mock('next-intl', () => ({
  useLocale: () => intl.locale,
  useTranslations: () => (key: string, values?: Record<string, string | number>) => {
    const translations: Record<string, string> = {
      title: 'Commission Management',
      'settings.title': 'Member Referral Program Settings',
      'settings.save': 'Save referral settings',
      'settings.load_error': 'Referral program settings could not be loaded.',
      'rewards.title': 'Member Referral Rewards',
      'rewards.reward_label': 'Reward {id} • {amount}',
      'commissions.title': 'All Commissions',
      'commissions.bulk_approve': 'Bulk approve',
      'commissions.action_failed': 'Commission action failed',
      readFailed: en.common.officeList.readFailed,
    };

    return Object.entries(values ?? {}).reduce(
      (result, [name, replacement]) => result.replace(`{${name}}`, String(replacement)),
      translations[key] ?? key
    );
  },
}));

export const commission: Commission = {
  id: 'commission-1',
  agentId: 'agent-1',
  agentName: 'Agent Smith',
  agentEmail: 'agent@example.com',
  memberId: 'member-1',
  memberName: 'Jane Member',
  memberEmail: 'jane@example.com',
  subscriptionId: 'sub-1',
  type: 'renewal',
  amount: '25.00',
  currency: 'EUR',
  status: 'pending',
  earnedAt: new Date('2026-03-20T10:00:00Z'),
  paidAt: null,
  metadata: {},
};

beforeEach(async () => {
  vi.clearAllMocks();
  intl.locale = 'en';

  const commissionsAdmin = await import('@/actions/commissions.admin');
  vi.mocked(commissionsAdmin.getAllCommissions).mockResolvedValue({
    success: true,
    data: [commission],
  });
  vi.mocked(commissionsAdmin.getGlobalCommissionSummary).mockResolvedValue({
    success: true,
    data: {
      totalPending: 25,
      totalApproved: 10,
      totalPaid: 5,
      pendingCount: 1,
      approvedCount: 1,
      paidCount: 1,
    },
  });
  vi.mocked(commissionsAdmin.bulkApproveCommissions).mockResolvedValue({
    success: true,
    data: { count: 1 },
  });

  const memberReferrals = await import('@/actions/member-referrals');
  vi.mocked(memberReferrals.getMemberReferralProgramSettings).mockResolvedValue({
    success: true,
    data: {
      tenantId: 'tenant_ks',
      enabled: true,
      rewardType: 'fixed',
      fixedRewardCents: 750,
      percentRewardBps: null,
      settlementMode: 'credit_or_payout',
      payoutThresholdCents: 10000,
      fraudReviewEnabled: true,
      currencyCode: 'EUR',
      qualifyingEventType: 'first_paid_membership',
      version: 'v1',
    },
  });
  vi.mocked(memberReferrals.listMemberReferralRewards).mockResolvedValue({
    success: true,
    data: [
      {
        id: 'reward-1234',
        tenantId: 'tenant_ks',
        referralId: 'ref-1',
        subscriptionId: 'sub-2',
        referrerMemberId: 'referrer-1',
        referredMemberId: 'referred-1',
        qualifyingEventId: 'txn-1',
        qualifyingEventType: 'first_paid_membership',
        rewardType: 'fixed',
        status: 'pending',
        rewardCents: 750,
        rewardPercentBps: null,
        currencyCode: 'EUR',
        earnedAt: new Date('2026-03-21T10:00:00Z'),
        approvedAt: null,
        creditedAt: null,
        paidAt: null,
        voidedAt: null,
        updatedAt: new Date('2026-03-21T10:00:00Z'),
        metadata: {},
      },
    ],
  });
});

export { intl };
