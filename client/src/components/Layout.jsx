import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth, usePerms } from '../auth';
import { SECTIONS, isFeminine, useSection } from '../section';
import { ChangePasswordDialog } from '../pages/ChangePassword';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from './shadcn/popover';
import { NotificationsBell, NotificationSettingsDialog, PushPrompt, usePushSync } from './Notifications';
import { PresenceButton, usePresenceBeacon } from './Presence';
import {
  cn,
  Button,
  Dialog,
  SegmentedControl,
  useTheme,
  IconAward,
  IconBell,
  IconCheck,
  IconChevronDown,
  IconEye,
  IconHome,
  IconUsers,
  IconCalendar,
  IconCalendarDays,
  IconClipboard,
  IconTrendingUp,
  IconSettings,
  IconLanguages,
  IconLock,
  IconKey,
  IconLogout,
  IconMessages,
  IconMore,
  IconShield,
  IconSun,
  IconMoon,
  IconSwap,
  IconTent,
  IconWallet,
} from './ui';

const NAV_ITEMS = [
  { to: '/', key: 'nav.dashboard', short: 'nav.dashboardShort', Icon: IconHome, end: true },
  { to: '/branches', key: 'nav.branches', short: 'nav.branches', Icon: IconAward, perm: 'branches.read' },
  { to: '/members', key: 'nav.members', short: 'nav.members', Icon: IconUsers, perm: 'members.read' },
  { to: '/sessions', key: 'nav.sessions', short: 'nav.sessions', Icon: IconCalendar, perm: 'sessions.read' },
  { to: '/prep-cards', key: 'nav.prepCards', short: 'nav.prepCardsShort', Icon: IconClipboard, perm: 'prep.read' },
  { to: '/events', key: 'nav.events', short: 'nav.eventsShort', Icon: IconTent, perm: 'events.read' },
  { to: '/calendar', key: 'nav.calendar', short: 'nav.calendar', Icon: IconCalendarDays },
  { to: '/meetings', key: 'nav.meetings', short: 'nav.meetings', Icon: IconMessages, perm: 'meetings.read' },
  { to: '/treasury', key: 'nav.treasury', short: 'nav.treasury', Icon: IconWallet, perm: 'treasury.read' },
  { to: '/promotions', key: 'nav.promotions', short: 'nav.promotions', Icon: IconTrendingUp, perm: 'promotions.read' },
  { to: '/leaders', key: 'nav.leaders', short: 'nav.leaders', Icon: IconShield, perm: 'leaders.read' },
  { to: '/settings', key: 'nav.settings', short: 'nav.settings', Icon: IconSettings, admin: true },
  { to: '/admin', key: 'nav.admin', short: 'nav.admin', Icon: IconLock, admin: true },
];

// Settings and user management only exist for admins; the other pages
// follow the per-account permission levels (null = everything).
function useNavItems() {
  const { user } = useAuth();
  const { can } = usePerms();
  return NAV_ITEMS.filter((item) => {
    if (item.admin) return user?.role === 'admin';
    return !item.perm || can(item.perm);
  });
}

// 36px rows: an admin's thirteen pages fit a 1366×639 laptop screen without scrolling.
// The page you are on is a step up in surface with a hairline and its icon in the lake
// teal: the accent marks the choice without turning the row into a button.
function SidebarNav() {
  const { t } = useTranslation();
  return useNavItems().map(({ to, key, Icon, end }) => (
    <NavLink
      key={to}
      to={to}
      end={end}
      className={({ isActive }) =>
        cn(
          'focus-ring flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-[color,background-color,box-shadow] duration-150',
          isActive
            ? 'ring-inset-light inset-ring inset-ring-border bg-secondary text-foreground'
            : 'text-muted-foreground hover:bg-secondary/70 hover:text-foreground'
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon className={cn('size-4.5', isActive && 'text-primary')} />
          <span className="truncate">{t(key)}</span>
        </>
      )}
    </NavLink>
  ));
}

/* Shared look for one tab in the bottom bar. */
function TabInner({ Icon, label, active }) {
  return (
    <>
      {/* The pill behind the active icon is the bar's own (BottomNav): it slides */}
      <span
        className={cn(
          'flex h-8 w-11 items-center justify-center transition-[scale] duration-200 ease-(--ease-out-soft) short:w-8',
          active ? 'scale-105' : 'scale-95'
        )}
      >
        <Icon className="h-[1.2rem] w-[1.2rem]" />
      </span>
      <span className="max-w-full truncate">{label}</span>
    </>
  );
}

