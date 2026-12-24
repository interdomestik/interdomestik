'use client';

import { FunnelLandingTracker } from '@/components/analytics/funnel-trackers';
import { authClient } from '@/lib/auth-client';
import {
  PUBLIC_FREE_START_ANCHOR_HREF,
  isPublicMembershipEntryHref,
} from '@/lib/public-membership-entry';
import { getSupportContacts } from '@/lib/support-contacts';
import { resolveTenantFromHost } from '@/lib/tenant/tenant-hosts';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { getLocaleLandingCore } from '../../_core';
import { getStartClaimHrefForSession } from '../../home-v2.core';
import { FreeStartIntakeShell } from './free-start-intake-shell';
import { resolveDraftOwner } from './free-start-intake-shell/types';
import { useAccountDraftPresentation } from './free-start-intake-shell/use-account-draft-presentation';
import { HeroSection } from './hero-section';
import { PublicEntrySessionSkeleton } from './public-entry-session-skeleton';
import { PublicHelpSection } from './public-help-card';
import { PublicContactsProvider } from './public-step';

type IntakeOwner = Readonly<{ tenantId: string | null; userId: string | null }>;

/**
 * Decides when a settled session is a different intake owner.
 *
 * An anonymous instance is adopted by the owner who verifies on it, and a tenant claim that only
 * arrives after the user stays the same owner. Another account, a logout, or a tenant that moves
 * away from a known one is a different context and must not inherit the previous owner's state.
 */
function startsNewIntakeInstance(
  previous: IntakeOwner,
  next: IntakeOwner,
  verifiedOwnerId: string | null
): boolean {
  if (previous.userId === null) {
    // A verified save has already bound this instance to one owner, so a different identity
    // settling first is a different context even though no owner has ever settled here.
    return verifiedOwnerId !== null && next.userId !== null && next.userId !== verifiedOwnerId;
  }

  if (previous.userId !== next.userId) {
    return true;
  }

  return previous.tenantId !== null && previous.tenantId !== next.tenantId;
}

const HELP_HREF = '/help-now';

/** Without open sales nobody is sent to a price page: a visitor can sign in, others get the help. */
function getContinueHref(
  locale: string,
  session: ReturnType<typeof getLandingSession>,
  salesOpen: boolean
) {
  const href = getStartClaimHrefForSession({ locale, session });
  if (salesOpen || !isPublicMembershipEntryHref(href)) return href;
  return session === null ? '/login' : HELP_HREF;
}

function getLandingSession(userId: string | null, role: string | null) {
  return userId === null ? null : { userId, role: role ?? undefined };
}

function getSecondaryHref(isAnonymous: boolean, publicIntakeOpen: boolean, continueHref: string) {
  if (isAnonymous) {
    return publicIntakeOpen ? PUBLIC_FREE_START_ANCHOR_HREF : undefined;
  }
  // The link promises a new case, which the help page does not start.
  return continueHref === HELP_HREF ? undefined : continueHref;
}

type HomePageRuntimeProps = Readonly<{
  /** The country the server admitted for this host; it holds without JavaScript as well. */
  countryTenantId: string | null;
  defaultPublicTenantId: string;
  locale: string;
  neutralOtpHost: string | null;
  publicIntakeOpen: boolean;
  /** New membership sales, by the switch of the tenant. */
  salesOpen: boolean;
  /** The rest of the page for a visitor; a signed-in person does not see it. */
  story?: ReactNode;
  uiV2Enabled: boolean;
}>;

