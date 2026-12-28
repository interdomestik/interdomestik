import deMessages from '@/messages/de/agent.json';
import enMessages from '@/messages/en/agent.json';
import mkMessages from '@/messages/mk/agent.json';
import sqMessages from '@/messages/sq/agent.json';
import srMessages from '@/messages/sr/agent.json';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  createLeadAction: vi.fn(),
  refresh: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock('@/actions/leads/create', () => ({ createLeadAction: hoisted.createLeadAction }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: hoisted.refresh }) }));
vi.mock('@/i18n/routing', () => ({
  Link: ({
    href,
    prefetch: _prefetch,
    children,
    ...props
  }: Omit<React.ComponentProps<'a'>, 'href'> & {
    href: { pathname: string; query: Record<string, string> };
    prefetch?: boolean;
  }) => (
    <a href={`${href.pathname}?${new URLSearchParams(href.query)}`} {...props}>
      {children}
    </a>
  ),
}));
const locale = vi.hoisted(() => ({ current: null as string | null }));
export const notices = {
  de: deMessages.agent.leads_pro.create.notice.body,
  en: enMessages.agent.leads_pro.create.notice.body,
  mk: mkMessages.agent.leads_pro.create.notice.body,
  sq: sqMessages.agent.leads_pro.create.notice.body,
  sr: srMessages.agent.leads_pro.create.notice.body,
} as const;

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) =>
    key === 'notice.body' && locale.current ? notices[locale.current as keyof typeof notices] : key,
}));
vi.mock('sonner', () => ({
  toast: { error: hoisted.toastError, success: hoisted.toastSuccess },
}));

import { CreateLeadDialog } from './CreateLeadDialog';

export function openAndFill(registration = false) {
  render(<CreateLeadDialog registration={registration} />);
  fireEvent.click(screen.getByTestId('new-lead-button'));
  fireEvent.change(screen.getByTestId('lead-form-firstname'), { target: { value: 'Arta' } });
  fireEvent.change(screen.getByTestId('lead-form-lastname'), { target: { value: 'Krasniqi' } });
  fireEvent.change(screen.getByTestId('lead-form-email'), {
    target: { value: 'arta@example.com' },
  });
  fireEvent.change(screen.getByTestId('lead-form-phone'), { target: { value: '+38344111222' } });
}

export const submit = () => fireEvent.submit(screen.getByTestId('create-lead-form'));

beforeEach(() => {
  vi.clearAllMocks();
  locale.current = null;
  hoisted.createLeadAction.mockResolvedValue({ success: true, data: { leadId: 'lead_1' } });
});

export { hoisted, locale };
