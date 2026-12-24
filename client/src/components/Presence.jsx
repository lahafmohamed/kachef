import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, getToken } from '../api';
import { useAuth } from '../auth';
import { Popover, PopoverContent, PopoverTrigger } from './shadcn/popover';
import { Avatar, MetaParts, Spinner, cn } from './ui';

/*
 * «En ligne»: who has the app open right now, and on which page. Every account's app
 * tells the server where it is (usePresenceBeacon, mounted once in Layout); only the
 * admin reads the list, behind a small pill at the top of the screen (PresenceButton).
 * The server keeps it in memory only (server/presence.js).
 */

// How often an app in front says it is still there; the server drops it after 75 s of silence
const BEAT_MS = 30_000;
// How often the admin's pill refreshes its count; faster while its list is open
const LIST_POLL_MS = 30_000;
const OPEN_POLL_MS = 10_000;
// Pages load lazily: wait for the heading to be on screen before naming the page
const SETTLE_MS = 1200;

// A detail page («Séance du 8 novembre», a عنصر's name) is named by its own heading. A
// list page is named by its tab alone, in the reader's language — its heading would only
// say the same thing again, in the language of whoever is on it.
function pageTitle(pathname) {
  if (pathname.split('/').filter(Boolean).length < 2) return null;
  return document.querySelector('#main h1')?.textContent?.trim() || null;
}

const beat = (pathname) => {
  if (document.visibilityState !== 'visible') return;
  api.post('/presence', { path: pathname, title: pageTitle(pathname) }).catch(() => {});
};

// The app went to the background or is closing: off the list now rather than in 75 s.
// A bare fetch with keepalive: it has to leave while the page is going away.
function leave() {
  const token = getToken();
  if (!token) return;
  fetch('/api/presence', { method: 'DELETE', headers: { Authorization: `Bearer ${token}` }, keepalive: true }).catch(
    () => {}
  );
}

/** Tells the server, while the app is in front, which page this account is on. */
export function usePresenceBeacon() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  // The admin looking through «Voir en tant que» is not that account using the app
  const on = !!user && !user.impersonated_by;

  useEffect(() => {
    if (!on) return undefined;
    const id = setInterval(() => beat(pathRef.current), BEAT_MS);
    const onVisibility = () => (document.visibilityState === 'visible' ? beat(pathRef.current) : leave());
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', leave);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', leave);
    };
  }, [on, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- the account, not its object

  useEffect(() => {
    if (!on) return undefined;
    const id = setTimeout(() => beat(pathname), SETTLE_MS);
    return () => clearTimeout(id);
  }, [on, user?.id, pathname]); // eslint-disable-line react-hooks/exhaustive-deps
}

// ---------- the list, shared: the sidebar's pill and the phone bar's read one copy ----------

let items = null; // null until the first answer
const listeners = new Set();
let mounted = 0;
let opened = 0;
let timer = null;

function load() {
  if (document.visibilityState !== 'visible') return;
  api
    .get('/presence')
    .then((r) => {
      if (!mounted) return;
      items = r.items || [];
      listeners.forEach((l) => l());
    })
    .catch(() => {}); // a failed poll keeps the previous list
}

function schedule() {
  clearInterval(timer);
  timer = mounted ? setInterval(load, opened ? OPEN_POLL_MS : LIST_POLL_MS) : null;
}

function usePresenceList(enabled, open) {
  useEffect(() => {
    if (!enabled) return undefined;
    if (mounted++ === 0) {
      load();
      document.addEventListener('visibilitychange', load);
    }
    schedule();
    return () => {
      if (--mounted === 0) {
        document.removeEventListener('visibilitychange', load);
        items = null; // the next admin starts from his own list
      }
      schedule();
    };
  }, [enabled]);
  useEffect(() => {
    if (!enabled || !open) return undefined;
    opened += 1;
    load();
    schedule();
    return () => {
      opened -= 1;
      schedule();
    };
  }, [enabled, open]);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => items
  );
}

// ---------- the pill ----------

const LOCALES = { ar: 'ar-u-nu-latn', fr: 'fr-FR' };
const formats = {};
const unitFormat = (lng, unit) =>
  (formats[`${lng}${unit}`] ??= new Intl.NumberFormat(LOCALES[lng] || LOCALES.fr, {
    style: 'unit',
    unit,
    unitDisplay: 'short',
  }));

