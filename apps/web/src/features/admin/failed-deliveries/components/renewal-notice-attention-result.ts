import type { readRenewalNoticeAttention } from '@/actions/renewal-notice-attention';

type ReadAction = typeof readRenewalNoticeAttention;
type Success = Extract<Awaited<ReturnType<ReadAction>>, { success: true }>;

export type NoticePanelData = NonNullable<Success['data']>;
export type NoticePanelResult = NoticePanelData | 'error' | 'denied';

export async function readRenewalNoticePanel(readAction: ReadAction): Promise<NoticePanelResult> {
  try {
    const result = await readAction({});
    if (result.success) return result.data ?? 'error';
    if (result.code === 'FORBIDDEN' || result.code === 'UNAUTHORIZED') return 'denied';
    return 'error';
  } catch {
    return 'error';
  }
}
