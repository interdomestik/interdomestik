'use client';

import { useLocaleSwitch } from '@/hooks/use-locale-switch';
import type { AppLocale } from '@/i18n/locales';
import { Link } from '@/i18n/routing';
import { authClient } from '@/lib/auth-client';
import { signOutAndRedirectToLogin } from '@/lib/auth/logout';
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@interdomestik/ui';
import { Check, ChevronUp, Globe, Home, LogOut, Plus, Settings, User } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { ClientShellUser } from '@/components/shell/client-shell-user';
import { getRoleLabel } from '@/lib/roles-i18n';
import { cn } from '@/lib/utils';

const LANGUAGES = [
  { locale: 'en', flag: '🇬🇧', name: 'English' },
  { locale: 'sq', flag: '🇦🇱', name: 'Shqip' },
  { locale: 'mk', flag: '🇲🇰', name: 'Македонски' },
  { locale: 'sr', flag: '🇷🇸', name: 'Srpski' },
  { locale: 'de', flag: '🇩🇪', name: 'Deutsch' },
] as const satisfies readonly { locale: AppLocale; flag: string; name: string }[];

/** The languages named first keep their order; the others follow in theirs. */
const rank = (first: readonly AppLocale[], locale: AppLocale) =>
  first.includes(locale) ? first.indexOf(locale) : first.length;

type MenuAction = Readonly<{ href: string; title: string }>;