const tabClass = (active) =>
  cn(
    'focus-ring relative flex h-(--tabbar-h) w-full flex-col items-center justify-center gap-1 px-0.5 text-[0.6875rem] font-medium leading-tight transition-[color,scale] duration-150 active:scale-[0.97] short:flex-row short:gap-0.5',
    active ? 'text-primary' : 'text-muted-foreground'
  );

/**
 * Thumb-reachable tab bar — the primary navigation on phones.
 * Never more than five tabs: with six-plus destinations (admins see eight)
 * the first four stay put and the rest move behind a «More» sheet, so every
 * tab keeps a usable width on 320px-class phones.
 */
function BottomNav() {
  const { t } = useTranslation();
  const location = useLocation();
  const items = useNavItems();
  const [moreOpen, setMoreOpen] = useState(false);

  const hasOverflow = items.length > 5;
  const visible = hasOverflow ? items.slice(0, 4) : items;
  const overflow = hasOverflow ? items.slice(4) : [];
  const isItemActive = ({ to, end }) =>
    end ? location.pathname === to : location.pathname.startsWith(to);
  const moreActive = overflow.some(isItemActive);
  const tabs = visible.length + (hasOverflow ? 1 : 0);
  const at = visible.findIndex(isItemActive);
  // Where the pill rests; -1 on a page no tab leads to (nothing is lit then)
  const pill = at >= 0 ? at : moreActive ? visible.length : -1;

  return (
    <nav
      aria-label={t('nav.primary')}
      className="glass safe-b safe-x fixed inset-x-0 bottom-0 z-40 border-t border-border lg:hidden"
    >
      <ul className="relative flex items-stretch">
        {/* One pill for the whole bar, gliding from tab to tab. It moves by whole tabs
            (its box is one tab wide), so it needs no measuring, in either direction. */}
        <li
          aria-hidden="true"
          role="presentation"
          className={cn(
            'pointer-events-none absolute inset-y-0 start-0 flex flex-col items-center justify-center gap-1 transition-[translate,opacity] duration-300 ease-(--ease-out-soft) motion-reduce:transition-none short:hidden',
            pill < 0 && 'opacity-0'
          )}
          style={{ width: `${100 / tabs}%`, translate: `calc(${Math.max(0, pill)} * 100% * var(--dir))` }}
        >
          {/* The soft teal token, as on every other selected surface, not an alpha mix */}
          <span className="h-8 w-11 rounded-full bg-primary-soft ring-1 ring-primary/20" />
          {/* Stands in for the label, so the pill sits exactly behind the icon */}
          <span className="text-[0.6875rem] leading-tight">&nbsp;</span>
        </li>
        {visible.map(({ to, short, Icon, end }) => (
          <li key={to} className="flex-1">
            <NavLink to={to} end={end} className={({ isActive }) => tabClass(isActive)}>
              {({ isActive }) => <TabInner Icon={Icon} label={t(short)} active={isActive} />}
            </NavLink>
          </li>
        ))}
        {hasOverflow && (
          <li className="flex-1">
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              className={tabClass(moreActive)}
            >
              <TabInner Icon={IconMore} label={t('nav.more')} active={moreActive} />
            </button>
          </li>
        )}
      </ul>

      {hasOverflow && (
        <Dialog open={moreOpen} onClose={() => setMoreOpen(false)} title={t('nav.more')} size="sm">
          {/* Tiles, three abreast: the nine pages an admin has here fit under the thumb
              without scrolling, and each is a far bigger target than a row of text */}
          <ul className="grid grid-cols-3 gap-2 short:grid-cols-5">
            {overflow.map((item, i) => {
              const { to, key, Icon } = item;
              const active = isItemActive(item);
              return (
                <li key={to} className="animate-tile-in" style={{ animationDelay: `${60 + i * 25}ms` }}>
                  <Link
                    to={to}
                    onClick={() => setMoreOpen(false)}
                    className={cn(
                      'focus-ring group flex h-full min-h-24 flex-col items-center justify-center gap-2 rounded-2xl border px-1.5 py-3 text-center text-xs font-medium leading-snug transition-[color,background-color,border-color,scale] duration-150 active:scale-[0.97]',
                      active
                        ? 'border-primary/30 bg-primary-soft text-primary'
                        : 'border-border text-foreground hover:bg-accent hover:text-accent-foreground'
                    )}
                    aria-current={active ? 'page' : undefined}
                  >
                    <span
                      className={cn(
                        'flex h-10 w-10 items-center justify-center rounded-xl',
                        active ? 'bg-card text-primary' : 'bg-primary-soft text-primary'
                      )}
                    >
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="line-clamp-2 [overflow-wrap:anywhere]">{t(key)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Dialog>
      )}
    </nav>
  );
}

/**
 * `sub` names the قسم on screen under the app name, when there is one to name. A span,
 * not a div: in the sidebar it is also the face of the قسم menu's button. 44px is the
 * brand crop on every screen size.
 */
function Brand({ className, sub }) {
  const { t } = useTranslation();
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      {/* The name is written right beside it: alt text would only say it twice */}
      <img src="/logo-mark.png" alt="" width={44} height={44} className="h-11 w-11 shrink-0 max-[359.98px]:size-9 short:size-9" />
      <span className="min-w-0">
        {/* The narrowest phones have no room for the name on one line («Kachef Al…») */}
        <span className="block truncate text-base font-semibold text-foreground max-[359.98px]:line-clamp-2 max-[359.98px]:whitespace-normal max-[359.98px]:text-sm max-[359.98px]:leading-tight">
          {t('app.name')}
        </span>
        {/* Two lines before an ellipsis: «Section francophone garçons» is wider than the sidebar's column */}
        {sub && <span className="line-clamp-2 text-xs font-medium text-muted-foreground">{sub}</span>}
      </span>
    </span>
  );
}

/**
 * Narrows the whole app to one قسم, or back to all of them. App remounts every page on a
 * new pick, so it all loads again for that قسم. A detail page or a filtered list of the
 * old قسم would only answer «forbidden» or nothing, so the switch lands on the list page
 * of the same tab. Says whether anything changed.
 */
function useSwitchSection() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { view, setView } = useSection();
  return (v) => {
    if (v === view) return false;
    setView(v);
    navigate(`/${pathname.split('/')[1] || ''}`);
    return true;
  };
}

/** الكل / الفتيان / الفتيات / الفرنكوفون in the phone's account popover; the sidebar has SectionMenu. */
function SectionSwitcher({ onSwitched }) {
  const { t } = useTranslation();
  const { canSwitch, view } = useSection();
  const switchTo = useSwitchSection();
  if (!canSwitch) return null;
  const options = [{ value: '', label: t('section.all') }, ...SECTIONS.map((s) => ({ value: s, label: t(`section.${s}`) }))];
  return (
    <SegmentedControl
      size="sm"
      label={t('section.label')}
      value={view}
      onChange={(v) => switchTo(v) && onSwitched?.()}
      className="flex w-full"
      // Five names do not fit side by side in a 16rem popover: two by two, «Tout» on its own row
      columns={options.length > 3 ? 2 : undefined}
      options={options}
    />
  );
}

// 44px rows under a thumb (the phone's account menu), as the buttons are; 36px where a pointer aims
function MenuItem({ icon, children, ...props }) {
  return (
    <button
      type="button"
      className="focus-ring flex h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-start text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground sm:h-9"
      {...props}
    >
      {icon}
      <span className="truncate">{children}</span>
    </button>
  );
}

// Up/Down step through a popover's items the way a menu does; Tab keeps working too.
function menuArrowKeys(e) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  const items = [...e.currentTarget.querySelectorAll('button')];
  const i = items.indexOf(document.activeElement);
  const next = e.key === 'ArrowDown' ? i + 1 : (i === -1 ? items.length : i) - 1;
  items[(next + items.length) % items.length]?.focus();
}

const initialsOf = (name) => name.slice(0, 2).toUpperCase();

/** Password, notifications, language, theme and the way out: the account popover, sidebar and phone bar alike. */
function AccountItems({ onChangePassword, onNotifications }) {
  const { t, i18n } = useTranslation();
  const { user, logout, exitView } = useAuth();
  const { theme, toggle } = useTheme();
  const isAr = i18n.language === 'ar';
  const dark = theme === 'dark';
  // An admin looking at this account: its password and its notifications are not his to touch
  const viewing = !!user?.impersonated_by;
  return (
    <>
      {!viewing && (
        <>
          <MenuItem icon={<IconKey />} onClick={onChangePassword}>
            {t('auth.changePassword')}
          </MenuItem>
          <MenuItem icon={<IconBell />} onClick={onNotifications}>
            {t('push.settings')}
          </MenuItem>
        </>
      )}
      <MenuItem icon={<IconLanguages />} onClick={() => i18n.changeLanguage(isAr ? 'fr' : 'ar')}>
        {isAr ? 'Français' : 'العربية'}
      </MenuItem>
      <MenuItem icon={<IconSwap on={dark} onIcon={<IconSun />} offIcon={<IconMoon />} />} onClick={toggle}>
        {t(dark ? 'nav.lightMode' : 'nav.darkMode')}
      </MenuItem>
      <div role="separator" className="-mx-1.5 my-1.5 h-px bg-border" />
      {viewing ? (
        <MenuItem icon={<IconLogout />} onClick={exitView}>
          {t('admin.viewAs.exit')}
        </MenuItem>
      ) : (
        <MenuItem icon={<IconLogout />} onClick={logout}>
          {t('auth.signOut')}
        </MenuItem>
      )}
    </>
  );
}

/** Opening and closing for an account popover, plus the dialogs it leads to (password, notifications). */
function useAccountPopover() {
  const [open, setOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(null); // 'password' | 'notifications'
  const triggerRef = useRef(null);
  function openDialog(which) {
    // Park focus on the trigger before the dialog opens: the dialog hands focus
    // back to whatever held it when it opened, and this item is about to unmount.
    triggerRef.current?.focus();
    setOpen(false);
    setDialogOpen(which);
  }
  const close = () => setDialogOpen(null);
  const dialog = (
    <>
      <ChangePasswordDialog open={dialogOpen === 'password'} onClose={close} />
      <NotificationSettingsDialog open={dialogOpen === 'notifications'} onClose={close} />
    </>
  );
  return {
    open,
    setOpen,
    triggerRef,
    changePassword: () => openDialog('password'),
    openNotifications: () => openDialog('notifications'),
    dialog,
  };
}

const popoverMotion =
  'origin-(--radix-popover-content-transform-origin) p-1.5 data-[state=open]:animate-[dialog-in_var(--dur-base)_var(--ease-out-soft)] data-[state=closed]:animate-[dialog-out_var(--dur-fast)_ease-out_both]';

/**
 * Phone bar: the same account menu behind the signed-in user's initials. Five
 * icon buttons left the app name a few letters wide; two leave it whole. The
 * bell stays out of the menu for the same reason as in the sidebar.
 */
/**
 * «قائد · قسم الفتيات»: the role, and the قسم an account is locked into — unless
 * `withSection` is false, where the قسم is already written above (the sidebar header).
 */
function useRoleLine(withSection = true) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { fixed } = useSection();
  // حساب في قسم الفتيات حسابُ قائدة
  const role = t(
    user?.role === 'admin' ? 'admin.roleAdmin' : isFeminine(fixed) ? 'section.roleUserF' : 'admin.roleUser'
  );
  return fixed && withSection ? `${role} · ${t(`section.name${fixed}`)}` : role;
}

function AccountButton() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { canSwitch } = useSection();
  const roleLine = useRoleLine();
  const { open, setOpen, triggerRef, changePassword, openNotifications, dialog } = useAccountPopover();
  if (!user) return null;
  const name = user.display_name || user.username;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          ref={triggerRef}
          type="button"
          aria-label={`${t('nav.account')} — ${name}`}
          className="focus-ring group flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full"
        >
          <span
            aria-hidden="true"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-secondary text-xs font-semibold text-secondary-foreground transition-colors group-hover:bg-accent group-hover:text-accent-foreground group-data-[state=open]:bg-accent group-data-[state=open]:text-accent-foreground"
          >
            {initialsOf(name)}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="end"
        sideOffset={6}
        collisionPadding={12}
        aria-label={t('nav.account')}
        onKeyDown={menuArrowKeys}
        className={cn('w-64', popoverMotion)}
      >
        {/* Who is signed in: the bar itself only shows the initials */}
        <div className="px-2.5 pb-2 pt-1.5 text-sm">
          <span className="block truncate font-medium">{name}</span>
          <span className="block truncate text-xs text-muted-foreground">{roleLine}</span>
        </div>
        <div role="separator" className="-mx-1.5 mb-1.5 h-px bg-border" />
        {/* No sidebar on a phone: the قسم switcher lives here, the bar names the pick */}
        {canSwitch && (
          <>
            <div className="space-y-1.5 px-1 pb-2 pt-0.5">
              <span className="block px-1.5 text-xs font-medium text-muted-foreground">{t('section.label')}</span>
              <SectionSwitcher onSwitched={() => setOpen(false)} />
            </div>
            <div role="separator" className="-mx-1.5 mb-1.5 h-px bg-border" />
          </>
        )}
        <AccountItems onChangePassword={changePassword} onNotifications={openNotifications} />
      </PopoverContent>
      {dialog}
    </Popover>
  );
}

