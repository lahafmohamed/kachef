import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { useAuth } from '../auth';
import { useFetch } from '../hooks';
import { branchName } from '../utils';
import { disablePush, enablePush, refreshPush, registerServiceWorker, setAppBadge, testPush, usePushDevice } from '../lib/push';
import TimePicker from './TimePicker';
import {
  cn,
  Button,
  Card,
  Dialog,
  ENTRY_LINE,
  ENTRY_TAP,
  EmptyState,
  ErrorState,
  ITEM_LINE,
  MetaParts,
  Select,
  SheetTabs,
  Skeleton,
  useToast,
  IconAlert,
  IconFileText,
  IconBell,
  IconTile,
  IconCake,
  IconCalendar,
  IconClipboard,
  IconClock,
  IconCoins,
  IconInbox,
  IconMessages,
  IconMoon,
  IconSettings,
  IconStar,
  IconTent,
  IconUserCheck,
  IconUsers,
  IconWallet,
  Label,
} from './ui';

/*
 * Notifications, for every account: the bell and its inbox, the settings sheet
 * (this device's push, and which kinds to hear about), and the one-time invitation
 * on the dashboard. What reaches whom is the server's call (server/push.js); texts
 * arrive written in both languages and are shown in the reader's.
 */

// ---------- time ----------

const LOCALES = { ar: 'ar-u-nu-latn', fr: 'fr-FR' };
const formats = {};
const cached = (key, make) => (formats[key] ??= make());