// «depuis 4 min» / «منذ 4 د»: how long on this page
function fmtStay(ms, lng, t) {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return t('presence.justNow');
  const time =
    minutes < 60 ? unitFormat(lng, 'minute').format(minutes) : unitFormat(lng, 'hour').format(Math.floor(minutes / 60));
  return t('presence.since', { time });
}


/**
 * The admin's «en ligne» pill: a dot and how many other accounts have the app open.
 * Its list says who, on which page, for how long — each row opens that page.
 * `navItems`: the app's tabs (Layout's NAV_ITEMS), which name a page by its path.
 * `side`: 'bottom' under the phone bar, 'top' above the sidebar's footer.
 */
export function PresenceButton({ navItems, side = 'bottom', className }) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const isAdmin = user?.role === 'admin' && !user.impersonated_by;
  const list = usePresenceList(isAdmin, open);
  if (!isAdmin) return null;

  const count = list?.length ?? 0;
  // Nobody else has the app open: nothing to show, and «0» on its own said nothing
  if (count === 0 && !open) return null;
  const label = t('presence.open', { count });
  const areaOf = (path) => {
    const item = navItems
      .filter(({ to, end }) => (end ? path === to : path === to || path.startsWith(`${to}/`)))
      .sort((a, b) => b.to.length - a.to.length)[0];
    return item ? t(item.key) : t('presence.otherPage');
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title={label}
          className={cn(
            'focus-ring flex h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full px-2.5 text-sm font-semibold tabular-nums transition-colors',
            'text-muted-foreground hover:bg-accent hover:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground lg:h-9 lg:min-w-9',
            className
          )}
        >
          <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', count > 0 ? 'bg-success' : 'bg-muted-foreground/40')} />
          <span aria-hidden="true">{count}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        side={side}
        align="end"
        sideOffset={side === 'top' ? 8 : 6}
        aria-label={t('presence.title')}
        // Never wider than a 320px phone, less the edge it keeps from the screen
        className="w-[min(20rem,calc(100vw-1rem))] p-1.5"
      >
        <div className="flex items-baseline justify-between gap-3 px-2.5 pb-1.5 pt-2">
          <span className="text-base font-semibold">{t('presence.title')}</span>
          <span className="text-sm tabular-nums text-muted-foreground">{list === null ? '' : count}</span>
        </div>
        {list === null ? (
          <div className="flex justify-center px-2.5 py-6 text-muted-foreground">
            <Spinner />
          </div>
        ) : count === 0 ? (
          <p className="px-2.5 py-6 text-center text-sm text-muted-foreground">{t('presence.empty')}</p>
        ) : (
          <ul className="max-h-[min(24rem,var(--radix-popover-content-available-height))] overflow-y-auto">
            {list.map((p) => (
              <li key={p.user_id}>
                <Link
                  to={p.path}
                  onClick={() => setOpen(false)}
                  className="focus-ring flex items-start gap-3 rounded-xl px-2.5 py-2 transition-colors hover:bg-accent hover:text-accent-foreground"
                >
                  <span className="relative shrink-0">
                    <Avatar name={p.name} />
                    <span aria-hidden="true" className="absolute -bottom-0.5 -end-0.5 size-3 rounded-full bg-success ring-2 ring-popover" />
                  </span>
                  <span className="min-w-0 flex-1 leading-snug [overflow-wrap:anywhere]">
                    <span className="flex items-baseline gap-3">
                      <span className="min-w-0 flex-1 text-[0.9375rem] font-medium">
                        <bdi>{p.name}</bdi>
                      </span>
                      <span className="shrink-0 text-[0.8125rem] tabular-nums text-muted-foreground">
                        {fmtStay(p.on_page_ms, i18n.language, t)}
                      </span>
                    </span>
                    <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">
                      <MetaParts
                        parts={[areaOf(p.path), p.title, p.devices > 1 && t('presence.devices', { count: p.devices })]}
                      />
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <p className="px-2.5 pb-1.5 pt-2 text-[0.8125rem] leading-snug text-muted-foreground">{t('presence.hint')}</p>
      </PopoverContent>
    </Popover>
  );
}
