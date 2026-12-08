import { redirect } from 'next/navigation';

/**
 * Retired: agents have no claim views (owner decision 2026-12-08; agent claim access is
 * deny-by-default and client attribution never grants it). Any claimId or selected query is
 * dropped and no claim data is read or rendered.
 */
export default async function RetiredAgentWorkspaceClaimsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<never> {
  const { locale } = await params;
  redirect(`/${locale}/agent/workspace`);
}