/**
 * Sidebar header for an admin, or an account open on all أقسام: the brand row opens the
 * قسم menu, the way a workspace switcher does, and names the pick under the app name.
 * Laid out as a grid, the five choices took 150px of a 639px laptop screen and pushed
 * the page you are on out of the nav.
 */
function SectionMenu() {
  const { t } = useTranslation();
  const { view } = useSection();
  const switchTo = useSwitchSection();
  const [open, setOpen] = useState(false);
  const options = [{ value: '', label: t('section.both') }, ...SECTIONS.map((s) => ({ value: s, label: t(`section.${s}`) }))];
  const current = (options.find((o) => o.value === view) ?? options[0]).label;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${t('section.label')} — ${current}`}
          className="focus-ring group flex w-full cursor-pointer items-center gap-2 rounded-xl p-1.5 text-start transition-colors hover:bg-accent data-[state=open]:bg-accent"
        >
          <Brand className="min-w-0 flex-1" sub={current} />
          <IconChevronDown className="text-muted-foreground transition-transform duration-200 ease-(--ease-out-soft) group-data-[state=open]:rotate-180" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        aria-label={t('section.label')}
        onKeyDown={menuArrowKeys}
        // Lands on the current pick, so Up/Down start from where you are
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          e.target.querySelector('[aria-pressed="true"]')?.focus();
        }}
        className={cn('w-(--radix-popover-trigger-width)', popoverMotion)}
      >
        <span className="block px-2.5 pb-1.5 pt-1 text-xs font-medium text-muted-foreground">{t('section.label')}</span>
        {options.map((o) => {
          const active = o.value === view;
          return (
            <MenuItem
              key={o.value}
              aria-pressed={active}
              icon={<IconCheck className={cn('text-primary', !active && 'invisible')} />}
              onClick={() => {
                setOpen(false);
                switchTo(o.value);
              }}
            >
              {o.label}
            </MenuItem>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Sidebar footer: a single row saying who is signed in, with whatever is passed
 * as children (the bell) beside it. Password, language, theme and sign-out open
 * from that row in a popover instead of stacking up as full-width buttons, so
 * the nav above keeps the height. The bell stays outside on purpose — an unread
 * count hidden behind a click is a count nobody sees.
 */
function AccountMenu({ children }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  // The header names the قسم; here it only cut the line short («Chef · Section fra…»)
  const roleLine = useRoleLine(false);
  const { open, setOpen, triggerRef, changePassword, openNotifications, dialog } = useAccountPopover();
  if (!user) return null;

  const name = user.display_name || user.username;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {/* Anchored on the whole row so the panel spans it, bell included */}
      <PopoverAnchor asChild>
        <div className="flex items-center gap-1">
          <PopoverTrigger asChild>
            <button
              ref={triggerRef}
              type="button"
              className="focus-ring group flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-xl p-1.5 text-start transition-colors hover:bg-accent data-[state=open]:bg-accent"
            >
              <span
                aria-hidden="true"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground"
              >
                {initialsOf(name)}
              </span>
              <span className="min-w-0 flex-1 text-sm">
                <span className="block truncate font-medium">{name}</span>
                <span className="block truncate text-xs text-muted-foreground">{roleLine}</span>
              </span>
              {/* Points up while closed: the panel opens above the row */}
              <IconChevronDown className="rotate-180 text-muted-foreground transition-transform duration-200 ease-(--ease-out-soft) group-data-[state=open]:rotate-0" />
            </button>
          </PopoverTrigger>
          {children}
        </div>
      </PopoverAnchor>
      <PopoverContent
        side="top"
        sideOffset={8}
        aria-label={t('nav.account')}
        onKeyDown={menuArrowKeys}
        // At least the row's width; wider when a label needs it («Réglages des notifications»)
        className={cn('w-max min-w-(--radix-popover-trigger-width) max-w-80', popoverMotion)}
      >
        <AccountItems onChangePassword={changePassword} onNotifications={openNotifications} />
      </PopoverContent>
      {dialog}
    </Popover>
  );
}

// Pages built as wide tables take the width of a big screen; every other page keeps
// the 1152px column, where a line of text stays readable
const WIDE_PAGES = ['/leaders'];

/** navigator.onLine, kept live by the browser's online / offline events. */
function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    sync();
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);
  return online;
}

const depthOf = (path) => path.split('/').filter(Boolean).length;

/**
 * Each page arrives with a short move that says where it comes from: a file opened from
 * a list slides in from ahead, going back brings the list from behind, and pages side by
 * side in the menu just rise into place. Played on the element (no key, no remount: a
 * page that stays mounted between two files keeps its state), and over once it ends, so
 * nothing sticky inside is disturbed. Only the path counts — a filter or a tab written in
 * the address is not a new page.
 */
function usePageTransition(ref, pathname) {
  const previous = useRef(pathname);
  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = pathname;
    if (from === pathname || !ref.current?.animate) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const step = from === '/' || pathname === '/' ? 0 : Math.sign(depthOf(pathname) - depthOf(from));
    const dir = document.documentElement.dir === 'rtl' ? -1 : 1;
    const start = calm ? 'none' : step ? `translateX(${step * dir * 28}px)` : 'translateY(10px)';
    ref.current.animate(
      [
        { opacity: 0, transform: start },
        { opacity: 1, transform: 'none' },
      ],
      { duration: calm ? 120 : 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
  }, [pathname, ref]);
}

/**
 * A thin strip under the app bar while the phone has no network: on weak 3G the
 * leader otherwise taps «enregistrer» into the void. Sticky, so it stays in view
 * while scrolling; it goes by itself when the connection is back.
 */
function OfflineBanner() {
  const { t } = useTranslation();
  if (useOnline()) return null;
  return (
    <div
      role="status"
      className="sticky top-[calc(var(--header-h)+env(safe-area-inset-top,0px))] z-20 border-b border-warning-line bg-background lg:top-0"
    >
      <p className="flex items-center justify-center gap-2 bg-warning-soft px-4 py-1.5 text-center text-xs font-medium text-warning">
        <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />
        {t('common.offline')}
      </p>
    </div>
  );
}

/**
 * Shown the whole time an admin looks at an account through «Voir en tant que»: whose
 * screen this is, that nothing can be changed from it, and the way back. Sticky like the
 * offline strip, in the warning tones so it is never mistaken for the real thing.
 */
function ViewAsBanner() {
  const { t } = useTranslation();
  const { user, exitView } = useAuth();
  if (!user?.impersonated_by) return null;
  return (
    <div
      role="status"
      className="sticky top-[calc(var(--header-h)+env(safe-area-inset-top,0px))] z-20 border-b border-warning-line bg-background lg:top-0"
    >
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 bg-warning-soft px-4 py-2 text-sm text-warning">
        <p className="flex min-w-0 items-center gap-2 font-medium">
          <IconEye className="h-4 w-4 shrink-0" />
          <span className="min-w-0">
            {t('admin.viewAs.banner', { name: user.display_name || user.username })}
          </span>
        </p>
        <Button size="sm" variant="outline" onClick={exitView}>
          {t('admin.viewAs.exit')}
        </Button>
      </div>
    </div>
  );
}

export default function Layout({ children }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { pathname } = useLocation();
  const wide = WIDE_PAGES.includes(pathname);
  const { fixed, canSwitch, section } = useSection();
  // Under the app name: always the قسم an account is locked into; on a phone also the
  // admin's pick, since the switcher itself sits behind the account button there
  const lockedName = fixed ? t(`section.name${fixed}`) : null;
  const pickedName = section ? t(`section.name${section}`) : null;
  usePushSync();
  usePresenceBeacon();

  // A screen too short for the whole nav still shows the page you are on: scroll
  // its link into the nav's view (only the nav — the aside is fixed, the page stays put)
  const navRef = useRef(null);
  const mainRef = useRef(null);
  const pageRef = useRef(null);
  usePageTransition(pageRef, pathname);
  const previousPath = useRef(pathname);
  // Route changes should leave keyboard users at the new content, not in the
  // sidebar. A later lazy heading also updates the browser's tab title.
  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    if (previousPath.current !== pathname) main.focus({ preventScroll: true });
    previousPath.current = pathname;
    const updateTitle = () => {
      const title = main.querySelector('h1')?.textContent?.trim();
      document.title = title ? `${title} · ${t('app.name')}` : t('app.name');
    };
    updateTitle();
    const observer = new MutationObserver(updateTitle);
    observer.observe(main, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [pathname, t]);
  useEffect(() => {
    const nav = navRef.current;
    const link = nav?.querySelector('[aria-current="page"]');
    if (!link) return;
    const n = nav.getBoundingClientRect();
    const l = link.getBoundingClientRect();
    if (l.top < n.top) nav.scrollTop -= n.top - l.top + 8;
    else if (l.bottom > n.bottom) nav.scrollTop += l.bottom - n.bottom + 8;
  }, [pathname]);

  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only-focusable focus-ring fixed start-4 top-4 z-[70] rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-lg"
      >
        {t('nav.skipToContent')}
      </a>

      {/* ---------- Desktop sidebar ---------- */}
      <aside className="fixed inset-y-0 start-0 z-40 hidden w-64 flex-col border-e border-border bg-sidebar lg:flex">
        {/* Header, nav and footer rows share one inset, so their hover fills line up */}
        <div className="border-b border-border px-3 py-2">
          {canSwitch ? <SectionMenu /> : <Brand className="p-1.5" sub={lockedName} />}
        </div>
        <nav
          ref={navRef}
          aria-label={t('nav.primary')}
          className="flex flex-1 flex-col gap-px overflow-y-auto px-3 py-2"
        >
          <SidebarNav />
        </nav>
        <div className="border-t border-border px-3 py-2">
          {/* The admin's «en ligne» pill beside the bell: in the header it cut the
              app name short, and the bell is where the sidebar keeps what is live */}
          <AccountMenu>
            <PresenceButton navItems={NAV_ITEMS} side="top" />
            <NotificationsBell variant="ghost" />
          </AccountMenu>
        </div>
      </aside>

      {/* ---------- Mobile top bar ---------- */}
      {/* Slim (64px) so content owns the screen; the brand crop reads fine at 44px.
          Bell and account menu only (plus the admin's «en ligne» pill), so the app
          name is never cut short. The bell
          is a round ghost beside the round initials — a bordered square there read
          as a second, unrelated control. */}
      <header data-app-bar className="glass safe-t sticky top-0 z-30 border-b border-border lg:hidden">
        <div className="safe-x flex h-(--header-h) items-center justify-between gap-2 [--gutter:0.75rem] sm:[--gutter:1rem]">
          <Brand className="min-w-0" sub={pickedName} />
          <div className="flex shrink-0 items-center gap-1">
            <PresenceButton navItems={NAV_ITEMS} />
            <NotificationsBell variant="ghost" className="rounded-full" iconClassName="h-5 w-5" />
            <AccountButton />
          </div>
        </div>
      </header>

      <div className="relative lg:ps-64">
        <ViewAsBanner />
        <OfflineBanner />
        <main
          ref={mainRef}
          id="main"
          tabIndex={-1}
          className={cn(
            // overflow-x-clip: a page sliding in from the side must not make the screen
            // scroll sideways; clip, not hidden, so sticky bars still stick
            'safe-x relative mx-auto overflow-x-clip py-4 pb-[calc(var(--bottomnav-h)+1.5rem)] [--gutter:1rem] sm:py-6 sm:[--gutter:1.5rem] lg:py-8 lg:pb-10 lg:[--gutter:2rem]',
            wide ? 'max-w-[100rem]' : 'max-w-6xl'
          )}
        >
          {/* Once, above the dashboard: switch push on for this device */}
          {pathname === '/' && !user?.impersonated_by && <PushPrompt className="mb-6" />}
          <div ref={pageRef}>{children}</div>
        </main>
      </div>

      <BottomNav />
    </div>
  );
}
