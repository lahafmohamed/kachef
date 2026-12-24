import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth, usePerms } from '../auth';
import { useFetch } from '../hooks';
import { BRANCHES, MENU_PAGES, NAV_GROUPS, NAV_ITEMS, SIDE_CLUSTERS, isOn } from '../lib/nav';
import { SECTIONS, isFeminine, useSection } from '../section';
import { branchName } from '../utils';
import { ChangePasswordDialog } from '../pages/ChangePassword';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from './shadcn/popover';
import { NotificationsBell, NotificationSettingsDialog, UnreadBadge, usePushSync, useUnreadCount } from './Notifications';
import { PresenceButton, usePresenceBeacon } from './Presence';
import {
  cn,
  tintOf,
  Button,
  ChipRow,
  Dialog,
  SegmentedControl,
  PageScope,
  SiblingPages,
  useTheme,
  IconBell,
  IconCheck,
  IconChevronDown,
  IconEye,
  IconGrid,
  IconLanguages,
  IconLock,
  IconKey,
  IconLogout,
  IconSettings,
  IconSun,
  IconMoon,
  IconSwap,
} from './ui';

// Settings and user management only exist for admins; the other pages follow the
// per-account permission levels (null = everything).
function useAllowed() {
  const { user } = useAuth();
  const { can } = usePerms();
  return (page) => (page.admin ? user?.role === 'admin' : !page.perm || can(page.perm));
}

/**
 * The bar's themes, less the pages this account may not open; a theme left empty goes.
 * With a single page left, the place is that page: it takes its name and its icon, so it
 * never says «Séances» to open the بطاقات.
 */
function useGroups(groups) {
  const allowed = useAllowed();
  return groups
    .map((g) => {
      const pages = g.pages.filter(allowed);
      return pages.length === 1 ? { ...g, pages, name: pages[0].short, Icon: pages[0].Icon } : { ...g, pages, name: g.label };
    })
    .filter((g) => g.pages.length > 0);
}

/* ============================================================
   Sidebar (from 1024px)
   ============================================================ */

// Icons in one column, words in another: the فرق line up under the words
const sideRow = (active) =>
  cn(
    'focus-ring flex h-(--side-row) w-full min-w-0 items-center gap-2.5 rounded-lg px-2.5 text-[0.9375rem] transition-colors duration-150',
    active ? 'bg-primary-soft font-semibold text-accent-foreground' : 'font-medium text-foreground hover:bg-field'
  );

function SideIcon({ Icon, active }) {
  return <Icon className={cn('size-[1.1875rem]', active ? 'text-primary' : 'text-muted-foreground')} />;
}

