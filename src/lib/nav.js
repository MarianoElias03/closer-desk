// The sidebar's tabs (the bottom bar on a phone). You can reorder them and hide most of them
// (Edit sidebar, or Settings > Sidebar); Today and Settings always stay. Tasks starts hidden.
export const NAV = [
  { href: '/dashboard', label: 'Today', icon: 'today' },
  { href: '/dm', label: 'DM Setting', icon: 'chat', role: 'dm' },
  { href: '/leads', label: 'Leads', icon: 'users' },
  // your tasks and timeless callbacks; off until you switch it on (Edit sidebar)
  { href: '/tasks', label: 'Tasks', icon: 'check' },
  // Instagram DMs; in the phone's bottom bar only once Instagram is connected
  { href: '/inbox', label: 'Inbox', icon: 'mail', inbox: true },
  // Dialling, Closing, Bookings and Closer flow: one Reporting tab, with tabs across the top of each
  { href: '/reporting', label: 'Reporting', short: 'Reports', icon: 'chart', reports: true },
  { href: '/calendar', label: 'Calendar', icon: 'calendar' },
  { href: '/teams', label: 'Teams', icon: 'trophy' },
  { href: '/overall', label: 'Overall', icon: 'chart', all: true },
  { href: '/overall/calendar', label: 'Calendar', icon: 'calendar', all: true },
  // not in the phone's bottom bar (it's full); on a phone it's reached from Settings
  { href: '/automations', label: 'Automations', icon: 'bolt', desktop: true },
  { href: '/integrations', label: 'Integrations', icon: 'layers', desktop: true },
  { href: '/settings', label: 'Settings', icon: 'settings' }
  // Admin: from Settings, and a Reporting tab for admin accounts
];

export const DEFAULT_HIDDEN = ['/tasks'];

/** Tabs in your order; ones you haven't placed keep their usual spot after the rest. */
export function orderNav(list, layout) {
  const order = layout?.order || [];
  const rank = (n) => {
    const i = order.indexOf(n.href);
    return i === -1 ? 1000 + NAV.indexOf(n) : i;
  };
  return [...list].sort((a, b) => rank(a) - rank(b));
}