export function HomePageRuntime({
  countryTenantId,
  defaultPublicTenantId,
  locale,
  neutralOtpHost,
  publicIntakeOpen,
  salesOpen,
  story,
  uiV2Enabled,
}: HomePageRuntimeProps) {
  const router = useRouter();
  const { data: session, error, isPending, isRefetching } = authClient.useSession();
  const [hostTenantId, setHostTenantId] = useState<string | null | undefined>(undefined);
  const redirectedToRef = useRef<string | null>(null);
  const user = (
    session as { user?: { id?: string; role?: string; tenantId?: string | null } } | null
  )?.user;
  const sessionUserId = user?.id ?? null;
  const sessionUserRole = user?.role ?? null;
  const sessionTenantId = user?.tenantId ?? null;
  const lastDraftOwner = useRef<{ ownerUserId: string; tenantId: string } | null>(null);
  lastDraftOwner.current = resolveDraftOwner(
    lastDraftOwner.current,
    user,
    isPending,
    error,
    isRefetching
  );
  const draftAccount = useAccountDraftPresentation(lastDraftOwner.current);
  const [intakeOwner, setIntakeOwner] = useState<IntakeOwner>({
    tenantId: sessionTenantId,
    userId: sessionUserId,
  });
  const [intakeInstance, setIntakeInstance] = useState(0);
  const intakeInstanceRef = useRef(intakeInstance);
  const settledOwnerRef = useRef(intakeOwner.userId);
  const verifiedOwnerRef = useRef<string | null>(null);
  intakeInstanceRef.current = intakeInstance;
  settledOwnerRef.current = intakeOwner.userId;

  const startNextIntakeInstance = () => {
    verifiedOwnerRef.current = null;
    setIntakeInstance(instance => instance + 1);
  };

  /**
   * The intake instance belongs to the settled owner, not to public-entry presentation.
   *
   * A first verification adopts the live instance, so a save already in flight keeps the facts and
   * the receipt it was given. A genuinely changed owner, including a logout, starts a clean
   * instance instead, and a pending refresh decides nothing because it is not a logout.
   */
  if (
    !isPending &&
    (intakeOwner.userId !== sessionUserId || intakeOwner.tenantId !== sessionTenantId)
  ) {
    const settledOwner = { tenantId: sessionTenantId, userId: sessionUserId };
    setIntakeOwner(settledOwner);

    if (startsNewIntakeInstance(intakeOwner, settledOwner, verifiedOwnerRef.current)) {
      startNextIntakeInstance();
    }
  }

  /**
   * Binds the identity a customer just verified to the intake instance it was verified on.
   *
   * This is local UI ownership only and grants no access: the app server stays the fresh authority
   * for every save it accepts. A verification that belongs to a retired instance, or that names
   * anyone other than the identity already settled here, is refused before it can ask to save.
   */
  const onVerifiedOwner = (userId: string): boolean => {
    if (intakeInstance !== intakeInstanceRef.current) {
      return false;
    }

    if (settledOwnerRef.current !== null && settledOwnerRef.current !== userId) {
      startNextIntakeInstance();
      return false;
    }

    verifiedOwnerRef.current = userId;
    return true;
  };

  useEffect(() => {
    setHostTenantId(resolveTenantFromHost(globalThis.location.host));
  }, []);
  const landingSession = getLandingSession(sessionUserId, sessionUserRole);

  useEffect(() => {
    if (uiV2Enabled) {
      return;
    }

    const decision = getLocaleLandingCore({
      locale,
      session: getLandingSession(sessionUserId, sessionUserRole),
    });

    if (decision.kind === 'redirect' && redirectedToRef.current !== decision.destination) {
      redirectedToRef.current = decision.destination;
      router.replace(decision.destination);
    }
  }, [locale, router, sessionUserId, sessionUserRole, uiV2Enabled]);

  if (!uiV2Enabled) {
    return null;
  }

  const tenantId = sessionTenantId ?? hostTenantId ?? null;
  const shouldTrackLanding = sessionTenantId !== null || hostTenantId !== undefined;
  // `undefined` until the host is known, so that no market's own channel shows too early.
  const contactTenantId = sessionTenantId ?? countryTenantId ?? hostTenantId;
  const continueHref = getContinueHref(locale, landingSession, salesOpen);
  const primaryHref = landingSession === null ? HELP_HREF : '/member';
  const secondaryHref = getSecondaryHref(landingSession === null, publicIntakeOpen, continueHref);
  const intake = publicIntakeOpen ? (
    <FreeStartIntakeShell
      key={`intake-${intakeInstance}`}
      contactTenantId={contactTenantId}
      continueHref={continueHref}
      draftAccount={draftAccount}
      locale={locale}
      neutralOtpHost={neutralOtpHost}
      neutralOtpTenantId={defaultPublicTenantId}
      onVerifiedOwner={onVerifiedOwner}
      publicEntryEnabled={landingSession === null}
      tenantId={tenantId}
    />
  ) : null;

  const offices = getSupportContacts({ locale, tenantId: contactTenantId });
  const contacts =
    contactTenantId === undefined ? { ...offices, viberDisplay: undefined } : offices;
  // The steps of the whole page and the card at its end name the same office.
  const visitorStory =
    landingSession === null ? (
      <>
        {story}
        <PublicHelpSection contacts={contacts} />
      </>
    ) : null;

  if (isPending) {
    return (
      <PublicContactsProvider value={contacts}>
        <PublicEntrySessionSkeleton />
        <HeroSection
          locale={locale}
          primaryHref={primaryHref}
          publicIntakeOpen={publicIntakeOpen}
          secondaryHref={secondaryHref}
        />
        {intake}
        {visitorStory}
      </PublicContactsProvider>
    );
  }

  return (
    <PublicContactsProvider value={contacts}>
      {shouldTrackLanding ? (
        <FunnelLandingTracker tenantId={tenantId} locale={locale} uiV2Enabled={uiV2Enabled} />
      ) : null}
      <HeroSection
        locale={locale}
        primaryHref={primaryHref}
        publicIntakeOpen={publicIntakeOpen}
        secondaryHref={secondaryHref}
      />
      {intake}
      {visitorStory}
    </PublicContactsProvider>
  );
}
