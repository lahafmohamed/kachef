import {
  IconAward,
  IconCalendarDays,
  IconClipboard,
  IconHome,
  IconLock,
  IconMessages,
  IconSettings,
  IconShield,
  IconTent,
  IconTrendingUp,
  IconUserCheck,
  IconUsers,
  IconWallet,
} from '../components/ui';

/*
 * The thirteen pages, and how the menu gathers them. A page keeps its own address and its
 * own right; only its place in the menu is decided here.
 */
const PAGES = {
  home: { to: '/', key: 'nav.dashboard', short: 'nav.dashboardShort', Icon: IconHome, end: true },
  members: { to: '/members', key: 'nav.members', short: 'nav.members', Icon: IconUsers, perm: 'members.read' },
  promotions: { to: '/promotions', key: 'nav.promotions', short: 'nav.promotions', Icon: IconTrendingUp, perm: 'promotions.read' },
  sessions: { to: '/sessions', key: 'nav.sessions', short: 'nav.sessions', Icon: IconUserCheck, perm: 'sessions.read' },
  prep: { to: '/prep-cards', key: 'nav.prepCards', short: 'nav.prepCardsShort', Icon: IconClipboard, perm: 'prep.read' },
  calendar: { to: '/calendar', key: 'nav.calendar', short: 'nav.calendar', Icon: IconCalendarDays },
  events: { to: '/events', key: 'nav.events', short: 'nav.eventsShort', Icon: IconTent, perm: 'events.read' },
  meetings: { to: '/meetings', key: 'nav.meetings', short: 'nav.meetings', Icon: IconMessages, perm: 'meetings.read' },
  treasury: { to: '/treasury', key: 'nav.treasury', short: 'nav.treasury', Icon: IconWallet, perm: 'treasury.read' },
  leaders: { to: '/leaders', key: 'nav.leaders', short: 'nav.leaders', Icon: IconShield, perm: 'leaders.read' },
  branches: { to: '/branches', key: 'nav.branches', short: 'nav.branches', Icon: IconAward, perm: 'branches.read' },
  settings: { to: '/settings', key: 'nav.settings', short: 'nav.settings', Icon: IconSettings, admin: true },
  admin: { to: '/admin', key: 'nav.admin', short: 'nav.admin', Icon: IconLock, admin: true },
};

/** Last in the sidebar: the فرق unfold under it. */
export const BRANCHES = PAGES.branches;

/** Every page, for whoever names a page by its path (the presence list). */
export const NAV_ITEMS = Object.values(PAGES);

/** The sidebar: every page, one tap away. A wider gap tells one theme from the next. */
export const SIDE_CLUSTERS = [
  [PAGES.home],
  [PAGES.members, PAGES.promotions],
  [PAGES.sessions, PAGES.prep],
  [PAGES.calendar, PAGES.events, PAGES.meetings],
  [PAGES.treasury, PAGES.leaders],
];

/** The themes: the phone's bar opens the first page of one, and the pages of one theme stand
    side by side in their title row, there where no sidebar lists them. */
export const NAV_GROUPS = [
  { label: 'nav.dashboardShort', Icon: IconHome, pages: [PAGES.home] },
  { label: 'nav.members', Icon: IconUsers, pages: [PAGES.members, PAGES.promotions] },
  { label: 'nav.sessions', Icon: IconUserCheck, pages: [PAGES.sessions, PAGES.prep] },
  { label: 'nav.agenda', Icon: IconCalendarDays, pages: [PAGES.calendar, PAGES.events, PAGES.meetings] },
  { label: 'nav.treasury', Icon: IconWallet, pages: [PAGES.treasury] },
  { label: 'nav.leaders', Icon: IconShield, pages: [PAGES.leaders] },
];

/** The phone's «Menu»: every page but the first, three to a row, a theme to each row. */
export const MENU_PAGES = [
  ...[PAGES.members, PAGES.promotions, PAGES.branches],
  ...[PAGES.sessions, PAGES.prep, PAGES.calendar],
  ...[PAGES.events, PAGES.meetings, PAGES.leaders],
  ...[PAGES.treasury, PAGES.settings, PAGES.admin],
];

export const isOn = ({ to, end }, pathname) =>
  end ? pathname === to : pathname === to || pathname.startsWith(`${to}/`);
