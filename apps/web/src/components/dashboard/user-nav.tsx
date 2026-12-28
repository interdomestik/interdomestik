'use client';

import { canAccessAdmin } from '@/actions/admin-access';
import { Link } from '@/i18n/routing';
import { authClient } from '@/lib/auth-client';
import { signOutAndRedirectToLogin } from '@/lib/auth/logout';
import { isAdmin } from '@/lib/roles.core';
import { cn } from '@/lib/utils';
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@interdomestik/ui';
import { Briefcase, LayoutTemplate, LogOut, Settings, User } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { resolveUserNavDestinations } from './user-nav-links';

type UserNavUser = Readonly<{
  id?: string;
  name?: string | null;
  email?: string | null;
  image?: string | null;
  role?: string;
}>;

type UserNavProps = Readonly<{
  user?: UserNavUser | null;
  adminAccess?: boolean;
  menuClassName?: string;
}>;

function UserNavInner({
  user,
  adminAccessOverride,
  menuClassName,
}: Readonly<{
  user: UserNavUser | null | undefined;
  adminAccessOverride?: boolean;
  menuClassName?: string;
}>) {
  const locale = useLocale();
  const [mounted, setMounted] = useState(false);
  const [adminAccess, setAdminAccess] = useState(adminAccessOverride ?? false);
  const t = useTranslations('nav');

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (adminAccessOverride !== undefined) {
      setAdminAccess(adminAccessOverride);
      return;
    }

    if (!user) return;

    const role = user.role ?? null;
    if (isAdmin(role)) {
      setAdminAccess(true);
      return;
    }

    let cancelled = false;
    canAccessAdmin()
      .then((ok: boolean) => {
        if (!cancelled) setAdminAccess(ok);
      })
      .catch(() => {
        // Ignore; keep adminAccess false.
      });

    return () => {
      cancelled = true;
    };
  }, [adminAccessOverride, user]);

  const handleSignOut = async () => {
    await signOutAndRedirectToLogin({
      locale,
      signOut: authClient.signOut,
    });
  };

  // Avoid SSR/CSR id mismatches from Radix by rendering menu only after mount.
  if (!mounted || !user) {
    return (
      <Button variant="ghost" className="relative h-9 w-9 rounded-full" disabled>
        <Avatar className="h-9 w-9">
          <AvatarFallback>...</AvatarFallback>
        </Avatar>
      </Button>
    );
  }

  const role = user.role;
  const { profileHref, settingsHref, adminHref, agentHref } = resolveUserNavDestinations(
    role,
    adminAccess
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="relative h-9 w-9 rounded-full" data-testid="user-nav">
          <Avatar className="h-9 w-9">
            <AvatarImage src={user.image || ''} alt={user.name || 'User'} />
            <AvatarFallback>{user.name?.charAt(0)?.toUpperCase() || 'U'}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className={cn('w-56 [&_[role=menuitem]]:min-h-11', menuClassName)}
        align="end"
        forceMount
      >
        <DropdownMenuLabel className="font-normal">
          <div className="flex flex-col space-y-1">
            <p className="text-sm font-medium leading-none">{user.name}</p>
            <p className="text-xs leading-none text-muted-foreground">{user.email}</p>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem asChild>
            <Link href={profileHref} className="w-full cursor-pointer">
              <User className="mr-2 h-4 w-4" />
              <span>{t('profile')}</span>
              <DropdownMenuShortcut>⇧⌘P</DropdownMenuShortcut>
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={settingsHref} className="w-full cursor-pointer">
              <Settings className="mr-2 h-4 w-4" />
              <span>{t('settings')}</span>
              <DropdownMenuShortcut>⌘S</DropdownMenuShortcut>
            </Link>
          </DropdownMenuItem>
          {adminHref && (
            <DropdownMenuItem asChild>
              <Link href={adminHref} className="w-full cursor-pointer">
                <LayoutTemplate className="mr-2 h-4 w-4" />
                <span>{t('adminDashboard')}</span>
              </Link>
            </DropdownMenuItem>
          )}
          {agentHref && (
            <DropdownMenuItem asChild>
              <Link href={agentHref} className="w-full cursor-pointer">
                <Briefcase className="mr-2 h-4 w-4" />
                <span>{t('agentWorkspace')}</span>
              </Link>
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={handleSignOut} className="min-h-11 cursor-pointer">
          <LogOut className="mr-2 h-4 w-4" />
          <span>{t('logout')}</span>
          <DropdownMenuShortcut>⇧⌘Q</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserNavFromSession() {
  const { data: session } = authClient.useSession();

  return <UserNavInner user={(session?.user as UserNavUser | undefined) ?? null} />;
}

export function UserNav({ user, adminAccess, menuClassName }: UserNavProps) {
  if (user !== undefined) {
    return (
      <UserNavInner user={user} adminAccessOverride={adminAccess} menuClassName={menuClassName} />
    );
  }

  return <UserNavFromSession />;
}
