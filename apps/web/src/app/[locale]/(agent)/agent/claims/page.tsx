import { redirect } from 'next/navigation';

/**
 * Retired: agents have no claim views (owner decision 2026-12-08; agent claim access is
 * deny-by-default and client attribution never grants it). The URL renders no claim data.
 */
export default async function RetiredAgentClaimsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<never> {
  const { locale } = await params;
  redirect(`/${locale}/agent/workspace`);
}
