import type { LocaleQueryRetention } from '@/lib/locale-switch-href';
import type { MembershipTone } from '@/components/dashboard/membership-tone';
import type { ShellNavigationItem } from './shell-navigation';

export type FrameEntry = ShellNavigationItem &
  Readonly<{
    /** One line under the name in the sheet. */
    hint?: string;
    /** The membership's tile: green in order, amber look, white not running or not known. */
    tone?: MembershipTone;
  }>;

/** An audience is configuration: name, density and menu (design standard 1.0, sections 4 and 8). */
export type FrameMenu = Readonly<{
  /** The value of `data-wp18-theme`; there is no colour per audience. */
  audience: 'member' | 'staff' | 'agent' | 'admin';
  density: 'calm' | 'work';
  /** Short name beside the logo; the member has none. */
  name?: string;
  /** What a screen reader calls the main navigation; without it, the member's name for it. */
  label?: string;
  /** Where the logo leads. */
  homeHref: string;
  /** The phone's dock, at most four, in dock order; "more" follows them. */
  main: readonly FrameEntry[];
  /** The computer's row, at most five; without it, `main`. */
  row?: readonly FrameEntry[];
  /** The one action (the member's new case): in the phone's sheet, first in the computer's account menu. */
  action?: FrameEntry;
  /** The sheet, in groups when there are many; what the row lacks is also under "more" there. */
  more: readonly Readonly<{ label?: string; entries: readonly FrameEntry[] }>[];
  /** Listed in the account menu; in the sheet's only when the sheet has no entry for it. */
  settingsHref?: string;
  /** The person's own account page, in the account menu of the row and of the sheet. */
  profileHref?: string;
  /** The admin pages, likewise, for a person who works elsewhere and is admitted there too. */
  adminHref?: string;
  /** The agent's members, likewise, for an agent who works in another portal. */
  agentHref?: string;
  /** Second line under the person's name; without it, the role. */
  person?: Readonly<{ line: string }>;
  /** Query keys a language change keeps. */
  retainedLocaleQueryKeys?: LocaleQueryRetention;
}>;