// created_at is UTC «YYYY-MM-DD HH:MM:SS». Under a minute: `justNow`; under a day:
// «il y a 5 min» / «قبل 5 دقائق»; older: the hour alone, the day being the title of its
// group in the list. Latin digits in both languages.
function fmtAgo(createdAt, lng, justNow) {
  const locale = LOCALES[lng] || LOCALES.fr;
  const at = new Date(createdAt.replace(' ', 'T') + 'Z');
  const minutes = Math.round((Date.now() - at.getTime()) / 60000);
  const rel = cached(`rel${locale}`, () => new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' }));
  if (minutes < 1) return justNow;
  if (minutes < 60) return rel.format(-minutes, 'minute');
  if (minutes < 24 * 60) return rel.format(-Math.round(minutes / 60), 'hour');
  return cached(`abs${locale}`, () =>
    new Intl.DateTimeFormat(lng === 'ar' ? 'ar-LB-u-nu-latn' : 'fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
  )
    .format(at)
    .replace(/[‎‏؜]/g, '');
}

// The inbox reads in days: «Aujourd'hui», «Hier», then the date. Local days — the
// reader's, not the server's.
const toDate = (createdAt) => new Date(createdAt.replace(' ', 'T') + 'Z');
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
function dayLabel(createdAt, lng, t) {
  const d = toDate(createdAt);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (dayKey(d) === dayKey(today)) return t('push.today');
  if (dayKey(d) === dayKey(yesterday)) return t('push.yesterday');
  return cached(`day${lng}`, () =>
    new Intl.DateTimeFormat(lng === 'ar' ? 'ar-LB-u-nu-latn' : 'fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
  )
    .format(d)
    .replace(/[‎‏؜]/g, '');
}
function byDay(items, lng, t) {
  const days = [];
  for (const n of items) {
    const key = dayKey(toDate(n.created_at));
    if (days.at(-1)?.key !== key) days.push({ key, label: dayLabel(n.created_at, lng, t), items: [] });
    days.at(-1).items.push(n);
  }
  return days;
}

// ---------- device ----------

/** Switching push on, with the answer said out loud. Call `enable` straight from a click. */
function useEnablePush() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function enable() {
    setBusy(true);
    try {
      const answer = await enablePush(i18n.language);
      if (answer === 'granted') toast.success(t('push.enabled'));
      else if (answer === 'denied') toast.error(t('push.blocked'));
    } catch {
      toast.error(t('push.enableFailed'));
    } finally {
      setBusy(false);
    }
  }
  return { enable, busy };
}

/**
 * Keeps this device's state current while the app is open: on sign-in, on a language
 * change (the server writes this device's notifications in it), and on coming back
 * to the tab — the permission may have been changed in the browser meanwhile.
 */
export function usePushSync() {
  const { i18n } = useTranslation();
  const { user } = useAuth();
  useEffect(() => {
    // An admin looking at an account must not register his own device as that account's
    if (!user || user.impersonated_by) return undefined;
    refreshPush(i18n.language);
    const onVisible = () => document.visibilityState === 'visible' && refreshPush(i18n.language);
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [user?.id, i18n.language]); // eslint-disable-line react-hooks/exhaustive-deps -- the account, not its object
}

/**
 * Inside the router: registers the service worker, opens the page a tapped
 * notification points to in the tab already open (it keeps its session), and
 * refreshes the bell the moment a push lands.
 */
export function PushBridge() {
  const navigate = useNavigate();
  useEffect(() => {
    registerServiceWorker();
    if (!('serviceWorker' in navigator)) return undefined;
    const onMessage = (e) => {
      if (e.data?.type === 'notification-click' && typeof e.data.url === 'string' && e.data.url.startsWith('/'))
        navigate(e.data.url);
      if (e.data?.type === 'notification-push') window.dispatchEvent(new Event('notifications:changed'));
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [navigate]);
  return null;
}

// ---------- the bell ----------

const TYPE_ICONS = {
  session_created: IconCalendar,
  session_changed: IconCalendar,
  session_cancelled: IconCalendar,
  session_animator: IconUserCheck,
  attendance_missing: IconClipboard,
  prep_missing: IconClipboard,
  event_created: IconTent,
  event_changed: IconTent,
  event_role: IconTent,
  event_reminder: IconTent,
  event_readiness: IconTent,
  meeting_created: IconMessages,
  meeting_changed: IconMessages,
  meeting_tomorrow: IconClock,
  decision_assigned: IconMessages,
  decision_due: IconClock,
  evaluation_pending: IconStar,
  evaluation_received: IconStar,
  birthday: IconCake,
  member_created: IconUsers,
  member_form: IconClipboard,
  absence_streak: IconAlert,
  period_report: IconFileText,
  treasury_entry: IconWallet,
  leader_dues: IconCoins,
  // The admin's log of the أنشطة
  session_create: IconCalendar,
  attendance: IconUserCheck,
  animators: IconUsers,
  counts: IconUsers,
};

// One tint per subject, the ones the home page's to-dos give them; the أنشطة have 6
const TYPE_TINTS = {
  prep_missing: 3,
  event_created: 2,
  event_changed: 2,
  event_role: 2,
  event_reminder: 2,
  event_readiness: 2,
  meeting_created: 4,
  meeting_changed: 4,
  meeting_tomorrow: 4,
  decision_assigned: 2,
  decision_due: 2,
  evaluation_pending: 5,
  evaluation_received: 5,
  birthday: 1,
  member_created: 4,
  member_form: 4,
  absence_streak: 3,
  period_report: 4,
  treasury_entry: 1,
  leader_dues: 1,
  animators: 4,
  counts: 3,
};

// The settings list them module by module, in this order (server/push.js TYPES.group)
const TYPE_GROUPS = ['sessions', 'events', 'meetings', 'evaluations', 'people', 'money'];

/**
 * One notice: what it is about, what it says, when. Not read yet, it carries the bell's
 * own red dot and a heavier title, never a colour of its own.
 */
function NoticeRow({ n, to, title, children, onOpen }) {
  const { t, i18n } = useTranslation();
  const Icon = TYPE_ICONS[n.type] || IconBell;
  const body = (
    <>
      <IconTile tint={TYPE_TINTS[n.type]} className="relative">
        <Icon />
        {n.unread && <span className="absolute -end-0.5 -top-0.5 size-2.5 rounded-full bg-destructive ring-2 ring-card" />}
      </IconTile>
      <span className="min-w-0 flex-1 leading-snug [overflow-wrap:anywhere]">
        <span className="flex items-baseline gap-3">
          <span className={cn('min-w-0 flex-1', n.unread ? 'font-semibold' : 'font-medium')}>
            {n.unread && <span className="sr-only">{t('push.unread')} — </span>}
            {title}
          </span>
          <time
            dateTime={n.created_at.replace(' ', 'T') + 'Z'}
            className="shrink-0 text-[0.8125rem] tabular-nums text-muted-foreground"
          >
            {fmtAgo(n.created_at, i18n.language, t('push.justNow'))}
          </time>
        </span>
        {children}
      </span>
    </>
  );
  return (
    <li className={ITEM_LINE}>
      {to ? (
        <Link to={to} onClick={onOpen} className={cn(ENTRY_LINE, ENTRY_TAP, 'items-start py-3')}>
          {body}
        </Link>
      ) : (
        <div className={cn(ENTRY_LINE, 'items-start py-3')}>{body}</div>
      )}
    </li>
  );
}

function InboxItem({ n, onOpen }) {
  const { i18n } = useTranslation();
  const lng = i18n.language;
  const text = n.text?.[lng] || n.text?.ar || n.text?.fr || { title: '', body: '' };
  // The second line of a body says who did it: it reads as a footnote
  const [first, ...rest] = String(text.body || '').split('\n');
  return (
    <NoticeRow n={n} to={n.url} title={<MetaParts parts={String(text.title || '').split(' · ')} />} onOpen={onOpen}>
      {first && (
        <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">
          <MetaParts parts={first.split(' · ')} />
        </span>
      )}
      {rest.length > 0 && <span className="block text-[0.8125rem] text-muted-foreground">{rest.join(' ')}</span>}
    </NoticeRow>
  );
}

// The admin's log of what the قادة did on the أنشطة (server notifyAdmins)
function ActivityItem({ n, onOpen }) {
  const { t, i18n } = useTranslation();
  const branch = branchName(n, i18n.language);
  return (
    <NoticeRow
      n={n}
      to={n.session_id && `/sessions/${n.session_id}`}
      onOpen={onOpen}
      title={
        <>
          {t(`notif.${n.type}`, { actor: n.actor })}
          {/* Isolated: a title in the other script, or one that opens on a number, keeps its own order in the line */}
          {n.session_title && (
            <>
              {' '}«<bdi>{n.session_title}</bdi>»
            </>
          )}
        </>
      }
    >
      {branch && (
        <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">
          <bdi>{branch}</bdi>
        </span>
      )}
    </NoticeRow>
  );
}

// Shaped like the rows it stands in for: a tile, a title, a line of detail
function ListSkeleton() {
  return (
    <div className="pt-3" aria-busy="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-start gap-3 py-3">
          <Skeleton className="size-10.5 shrink-0 rounded-[0.8125rem]" />
          <div className="min-w-0 flex-1 space-y-2 pt-1">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Push is not on here yet: the inbox offers it where the notifications are read. */
function PushCallout({ onSettings }) {
  const { t } = useTranslation();
  const { state } = usePushDevice();
  const { enable, busy } = useEnablePush();
  if (state !== 'off' && state !== 'ios-install') return null;
  return (
    <div className="mt-4 flex items-center gap-3 rounded-xl bg-field p-3.5 first:mt-0">
      <IconTile tint={6}>
        <IconBell />
      </IconTile>
      {/* On a narrow phone the button goes under the sentence, not under the tile */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
        <p className={cn('min-w-0 flex-1 text-sm', state === 'off' ? 'basis-36' : 'basis-44')}>
          {t(state === 'off' ? 'push.callout' : 'push.calloutIos')}
        </p>
        {state === 'off' ? (
          <Button size="sm" onClick={enable} loading={busy}>
            {t('push.enable')}
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={onSettings}>
            {t('push.how')}
          </Button>
        )}
      </div>
    </div>
  );
}

function NotificationsPanel({ open, onClose, counts, onSettings, isAdmin }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [tab, setTab] = useState('mine');
  const [mine, setMine] = useState(null); // null loading · 'error' · []
  const [activity, setActivity] = useState(null);
  // The inbox comes a page at a time: is there an older one, and is it on its way
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  // Each list is marked read once per opening, the first time it is on screen
  const marked = useRef({ mine: false, activity: false });

  // One list, fetched afresh: on opening, and again from the error state's retry
  function load(which) {
    const [path, set] = which === 'activity' ? ['/notifications', setActivity] : ['/me/notifications', setMine];
    set(null);
    if (which !== 'activity') setMore(false);
    api
      .get(path)
      .then((d) => {
        set(d.items);
        if (which !== 'activity') setMore(!!d.more);
      })
      .catch(() => set('error'));
  }

  function loadOlder() {
    if (!Array.isArray(mine) || !mine.length) return;
    setLoadingMore(true);
    api
      .get(`/me/notifications?before=${mine.at(-1).id}`)
      .then((d) => {
        setMine((list) => [...list, ...d.items.filter((n) => !list.some((x) => x.id === n.id))]);
        setMore(!!d.more);
      })
      .catch(() => toast.error(t('error.loadFailed')))
      .finally(() => setLoadingMore(false));
  }

  // Opening: the tab that has news first, both lists fetched fresh
  useEffect(() => {
    if (!open) return;
    setTab(isAdmin && !counts.unread && counts.activity_unread ? 'activity' : 'mine');
    marked.current = { mine: false, activity: false };
    load('mine');
    if (isAdmin) load('activity');
    else setActivity(null);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps -- once per opening

  // What is on screen is now read: the badge restarts from zero. The rows keep their
  // dot until the panel closes, so the reader still sees which ones were new.
  useEffect(() => {
    if (!open) return;
    if (tab === 'mine' && Array.isArray(mine) && !marked.current.mine) {
      marked.current.mine = true;
      if (mine.some((n) => n.unread))
        api
          .post('/me/notifications/read', {})
          .then(() => setCounts((c) => ({ ...c, unread: 0 })))
          .catch(() => {});
    }
    if (tab === 'activity' && Array.isArray(activity) && !marked.current.activity) {
      marked.current.activity = true;
      api
        .post('/notifications/seen')
        .then(() => setCounts((c) => ({ ...c, activity_unread: 0 })))
        .catch(() => {});
    }
  }, [open, tab, mine, activity]);

  const list = tab === 'mine' ? mine : activity;
  const Item = tab === 'mine' ? InboxItem : ActivityItem;
  const unreadOf = (n) => (n > 0 ? { count: n > 9 ? '9+' : n, title: t('notif.openUnread', { count: n }) } : {});

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('notif.title')}
      autoFocus={false}
      footer={
        <Button variant="ghost" size="sm" onClick={onSettings} className="-ms-2">
          <IconSettings />
          {t('push.settings')}
        </Button>
      }
    >
      {isAdmin && (
        <SheetTabs
          label={t('notif.title')}
          value={tab}
          onChange={setTab}
          className="-mx-4 -mt-2 border-b border-border pt-0 sm:-mx-5"
          options={[
            { value: 'mine', label: t('push.tabMine'), ...unreadOf(counts.unread) },
            { value: 'activity', label: t('push.tabActivity'), ...unreadOf(counts.activity_unread) },
          ]}
        />
      )}
      {tab === 'mine' && <PushCallout onSettings={onSettings} />}
      {list === null ? (
        <ListSkeleton />
      ) : list === 'error' ? (
        <div className="pt-4">
          <ErrorState message={t('error.loadFailed')} onRetry={() => load(tab)} retryLabel={t('error.retry')} />
        </div>
      ) : list.length === 0 ? (
        <EmptyState icon={<IconInbox className="h-6 w-6" />} title={t('push.empty')}>
          {t(tab === 'mine' ? 'push.emptyHint' : 'push.emptyActivityHint')}
        </EmptyState>
      ) : (
        <>
          {byDay(list, i18n.language, t).map((day) => (
            <section key={day.key} aria-label={day.label} className="-mx-4 sm:-mx-5">
              {/* Stuck, it gives back most of the space that parts it from the day above */}
              <h3 className="sticky -top-3 z-[1] bg-card px-4 pt-5 pb-1 text-sm font-semibold first-letter:uppercase sm:px-5">
                {day.label}
              </h3>
              <ul className="sm:[--line-start:4.625rem]">
                {day.items.map((n) => (
                  <Item key={n.id} n={n} onOpen={onClose} />
                ))}
              </ul>
            </section>
          ))}
          {tab === 'mine' && more && (
            <div className="flex justify-center pt-2">
              <Button variant="ghost" size="sm" onClick={loadOlder} loading={loadingMore}>
                {t('push.loadOlder')}
              </Button>
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}

// ---------- the unread count ----------
// One count for the whole app: the layout mounts two bells (sidebar, phone bar), and
// they share one poll — once a minute while the tab is in view, at once when a push
// lands (PushBridge) or the tab comes back.

const NO_COUNTS = { unread: 0, activity_unread: 0 };
let counts = NO_COUNTS;
const countListeners = new Set();
let pollers = 0;
let stopPolling = null;

function setCounts(next) {
  counts = typeof next === 'function' ? next(counts) : next;
  // The installed app's icon carries the same number as the bell
  setAppBadge(counts.unread + counts.activity_unread);
  countListeners.forEach((l) => l());
}

function startPolling() {
  let alive = true;
  const poll = () => {
    if (document.visibilityState === 'hidden') return;
    api
      .get('/me/notifications/count')
      .then((c) => alive && setCounts({ unread: c.unread || 0, activity_unread: c.activity_unread || 0 }))
      .catch(() => {}); // a failed poll keeps the previous badge
  };
  poll();
  const id = setInterval(poll, 60_000);
  window.addEventListener('notifications:changed', poll);
  document.addEventListener('visibilitychange', poll);
  return () => {
    alive = false;
    clearInterval(id);
    window.removeEventListener('notifications:changed', poll);
    document.removeEventListener('visibilitychange', poll);
  };
}

function useNotificationCounts(userId) {
  useEffect(() => {
    if (!userId) return undefined;
    if (pollers++ === 0) stopPolling = startPolling();
    return () => {
      if (--pollers === 0) {
        stopPolling?.();
        stopPolling = null;
        setCounts(NO_COUNTS); // the next account starts from its own count
      }
    };
  }, [userId]);
  return useSyncExternalStore(
    (l) => {
      countListeners.add(l);
      return () => countListeners.delete(l);
    },
    () => counts
  );
}

/** How many notices wait for this account: the phone's menu tab carries a dot for them. */
export function useUnreadCount(userId) {
  const c = useNotificationCounts(userId);
  return c.unread + c.activity_unread;
}

/** How many are unread, riding the corner of an icon: the bell's, and «Menu» on a phone. */
export function UnreadBadge({ count, className }) {
  if (!count) return null;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'absolute flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full bg-destructive px-1 text-[0.6875rem] font-semibold leading-none tabular-nums text-destructive-foreground ring-2 ring-card',
        className
      )}
    >
      {/* «+9» otherwise, on an Arabic screen */}
      <bdi dir="ltr">{count > 9 ? '9+' : count}</bdi>
    </span>
  );
}

/**
 * The bell, for every account: the notifications meant for it, plus — for an admin —
 * the log of what the قادة did.
 */
export function NotificationsBell({ variant = 'outline', className, iconClassName }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const counts = useNotificationCounts(user?.id);

  if (!user) return null;

  const unread = counts.unread + counts.activity_unread;
  const label = unread > 0 ? t('notif.openUnread', { count: unread }) : t('notif.title');

  return (
    <>
      <Button
        variant={variant}
        size="icon"
        onClick={() => setOpen(true)}
        aria-label={label}
        title={label}
        className={cn('relative', className)}
      >
        <IconBell className={iconClassName} />
        {/* On an outlined button the count rides the corner; a ghost one has no visible
            corner, so the count sits on the bell itself instead of floating off it */}
        <UnreadBadge count={unread} className={variant === 'ghost' ? '-end-0.5 -top-0.5' : '-end-1 -top-1'} />
      </Button>
      <NotificationsPanel
        open={open}
        onClose={() => setOpen(false)}
        counts={counts}
        isAdmin={isAdmin}
        onSettings={() => {
          setOpen(false);
          setSettingsOpen(true);
        }}
      />
      <NotificationSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  );
}

// ---------- settings ----------

/**
 * An on/off switch: the row's label names it, the change applies at once. Drawn 48×28;
 * the invisible ::after takes the tap target to 44px tall without growing the row.
 */
function Switch({ id, checked, onChange, disabled, describedBy }) {
  return (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'focus-ring relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 after:absolute after:-inset-x-1 after:-inset-y-2',
        'disabled:cursor-default disabled:opacity-50',
        checked ? 'bg-primary' : 'bg-input'
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'block h-5 w-5 rounded-full bg-white shadow-sm ring-1 ring-black/5 transition-transform duration-200 ease-(--ease-out-soft) motion-reduce:transition-none',
          checked ? 'translate-x-6 rtl:-translate-x-6' : 'translate-x-1 rtl:-translate-x-1'
        )}
      />
    </button>
  );
}

const DEVICE_COPY = {
  on: { icon: IconBell, tint: 2, title: 'push.state.on', hint: 'push.state.onHint' },
  off: { icon: IconBell, tint: 6, title: 'push.state.off', hint: 'push.state.offHint' },
  denied: { icon: IconAlert, tint: 1, word: 'text-warning', title: 'push.state.denied', hint: 'push.state.deniedHint' },
  'ios-install': { icon: IconBell, tint: 6, title: 'push.state.iosInstall', hint: 'push.state.iosInstallHint' },
  unsupported: { icon: IconAlert, tint: 3, title: 'push.state.unsupported', hint: 'push.state.unsupportedHint' },
  unavailable: { icon: IconAlert, tint: 3, title: 'push.state.unavailable', hint: 'push.state.unavailableHint' },
  error: { icon: IconAlert, tint: 5, word: 'text-destructive', title: 'push.state.error', hint: 'push.state.errorHint' },
};

function DeviceCard() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const { state } = usePushDevice();
  const { enable, busy } = useEnablePush();
  const [working, setWorking] = useState(null); // 'test' | 'off'

  if (state === 'loading') return <Skeleton className="h-16 rounded-xl" />;
  const copy = DEVICE_COPY[state] || DEVICE_COPY.error;
  const Icon = copy.icon;

  async function sendTest() {
    setWorking('test');
    try {
      await testPush();
      toast.success(t('push.testSent'));
    } catch {
      toast.error(t('push.testFailed'));
    } finally {
      setWorking(null);
    }
  }
  async function turnOff() {
    setWorking('off');
    try {
      await disablePush();
      toast.success(t('push.disabled'));
    } catch {
      toast.error(t('push.disableFailed'));
    } finally {
      setWorking(null);
    }
  }

  return (
    <div>
      <div className="flex items-start gap-3">
        <IconTile tint={copy.tint}>
          <Icon />
        </IconTile>
        <div className="min-w-0 flex-1">
          <p className={cn('font-medium leading-snug', copy.word)}>{t(copy.title)}</p>
          <p className="mt-0.5 text-sm text-muted-foreground [text-wrap:pretty]">{t(copy.hint)}</p>
        </div>
      </div>
      {(state === 'on' || state === 'off' || state === 'error') && (
        <div className="mt-3 flex flex-wrap gap-2 ps-13.5">
          {state === 'on' && (
            <>
              <Button size="sm" variant="outline" onClick={sendTest} loading={working === 'test'} disabled={!!working}>
                {t('push.test')}
              </Button>
              <Button size="sm" variant="ghost" onClick={turnOff} loading={working === 'off'} disabled={!!working}>
                {t('push.disable')}
              </Button>
            </>
          )}
          {state === 'off' && (
            <Button size="sm" onClick={enable} loading={busy}>
              {t('push.enableHere')}
            </Button>
          )}
          {state === 'error' && (
            <Button size="sm" variant="outline" onClick={() => refreshPush(i18n.language)}>
              {t('error.retry')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

// Where a type reaches the account: nowhere, the bell alone, or the bell and its devices
const LEVELS = ['off', 'bell', 'all'];

/** A type, and where it reaches: one answer to read, three to choose from once it is tapped. */
function TypeRow({ type, level, hint, onChange, saving }) {
  const { t } = useTranslation();
  const hintId = useId();
  return (
    <li className="flex min-h-14 items-center gap-3 py-2">
      <div className="min-w-0 flex-1 leading-snug">
        <span className="block text-[0.9375rem] sm:text-sm">{t(`push.type.${type}`)}</span>
        {hint && (
          <span id={hintId} className="mt-0.5 block text-[0.8125rem] text-muted-foreground [text-wrap:pretty]">
            {hint}
          </span>
        )}
      </div>
      <div className={cn('shrink-0', saving && 'pointer-events-none opacity-60')} aria-busy={saving || undefined}>
        <Select
          value={level}
          onChange={(e) => e.target.value !== level && onChange(e.target.value)}
          aria-label={t(`push.type.${type}`)}
          aria-describedby={hint ? hintId : undefined}
          className={cn(
            '-me-2.5 w-auto gap-1 border-transparent bg-transparent px-2.5 font-medium hover:border-transparent hover:bg-accent/60 sm:h-9',
            level === 'off' && 'text-muted-foreground'
          )}
        >
          {LEVELS.map((l) => (
            <option key={l} value={l}>
              {t(`push.level.${l}`)}
            </option>
          ))}
        </Select>
      </div>
    </li>
  );
}

const DEFAULT_QUIET = { from: '22:00', to: '07:00' };

/** Quiet hours: the devices stay silent, the bell keeps filling, one summary at the end. */
function QuietHours({ quiet, onSave }) {
  const { t } = useTranslation();
  const id = useId();
  const [saving, setSaving] = useState(false);
  const on = !!quiet;
  async function save(next) {
    setSaving(true);
    try {
      await onSave(next);
    } finally {
      setSaving(false);
    }
  }
  const setEdge = (edge) => (e) => {
    const v = e.target.value;
    if (!v || v === (edge === 'from' ? quiet.to : quiet.from)) return;
    save({ ...quiet, [edge]: v });
  };
  return (
    <section className="space-y-4">
      <div className="flex items-start gap-3">
        <IconTile tint={4}>
          <IconMoon />
        </IconTile>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold leading-snug">
            <label htmlFor={id} className="cursor-pointer">
              {t('push.quiet.title')}
            </label>
          </h3>
          <p id={`${id}-hint`} className="mt-0.5 text-sm text-muted-foreground [text-wrap:pretty]">
            {t('push.quiet.hint')}
          </p>
        </div>
        <Switch
          id={id}
          checked={on}
          disabled={saving}
          describedBy={`${id}-hint`}
          onChange={(v) => save(v ? DEFAULT_QUIET : null)}
        />
      </div>
      {on && (
        <div className="grid grid-cols-2 gap-3 sm:ps-13.5">
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-from`}>{t('push.quiet.from')}</Label>
            <TimePicker id={`${id}-from`} value={quiet.from} onChange={setEdge('from')} disabled={saving} minuteStep={15} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-to`}>{t('push.quiet.to')}</Label>
            <TimePicker id={`${id}-to`} value={quiet.to} onChange={setEdge('to')} disabled={saving} minuteStep={15} />
          </div>
        </div>
      )}
    </section>
  );
}

/** What this account hears about (for the bell and every device), and this device's push. */
export function NotificationSettingsDialog({ open, onClose }) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const toast = useToast();
  const prefs = useFetch('/me/notification-prefs', { skip: !open });
  const restricted = Array.isArray(user?.branches) && user?.role !== 'admin';
  const branches = useFetch('/branches', { skip: !open || !restricted });
  const [saving, setSaving] = useState(null);

  const mine = restricted
    ? (branches.data || []).filter((b) => user.branches.includes(b.id)).map((b) => branchName(b, i18n.language))
    : [];
  // A line under the types whose label does not say when or for whom
  const hintOf = (type) =>
    type === 'session_created'
      ? restricted && mine.length
        ? t('push.typeHint.session_createdBranches', { branches: mine.join(i18n.language === 'ar' ? '، ' : ', ') })
        : t('push.typeHint.session_createdAll')
      : i18n.exists(`push.typeHint.${type}`)
        ? t(`push.typeHint.${type}`)
        : null;
  const groups = prefs.data
    ? TYPE_GROUPS.map((g) => ({ g, types: prefs.data.types.filter((p) => (p.group || 'sessions') === g) })).filter(
        (x) => x.types.length > 0
      )
    : [];

  async function setLevel(type, level) {
    const previous = prefs.data;
    // Applied at once; put back if the server refuses
    prefs.setData((d) => ({
      ...d,
      types: d.types.map((x) => (x.type === type ? { ...x, level, enabled: level !== 'off' } : x)),
    }));
    setSaving(type);
    try {
      prefs.setData(await api.put('/me/notification-prefs', { [type]: level }));
    } catch {
      prefs.setData(previous);
      toast.error(t('push.prefSaveFailed'));
    } finally {
      setSaving(null);
    }
  }

  async function saveQuiet(quiet) {
    const previous = prefs.data;
    prefs.setData((d) => ({ ...d, quiet }));
    try {
      prefs.setData(await api.put('/me/notification-prefs/quiet', { quiet }));
    } catch {
      prefs.setData(previous);
      toast.error(t('push.prefSaveFailed'));
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={t('push.settings')} description={t('push.settingsHint')}>
      <div className="space-y-7 [&>section+section]:border-t [&>section+section]:border-border [&>section+section]:pt-6">
        <section className="space-y-4">
          <h3 className="text-base font-semibold">{t('push.deviceTitle')}</h3>
          <DeviceCard />
        </section>
        {/* For every device of the account, not just this one */}
        {prefs.data && <QuietHours quiet={prefs.data.quiet ?? null} onSave={saveQuiet} />}
        <section className="space-y-5">
          <div>
            <h3 className="text-base font-semibold">{t('push.typesTitle')}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{t('push.typesNote')}</p>
          </div>
          {prefs.error && !prefs.data ? (
            <ErrorState message={t('error.loadFailed')} onRetry={() => prefs.reload()} retryLabel={t('error.retry')} />
          ) : prefs.loading || !prefs.data ? (
            <Skeleton className="h-40 rounded-xl" />
          ) : (
            groups.map(({ g, types }) => (
              <section key={g} aria-labelledby={`push-group-${g}`}>
                <h4 id={`push-group-${g}`} className="pb-1 text-sm font-semibold">
                  {t(`push.group.${g}`)}
                </h4>
                <ul className="divide-y divide-border">
                  {types.map((p) => (
                    <TypeRow
                      key={p.type}
                      type={p.type}
                      level={p.level ?? (p.enabled ? 'all' : 'off')}
                      hint={hintOf(p.type)}
                      saving={saving === p.type}
                      onChange={(v) => setLevel(p.type, v)}
                    />
                  ))}
                </ul>
              </section>
            ))
          )}
        </section>
      </div>
    </Dialog>
  );
}

// ---------- dashboard invitation ----------

const LATER_KEY = 'push.prompt.later';
const LATER_DAYS = 30;

function askedRecently() {
  try {
    const at = Number(localStorage.getItem(LATER_KEY)) || 0;
    return Date.now() - at < LATER_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

/**
 * Once, on the dashboard: push can be switched on here and is not. «Plus tard» puts
 * it away for a month on this device; the bell and the settings still offer it.
 */
export function PushPrompt({ className }) {
  const { t } = useTranslation();
  const { state } = usePushDevice();
  const { enable, busy } = useEnablePush();
  const [hidden, setHidden] = useState(askedRecently);
  if (hidden || state !== 'off') return null;
  function later() {
    try {
      localStorage.setItem(LATER_KEY, String(Date.now()));
    } catch {
      /* private mode: hidden until the next visit */
    }
    setHidden(true);
  }
  return (
    // Top-aligned on a phone, where the text runs to three or four lines: the icon sits by
    // the title instead of floating halfway down the paragraph
    // On the home page's white sheet (phones) a filled panel; a card of its own beyond
    <Card className={cn('flex flex-wrap items-start gap-x-4 gap-y-3 bg-field p-4 shadow-none sm:items-center lg:bg-card lg:shadow-sm', className)}>
      <IconTile tint={6}>
        <IconBell />
      </IconTile>
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-sm font-semibold">{t('push.prompt.title')}</p>
        <p className="mt-0.5 text-sm text-muted-foreground [text-wrap:pretty]">{t('push.prompt.body')}</p>
      </div>
      <div className="flex w-full gap-2 sm:w-auto">
        <Button variant="ghost" size="sm" onClick={later} className="flex-1 sm:flex-none">
          {t('push.prompt.later')}
        </Button>
        <Button size="sm" onClick={enable} loading={busy} className="flex-1 sm:flex-none">
          {t('push.enable')}
        </Button>
      </div>
    </Card>
  );
}