function SidebarUserMenuInner({
  user,
  retainedLocaleQueryKeys,
  profileHref,
  settingsHref,
  firstLocales = [],
  menuClassName,
  line,
  action,
  currentPath,
  theme,
}: Readonly<{
  user: ClientShellUser | null;
  retainedLocaleQueryKeys: readonly string[];
  profileHref?: string;
  settingsHref?: string;
  firstLocales?: readonly AppLocale[];
  menuClassName?: string;
  line?: string;
  action?: MenuAction;
  currentPath?: string;
  theme?: string;
}>) {
  const locale = useLocale();
  const t = useTranslations('nav');
  const tCommon = useTranslations('common');
  const switchLocale = useLocaleSwitch(retainedLocaleQueryKeys);

  const handleSignOut = async () => {
    await signOutAndRedirectToLogin({
      locale,
      signOut: authClient.signOut,
    });
  };

  if (!user) return null;

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              aria-label={user.name || user.email || tCommon('roles.member')}
              className="rounded-xl border border-slate-200 bg-white/80 transition-colors hover:bg-slate-50 data-[state=open]:bg-slate-100 data-[state=open]:text-slate-900 group-data-[state=collapsed]:mx-auto"
              data-testid="sidebar-user-menu-button"
            >
              <Avatar className="h-8 w-8 shrink-0 rounded-lg bg-primary/10 text-primary">
                <AvatarImage src={user.image || ''} alt={user.name || ''} />
                <AvatarFallback className="rounded-lg bg-primary/10 text-primary font-bold">
                  {user.name?.[0]?.toUpperCase() || 'U'}
                </AvatarFallback>
              </Avatar>
              <div className="grid min-w-0 flex-1 text-left text-sm leading-tight group-data-[state=collapsed]:hidden">
                <span className="truncate font-semibold">{user.name}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {line ??
                    getRoleLabel(
                      tCommon,
                      (user as { role?: string }).role,
                      tCommon('roles.member')
                    )}
                </span>
              </div>
              <ChevronUp className="ml-auto size-4 text-muted-foreground group-data-[state=collapsed]:hidden" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            data-wp18-theme={theme}
            className={cn(
              'w-[--radix-dropdown-menu-trigger-width] min-w-56 rounded-xl border border-slate-200 bg-white/95 shadow-xl backdrop-blur [&_[role=menuitem]]:min-h-11',
              menuClassName
            )}
            side="bottom"
            align="end"
            sideOffset={4}
          >
            <DropdownMenuLabel className="p-0 font-normal">
              <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                <Avatar className="h-8 w-8 rounded-lg">
                  <AvatarImage src={user.image || ''} alt={user.name || ''} />
                  <AvatarFallback className="rounded-lg">{user.name?.[0]}</AvatarFallback>
                </Avatar>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-semibold">{user.name}</span>
                  <span className="truncate text-xs">{user.email}</span>
                </div>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {action && (
              <DropdownMenuItem asChild>
                <Link
                  href={action.href}
                  className="cursor-pointer font-semibold"
                  aria-current={currentPath === action.href ? 'page' : undefined}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  {action.title}
                </Link>
              </DropdownMenuItem>
            )}
            {profileHref && (
              <DropdownMenuItem asChild>
                <Link href={profileHref} className="cursor-pointer">
                  <User className="mr-2 h-4 w-4" />
                  {t('profile')}
                </Link>
              </DropdownMenuItem>
            )}
            {settingsHref && (
              <DropdownMenuItem asChild>
                <Link
                  href={settingsHref}
                  className="cursor-pointer"
                  aria-current={currentPath === settingsHref ? 'page' : undefined}
                >
                  <Settings className="mr-2 h-4 w-4" />
                  {t('settings')}
                </Link>
              </DropdownMenuItem>
            )}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="cursor-pointer">
                <Globe className="mr-2 h-4 w-4" />
                <span>{t('language')}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuPortal>
                <DropdownMenuSubContent
                  data-wp18-theme={theme}
                  className={cn('[&_[role=menuitem]]:min-h-11', menuClassName)}
                >
                  {[...LANGUAGES]
                    .sort((a, b) => rank(firstLocales, a.locale) - rank(firstLocales, b.locale))
                    .map(({ locale: option, flag, name }) => (
                      <DropdownMenuItem
                        key={option}
                        onClick={() => switchLocale(option)}
                        className="cursor-pointer"
                      >
                        <span className="mr-2">{flag}</span> {name}
                        {locale === option && <Check className="ml-auto h-4 w-4" />}
                      </DropdownMenuItem>
                    ))}
                </DropdownMenuSubContent>
              </DropdownMenuPortal>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/" className="cursor-pointer">
                <Home className="mr-2 h-4 w-4" />
                {t('backToWebsite')}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={handleSignOut}
              className="min-h-11 text-red-500 focus:text-red-500 cursor-pointer"
            >
              <LogOut className="mr-2 h-4 w-4" />
              {t('logout')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function SidebarUserMenuFromSession({
  retainedLocaleQueryKeys,
  profileHref,
}: Readonly<{
  retainedLocaleQueryKeys: readonly string[];
  profileHref?: string;
}>) {
  const { data: session } = authClient.useSession();
  return (
    <SidebarUserMenuInner
      retainedLocaleQueryKeys={retainedLocaleQueryKeys}
      profileHref={profileHref}
      user={(session?.user as ClientShellUser | undefined) ?? null}
    />
  );
}

export function SidebarUserMenu({
  user,
  retainedLocaleQueryKeys = [],
  profileHref,
  settingsHref,
  firstLocales,
  menuClassName,
  line,
  action,
  currentPath,
  theme,
}: Readonly<{
  user?: ClientShellUser | null;
  retainedLocaleQueryKeys?: readonly string[];
  profileHref?: string;
  settingsHref?: string;
  /** Languages to list first; without it their order stays as it was. */
  firstLocales?: readonly AppLocale[];
  /** Sizes both menus for the frame that shows them; without it they stay as they were. */
  menuClassName?: string;
  /** Second line under the name instead of the role. */
  line?: string;
  /** The person's one action, first in the menu. */
  action?: MenuAction;
  /** Marks the entry of the page that is open. */
  currentPath?: string;
  /** The frame's look for both menus, which open outside its elements. */
  theme?: string;
}>) {
  if (user !== undefined) {
    return (
      <SidebarUserMenuInner
        user={user}
        retainedLocaleQueryKeys={retainedLocaleQueryKeys}
        profileHref={profileHref}
        settingsHref={settingsHref}
        firstLocales={firstLocales}
        menuClassName={menuClassName}
        line={line}
        action={action}
        currentPath={currentPath}
        theme={theme}
      />
    );
  }

  return (
    <SidebarUserMenuFromSession
      retainedLocaleQueryKeys={retainedLocaleQueryKeys}
      profileHref={profileHref}
    />
  );
}
