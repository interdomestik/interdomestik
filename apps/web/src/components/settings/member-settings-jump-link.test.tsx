import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { MemberSettingsFrame } from './member-settings-frame';

const sections = {
  account: [{ id: 'profile', title: 'Profile', content: <p>Profile form</p> }],
  preferences: [{ id: 'notifications', title: 'Notifications', content: <p>Prefs</p> }],
  terms: <p>Terms</p>,
};

describe('MemberSettingsFrame jump link', () => {
  it('links in-page to the named section with a touch-sized, focus-visible anchor', () => {
    render(
      <MemberSettingsFrame
        title="Settings"
        description="Manage."
        jumpLink={{ sectionId: 'notifications', label: 'Go to notification preferences' }}
        {...sections}
      />
    );

    const link = screen.getByRole('link', { name: 'Go to notification preferences' });
    expect(link).toHaveAttribute('href', '#notifications');
    expect(link.className).toContain('min-h-11');
    expect(link.className).toContain('focus-visible:ring-2');
    expect(document.getElementById('notifications')).not.toBeNull();
  });

  it('renders no link when none is given', () => {
    render(<MemberSettingsFrame title="Settings" description="Manage." {...sections} />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('has the jump copy in all five locales', () => {
    for (const locale of ['sq', 'en', 'mk', 'sr', 'de']) {
      const messages = JSON.parse(
        readFileSync(`${process.cwd()}/src/messages/${locale}/dashboard.json`, 'utf8')
      );
      expect(messages.dashboard.settings_page.notifications_jump).toEqual(expect.any(String));
      expect(messages.dashboard.settings_page.notifications_jump.length).toBeGreaterThan(3);
    }
  });
});