/** Every page this account may open, one tap away; the themes are told apart by a gap alone. */
function SidebarNav() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const allowed = useAllowed();
  return SIDE_CLUSTERS.map((c) => c.filter(allowed))
    .filter((c) => c.length > 0)
    .map((pages) => (
      <ul key={pages[0].to} className="shrink-0 space-y-px">
        {pages.map((p) => {
          const active = isOn(p, pathname);
          return (
            <li key={p.to}>
              <Link to={p.to} aria-current={active ? 'page' : undefined} className={sideRow(active)}>
                <SideIcon Icon={p.Icon} active={active} />
                {/* The home page is «Accueil» here as in the phone's bar; the others say their title */}
                <span className="truncate">{t(p.end ? p.short : p.key)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    ));
}

/** Whether the فرق are unfolded in the sidebar, kept on this machine. */
function useBranchesFold() {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem('nav.branches') !== 'closed';
    } catch {
      return true;
    }
  });
  const toggle = () => {
    setOpen(!open);
    try {
      localStorage.setItem('nav.branches', open ? 'closed' : 'open');
    } catch {
      // Private browsing: the choice lasts as long as the page
    }
  };
  return [open, toggle];
}

/** The فرق, each one tap away: the page most accounts work in is «their فرقة». */
function SidebarBranches() {
  const { t, i18n } = useTranslation();
  const { can } = usePerms();
  const { view } = useSection();
  const { pathname } = useLocation();
  const [sp] = useSearchParams();
  const { data, reload } = useFetch('/branches', { skip: !can('branches.read') });
  // Read again, quietly, when the قسم switcher changes what this very list holds, and from
  // page to page: a new file or a ترفيع changes the head counts. Not on a phone, where the
  // sidebar is not on screen and the network is the slow part.
  const seen = useRef(`${view} ${pathname}`);
  useEffect(() => {
    const now = `${view} ${pathname}`;
    if (seen.current === now) return;
    seen.current = now;
    if (window.matchMedia('(min-width: 64rem)').matches) reload({ quiet: true });
  }, [view, pathname, reload]);
  const [open, toggle] = useBranchesFold();
  if (!can('branches.read')) return null;
  const rows = (data || []).filter((b) => b.member_count > 0);
  // «Kachafa» exists for boys and for girls: with several أقسام on screen, each says its own
  const several = new Set(rows.map((b) => b.section)).size > 1;
  const at = pathname === '/branches' ? sp.get('b') : null;
  const listed = open && rows.some((b) => String(b.id) === at);
  // Lit when the page is open and no row under it says which فرقة: none picked, the list
  // folded, or a فرقة without members, which the list leaves out
  const active = pathname === '/branches' && !listed;
  return (
    <div className="shrink-0">
      <div className="relative">
        <Link to={BRANCHES.to} aria-current={active ? 'page' : undefined} className={cn(sideRow(active), rows.length > 0 && 'pe-9')}>
          <SideIcon Icon={BRANCHES.Icon} active={active || listed} />
          <span className="truncate">{t(BRANCHES.key)}</span>
        </Link>
        {rows.length > 0 && (
          <button
            type="button"
            onClick={toggle}
            aria-expanded={open}
            aria-controls="side-branches"
            aria-label={t(open ? 'nav.foldBranches' : 'nav.unfoldBranches')}
            className="focus-ring absolute inset-y-0 end-0 flex w-9 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-foreground"
          >
            <IconChevronDown className={cn('transition-transform duration-200 ease-(--ease-out-soft)', !open && 'ltr:-rotate-90 rtl:rotate-90')} />
          </button>
        )}
      </div>
      {open && rows.length > 0 && (
        <ul id="side-branches" className="space-y-px">
          {rows.map((b, i) => {
            const on = at === String(b.id);
            return (
              <Fragment key={b.id}>
                {several && b.section !== rows[i - 1]?.section && (
                  <li className={cn('ps-[2.4375rem] pb-0.5 text-xs text-muted-foreground', i > 0 ? 'pt-2.5' : 'pt-1')}>{t(`section.${b.section}`)}</li>
                )}
                <li>
                  <Link
                    to={`/branches?b=${b.id}`}
                    aria-current={on ? 'page' : undefined}
                    className={cn(sideRow(on), 'h-8 ps-[2.4375rem] text-sm', !on && 'font-normal')}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      <bdi>{branchName(b, i18n.language)}</bdi>
                    </span>
                    <span className={cn('text-[0.8125rem] font-normal tabular-nums', !on && 'text-muted-foreground')}>{b.member_count}</span>
                  </Link>
                </li>
              </Fragment>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* ============================================================
   Tab bar and menu (phones and tablets)
   ============================================================ */

const tabClass = (active) =>
  cn(
    'focus-ring flex h-full w-full min-w-0 cursor-pointer flex-col items-center justify-center gap-[0.1875rem] rounded-xl px-0.5 text-[0.71875rem] leading-none transition-[color,scale] duration-150 active:scale-[0.96] short:flex-row short:gap-1.5',
    active ? 'font-semibold text-accent-foreground' : 'font-medium text-muted-foreground'
  );

/** The place above a tab's word: the icon, on the lagoon's soft pill when its page is open. */
function TabIcon({ active, children }) {
  return (
    <span
      className={cn(
        'flex h-7 w-13 items-center justify-center rounded-full transition-colors duration-200 short:w-auto short:bg-transparent',
        active && 'bg-primary-soft'
      )}
    >
      <span className="relative">{children}</span>
    </span>
  );
}

/**
 * The phone's bar floats over the page: the home, the members, the agenda, and «Menu» for
 * everything else. An account without a right loses the place, never gets a dead one.
 */
function BottomNav() {
  const { t } = useTranslation();
  const { pathname, key } = useLocation();
  const { user } = useAuth();
  const unread = useUnreadCount(user?.id);
  const [menuOpen, setMenuOpen] = useState(false);
  // A notification or an online account opened from the menu leads to a page: the menu,
  // whose own links close it, must not stay over that page either
  useEffect(() => setMenuOpen(false), [key]);
  const groups = useGroups(NAV_GROUPS);
  const place = (label) => groups.find((g) => g.label === label);
  // Without the members' list, the second place goes to the sessions; without either, to nobody
  const places = [place('nav.dashboardShort'), place('nav.members') || place('nav.sessions'), place('nav.agenda')].filter(Boolean);
  const on = (g) => g.pages.some((p) => isOn(p, pathname));
  // «Menu» stands for every page the bar does not name
  const known = places.some(on);
  return (
    <nav
      data-tabbar=""
      aria-label={t('nav.primary')}
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] lg:hidden print:hidden"
    >
      {/* The page fades out under the bar instead of showing between it and the screen's edge */}
      <div aria-hidden="true" className="absolute inset-x-0 -top-6 bottom-0 -z-10 bg-linear-to-t from-(--bar-fade) from-55% to-transparent" />
      <ul
        className={cn(
          'pointer-events-auto mx-auto grid h-(--tabbar-h) max-w-md items-stretch rounded-[1.5rem] bg-card px-1.5 shadow-lg ring-1 ring-border/80',
          places.length > 2 ? 'grid-cols-4' : 'grid-cols-3'
        )}
      >
        {places.map((g) => (
          <li key={g.label} className="min-w-0">
            <Link to={g.pages[0].to} aria-current={on(g) ? 'page' : undefined} className={tabClass(on(g))}>
              <TabIcon active={on(g)}>
                <g.Icon className="size-5.5" />
              </TabIcon>
              <span className="max-w-full truncate py-px">{t(g.name)}</span>
            </Link>
          </li>
        ))}
        <li className="min-w-0">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            aria-label={unread > 0 ? `${t('nav.menu')} — ${t('notif.openUnread', { count: unread })}` : undefined}
            className={tabClass(!known)}
          >
            <TabIcon active={!known}>
              <IconGrid className="size-5.5" />
              {/* Held sideways the word stands right after the icon: the count goes to its other side */}
              <UnreadBadge count={unread} className="start-3.5 -top-2 short:start-auto short:end-3.5" />
            </TabIcon>
            <span className="max-w-full truncate py-px">{t('nav.menu')}</span>
          </button>
        </li>
      </ul>
      <MenuSheet open={menuOpen} onClose={() => setMenuOpen(false)} />
    </nav>
  );
}

/** Every page at once, as big keys, then the account. */
function MenuSheet({ open, onClose }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { user } = useAuth();
  const { canSwitch, view } = useSection();
  const switchTo = useSwitchSection();
  const sections = useSectionOptions('section.all');
  const roleLine = useRoleLine();
  const pages = MENU_PAGES.filter(useAllowed());
  const [dialogOpen, setDialogOpen] = useState(null);
  if (!user) return null;
  const name = user.display_name || user.username;
  const openDialog = (which) => {
    onClose();
    setDialogOpen(which);
  };
  return (
    <>
      <Dialog open={open} onClose={onClose} title={t('nav.menu')} size="sm" autoFocus={false}>
        <div className="space-y-5">
          <div className="flex items-center gap-3">
            <Face name={name} className="size-11 text-sm" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold" dir="auto">{name}</span>
              <span className="block truncate text-[0.8125rem] text-muted-foreground">{roleLine}</span>
            </span>
            <PresenceButton navItems={NAV_ITEMS} />
            <NotificationsBell variant="secondary" iconClassName="size-5" />
          </div>
          {canSwitch && (
            <ChipRow
              label={t('section.label')}
              options={sections}
              value={view}
              onChange={(v) => switchTo(v) && onClose()}
              // On a white sheet the ones left aside need a ground of their own
              className="[--gutter:1rem] [&>[aria-pressed=false]]:bg-field"
            />
          )}
          <ul className="grid grid-cols-3 gap-2">
            {pages.map((p) => {
              const active = isOn(p, pathname);
              return (
                <li key={p.to} className="min-w-0">
                  <Link
                    to={p.to}
                    onClick={onClose}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'focus-ring flex h-full min-h-20 flex-col items-center justify-center gap-2 rounded-2xl px-1 py-3 text-center text-[0.8125rem] leading-tight transition-[background-color,scale] duration-150 active:scale-[0.97]',
                      active ? 'bg-primary-soft font-semibold text-accent-foreground' : 'bg-field font-medium hover:bg-secondary'
                    )}
                  >
                    <p.Icon className="size-6 text-primary" />
                    <span className="max-w-full [overflow-wrap:anywhere]">{t(p.short)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <section>
            <h3 className="mb-1 text-[0.8125rem] font-medium text-muted-foreground">{t('nav.account')}</h3>
            <div className="-mx-2.5">
              <AccountItems
                onChangePassword={() => openDialog('password')}
                onNotifications={() => openDialog('notifications')}
              />
            </div>
          </section>
        </div>
      </Dialog>
      <ChangePasswordDialog open={dialogOpen === 'password'} onClose={() => setDialogOpen(null)} />
      <NotificationSettingsDialog open={dialogOpen === 'notifications'} onClose={() => setDialogOpen(null)} />
    </>
  );
}

/* ============================================================
   Account and قسم
   ============================================================ */

/**
 * `sub` names the قسم on screen under the app name, when there is one to name. A span,
 * not a div: in the sidebar it is also the face of the قسم menu's button. The sidebar is
 * its only place: on a phone the app's name stands on the home page alone, and a قسم
 * picked there is named above each page's title (`PageScope`).
 */
function Brand({ className, sub }) {
  const { t } = useTranslation();
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      {/* The name is written right beside it: alt text would only say it twice. As wide as the
          face at the foot of the sidebar, so the two names start on one line */}
      <img src="/logo-mark.png" alt="" width={44} height={44} className="size-9 shrink-0" />
      <span className="min-w-0">
        <span className="block truncate text-base font-semibold leading-tight tracking-[-0.012em] text-foreground">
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

/** The أقسام to choose from, «all of them» first, under the name its place has room for. */
function useSectionOptions(all) {
  const { t } = useTranslation();
  return [{ value: '', label: t(all) }, ...SECTIONS.map((s) => ({ value: s, label: t(`section.${s}`) }))];
}

/** الكل / الفتيان / الفتيات / الفرنكوفون in the phone's account popover; the sidebar has SectionMenu. */
function SectionSwitcher({ onSwitched }) {
  const { t } = useTranslation();
  const { canSwitch, view } = useSection();
  const switchTo = useSwitchSection();
  const options = useSectionOptions('section.all');
  if (!canSwitch) return null;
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
      className="focus-ring flex h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-start text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground aria-[current=page]:bg-primary-soft aria-[current=page]:font-semibold aria-[current=page]:text-accent-foreground sm:h-9"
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

/** The account's own face: its initials on its tint, as people are shown everywhere else. */
function Face({ name, className }) {
  const [a = '', b = ''] = name.trim().split(/\s+/);
  const letters = b ? [a[0], b[0]] : [...a].slice(0, 2);
  return (
    <span aria-hidden="true" className={cn('flex shrink-0 items-center justify-center rounded-full font-semibold leading-none', tintOf(name), className)}>
      {letters.join(/[\u0600-\u06FF]/.test(name) ? '\u2009' : '').toUpperCase()}
    </span>
  );
}

/** Password, notifications, language, theme and the way out: the account popover, sidebar and phone bar alike. */
function AccountItems({ onChangePassword, onNotifications, onNavigate }) {
  const { t, i18n } = useTranslation();
  const { user, logout, exitView } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { theme, toggle } = useTheme();
  const isAr = i18n.language === 'ar';
  const dark = theme === 'dark';
  // An admin looking at this account: its password and its notifications are not his to touch
  const viewing = !!user?.impersonated_by;
  const go = (to) => {
    onNavigate();
    navigate(to);
  };
  return (
    <>
      {/* The phone's «Menu» lists these two with the other pages */}
      {onNavigate && user?.role === 'admin' && (
        <>
          <MenuItem icon={<IconSettings />} aria-current={pathname === '/settings' ? 'page' : undefined} onClick={() => go('/settings')}>
            {t('nav.settings')}
          </MenuItem>
          <MenuItem icon={<IconLock />} aria-current={pathname.startsWith('/admin') ? 'page' : undefined} onClick={() => go('/admin')}>
            {t('nav.admin')}
          </MenuItem>
          <div role="separator" className="-mx-1.5 my-1.5 h-px bg-border" />
        </>
      )}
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

/** The account menu behind the signed-in face, on the phone's home page. */
export function AccountButton() {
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
          <Face name={name} className="size-10 text-[0.8125rem] transition-[filter] group-hover:brightness-95" />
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
        <AccountItems onChangePassword={changePassword} onNotifications={openNotifications} onNavigate={() => setOpen(false)} />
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
  const options = useSectionOptions('section.both');
  const current = (options.find((o) => o.value === view) ?? options[0]).label;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${t('section.label')} — ${current}`}
          className="focus-ring group flex w-full cursor-pointer items-center gap-2 rounded-xl py-1.5 ps-1.5 pe-3 text-start transition-colors hover:bg-field data-[state=open]:bg-field"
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
  const { pathname } = useLocation();
  if (!user) return null;

  const name = user.display_name || user.username;
  // The two pages this menu alone leads to
  const here = pathname === '/settings' || pathname.startsWith('/admin');

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {/* Anchored on the whole row so the panel spans it, bell included */}
      <PopoverAnchor asChild>
        <div className="flex items-center gap-1">
          <PopoverTrigger asChild>
            <button
              ref={triggerRef}
              type="button"
              className={cn(
                'focus-ring group flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-xl p-1.5 text-start transition-colors',
                here ? 'bg-primary-soft' : 'hover:bg-field data-[state=open]:bg-field'
              )}
            >
              <Face name={name} className="size-9 text-xs" />
              <span className="min-w-0 flex-1 text-sm">
                <span className="block truncate font-semibold" dir="auto">{name}</span>
                <span className="block truncate text-xs text-muted-foreground">{roleLine}</span>
              </span>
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
        <AccountItems onChangePassword={changePassword} onNotifications={openNotifications} onNavigate={() => setOpen(false)} />
      </PopoverContent>
      {dialog}
    </Popover>
  );
}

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
 * A thin strip at the top of the screen while the phone has no network: on weak 3G the
 * leader otherwise taps «enregistrer» into the void. Sticky, so it stays in view
 * while scrolling; it goes by itself when the connection is back.
 */
function OfflineBanner() {
  const { t } = useTranslation();
  if (useOnline()) return null;
  return (
    <div
      role="status"
      className="sticky top-0 z-30 bg-background pt-[env(safe-area-inset-top,0px)] lg:pt-0"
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
      className="sticky top-0 z-30 bg-background pt-[env(safe-area-inset-top,0px)] lg:pt-0"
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

/** The pages beside this one under the same menu entry, for its title row (PageHeader). */
function useSiblingPages() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const allowed = useAllowed();
  // The lists only: a file opened from one of them has its own way back
  const group = NAV_GROUPS.find((g) => g.pages.some((p) => p.to === pathname));
  const rows = (group?.pages || []).filter((p) => p.to !== pathname && allowed(p)).map((p) => ({ to: p.to, label: t(p.short) }));
  const key = JSON.stringify(rows);
  return useMemo(() => JSON.parse(key), [key]);
}

export default function Layout({ children }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const home = pathname === '/';
  const { fixed, canSwitch, view } = useSection();
  // Under the app name: always the قسم an account is locked into
  const lockedName = fixed ? t(`section.name${fixed}`) : null;
  // The one picked with the switcher: the sidebar names it, a phone needs it on the page
  const pickedName = canSwitch && view ? t(`section.name${view}`) : null;
  const siblings = useSiblingPages();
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
    <div className="relative min-h-dvh">
      <a
        href="#main"
        className="sr-only-focusable focus-ring fixed start-4 top-4 z-[70] rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-lg"
      >
        {t('nav.skipToContent')}
      </a>

      {/* The morning sky every page opens under. The home page paints its own. */}
      <div
        aria-hidden="true"
        className={cn('pointer-events-none absolute inset-x-0 top-0 h-72 bg-(image:--sky) print:hidden', home && 'max-lg:hidden')}
      />

      {/* ---------- Desktop sidebar ---------- */}
      {/* A white sheet laid on the sky, as the phone's bar is: the same margin on three sides */}
      <aside className="fixed inset-y-3 start-3 z-40 hidden w-[calc(var(--sidebar-w)-0.75rem)] flex-col rounded-2xl bg-card shadow-sm lg:flex">
        <div className="px-2 pt-2 pb-1">{canSwitch ? <SectionMenu /> : <Brand className="px-1.5 py-1.5" sub={lockedName} />}</div>
        <nav
          ref={navRef}
          aria-label={t('nav.primary')}
          // The list fades out at its foot: a row cut in two says there is more below
          className="no-scrollbar flex flex-1 flex-col gap-(--side-gap) overflow-y-auto px-2.5 pt-1.5 pb-5 [mask-image:linear-gradient(to_top,transparent,#000_1.25rem)]"
        >
          <SidebarNav />
          <SidebarBranches />
        </nav>
        {/* The admin's «en ligne» pill beside the bell: the sidebar keeps what is live here */}
        <div className="border-t border-border p-2">
          <AccountMenu>
            <PresenceButton navItems={NAV_ITEMS} side="top" />
            <NotificationsBell variant="ghost" iconClassName="size-5" />
          </AccountMenu>
        </div>
      </aside>

      <div className="relative lg:ps-(--sidebar-w)">
        <ViewAsBanner />
        <OfflineBanner />
        <main
          ref={mainRef}
          id="main"
          tabIndex={-1}
          className={cn(
            // overflow-x-clip: a page sliding in from the side must not make the screen
            // scroll sideways; clip, not hidden, so sticky bars still stick
            'safe-x relative mx-auto overflow-x-clip pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(var(--bottomnav-h)+1.5rem)] outline-none [--gutter:1rem] sm:pt-6 sm:[--gutter:1.5rem] lg:pt-8 lg:pb-12 lg:[--gutter:2rem]',
            // The home picture runs to the screen's edges, and close to the sidebar
            home && 'max-lg:pt-0 max-lg:sm:pt-0 lg:pt-3 lg:[--gutter:0.75rem]',
            // Every other page keeps the 1152px column, where a line of text stays readable
            home ? 'max-w-[100rem]' : 'max-w-6xl'
          )}
        >
          <PageScope.Provider value={pickedName}>
            <SiblingPages.Provider value={siblings}>
              <div ref={pageRef}>{children}</div>
            </SiblingPages.Provider>
          </PageScope.Provider>
        </main>
      </div>

      <BottomNav />
    </div>
  );
}
