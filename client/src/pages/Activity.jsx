import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useFetch } from '../hooks';
import { fmtAmount, fmtDate } from '../utils';
import { fmtDateRange } from '../lib/events';
import { PERM_GROUPS } from '../lib/perms';
import { atDate, fmtAtDate, fmtWhen } from '../components/SessionHistory';
import {
  Avatar,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DetailHeader,
  DetailSheet,
  Dialog,
  ENTRY_LINE,
  ENTRY_TAP,
  EmptyState,
  ErrorState,
  Figure,
  Figures,
  ITEM_LINE,
  IconTile,
  MetaParts,
  SegmentedControl,
  Sep,
  Skeleton,
  cn,
  IconCheck,
  IconClock,
  IconEye,
  IconKey,
  IconPencil,
  IconTrendingUp,
} from '../components/ui';

/*
 * Statistiques d'activité (admin) : quel compte utilise l'application, combien, pour
 * quoi — et les droits qu'il détient sans jamais s'en servir, ce qu'il faut lui dire.
 * Le serveur journalise chaque appel réussi d'un compte connecté (GET /api/activity
 * et /api/activity/users/:id, server/activity.js) ; les lectures comptent comme
 * « consultations », les écritures comme « saisies ».
 */

const PERIODS = [7, 30, 90, 365];

// The page of an area, for the trail's links. Areas without a detail page link nowhere.
const AREA_ROUTES = {
  sessions: '/sessions',
  members: '/members',
  events: '/events',
  meetings: '/meetings',
  calendar: '/calendar',
  prep: '/prep-cards',
  leaders: '/leaders',
};

const KIND_ICONS = { read: IconEye, write: IconPencil, login: IconKey };

const nameOf = (u) => u.display_name || u.username;

// «14 183», grouped like the amounts; an account that did nothing has no sum at all
const num = (n) => fmtAmount(n || 0, { unit: false });

// What a day counts: every account's calls, or one account's
const hitsOf = (d) => d?.hits || 0;
const callsOf = (d) => (d ? d.reads + d.writes : 0);

/** t('activity.action.sessions.attendance'), or the generic reading of the verb. */
function useLabels() {
  const { t } = useTranslation();
  const area = (a) => t(`activity.area.${a}`, { defaultValue: a });
  const action = (key) => {
    const [a, verb] = key.split('.');
    const generic = { read: 'genericRead', write: 'genericWrite', delete: 'genericDelete', list: 'genericList', open: 'genericOpen' }[verb];
    return t(`activity.action.${a}.${verb}`, {
      defaultValue: generic ? t(`activity.${generic}`, { area: area(a) }) : key,
    });
  };
  const perm = (key) => t(`admin.perm.${key.replace(/\./g, '_')}`, { defaultValue: key });
  return { area, action, perm };
}

// ---------- small parts ----------

/** A function or an action, what explains it, how many times. */
function CountRow({ label, hint, count }) {
  return (
    <li className="flex min-h-13 items-center gap-4 py-2">
      <span className="min-w-0 flex-1 leading-snug">
        <span className="block text-[0.9375rem] [overflow-wrap:anywhere] sm:text-sm">{label}</span>
        <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">{hint}</span>
      </span>
      <span className="shrink-0 text-[0.9375rem] font-semibold tabular-nums">{num(count)}</span>
    </li>
  );
}

// The round figure a scale stops on
function roundTop(max) {
  const unit = 10 ** Math.floor(Math.log10(max));
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((n) => n * unit).find((v) => v >= max);
}

/**
 * One bar per day of the period — a week per bar past 90 days, so a year still fits a
 * phone; the sun is on the one that ends today. One stop for the keyboard, the arrows walk
 * along the days; hover or focus names the day and its figure.
 */
function DayChart({ days, daily, figureOf, label }) {
  const { t } = useTranslation();
  const cells = useMemo(() => {
    const by = new Map(daily.map((d) => [d.day, d]));
    const out = [];
    const today = new Date();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      out.push({ day: iso, value: figureOf(by.get(iso)) });
    }
    if (days <= 90) return out;
    // Counted back from today: the odd day of a year falls at its far end, not on a last
    // bar that would seem to collapse
    const weeks = [];
    for (let end = out.length; end > 0; end -= 7) {
      const chunk = out.slice(Math.max(0, end - 7), end);
      weeks.unshift({ day: chunk[0].day, to: chunk[chunk.length - 1].day, value: chunk.reduce((s, c) => s + c.value, 0) });
    }
    return weeks;
  }, [days, daily, figureOf]);
  const last = cells.length - 1;
  const [active, setActive] = useState(last);
  const [shown, setShown] = useState(null);
  const refs = useRef([]);
  const top = roundTop(Math.max(1, ...cells.map((c) => c.value)));

  function onKeyDown(e) {
    const rtl = document.documentElement.dir === 'rtl';
    const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[e.key];
    let next = null;
    if (step) next = Math.min(last, Math.max(0, active + step));
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = last;
    if (next === null) return;
    e.preventDefault();
    setActive(next);
    refs.current[next]?.focus();
  }

  return (
    <div>
      <div className="relative mt-2 h-32 sm:h-36">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 border-b border-border">
          {[top, top / 2].filter(Number.isInteger).map((v) => (
            <div key={v} className="absolute inset-x-0 border-t border-border" style={{ bottom: `${(v / top) * 100}%` }}>
              <span className="absolute -top-2 end-0 bg-card ps-2 text-xs leading-4 tabular-nums text-muted-foreground">{num(v)}</span>
            </div>
          ))}
        </div>
        <ul
          aria-label={label}
          onKeyDown={onKeyDown}
          className={cn('absolute inset-y-0 start-0 flex w-[calc(100%-3rem)] gap-px', cells.length <= 31 && 'sm:gap-1')}
        >
          {cells.map((c, i) => {
            const open = shown === i;
            const at = (i + 0.5) / cells.length;
            const pct = (c.value / top) * 100;
            const when = c.to ? fmtDateRange(c.day, c.to) : fmtDate(c.day);
            const count = t('activity.hitCount', { count: c.value, n: num(c.value) });
            return (
              <li
                key={c.day}
                ref={(el) => (refs.current[i] = el)}
                tabIndex={i === Math.min(active, last) ? 0 : -1}
                aria-label={`${when} : ${count}`}
                onPointerEnter={() => setShown(i)}
                onPointerLeave={() => setShown((s) => (s === i ? null : s))}
                onFocus={() => {
                  setActive(i);
                  setShown(i);
                }}
                onBlur={() => setShown((s) => (s === i ? null : s))}
                className="focus-ring relative flex h-full min-w-0 flex-1 items-end justify-center rounded-[3px]"
              >
                {c.value > 0 && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      'block w-full max-w-9 rounded-t-[3px] transition-colors duration-150',
                      i === last ? 'bg-sun' : open ? 'bg-primary' : 'bg-primary/70'
                    )}
                    // A quiet day stays visible beside a very busy one
                    style={{ height: `max(3px, ${pct}%)` }}
                  />
                )}
                {open && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      'pointer-events-none absolute z-10 w-max rounded-xl bg-popover px-3 py-2 text-xs whitespace-nowrap text-popover-foreground shadow-lg ring-1 ring-border',
                      at < 0.25 ? 'start-0' : at > 0.75 ? 'end-0' : 'left-1/2 -translate-x-1/2'
                    )}
                    style={{ bottom: `calc(${Math.min(pct, 55)}% + 0.5rem)` }}
                  >
                    <span className="block text-sm font-semibold tabular-nums">{count}</span>
                    <span className="block text-muted-foreground">{when}</span>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <div className="mt-2 flex w-[calc(100%-3rem)] items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{fmtDate(cells[0].day)}</span>
        <span>{label}</span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2 rounded-full bg-sun" />
          {t(days > 90 ? 'session.last7' : 'activity.today')}
        </span>
      </div>
    </div>
  );
}

// ---------- ranking ----------

/** An account: how much it did, when it was last there, the rights it holds for nothing.
    `rank`: its place among those that did something. */
function AccountRow({ u, rank, onOpen }) {
  const { t, i18n } = useTranslation();
  const L = useLabels();
  const total = u.reads + u.writes;
  const idle = total === 0;
  const n = (key, count) => t(key, { count, n: num(count) });
  return (
    <li className={ITEM_LINE}>
      <button type="button" onClick={() => onOpen(u)} className={cn(ENTRY_LINE, ENTRY_TAP, 'group py-3')}>
        {rank && (
          <span className="mt-2.75 w-4.5 shrink-0 self-start text-center text-[0.8125rem] font-medium leading-5 tabular-nums text-muted-foreground">
            {rank}
          </span>
        )}
        <Avatar name={nameOf(u)} className={cn('size-10.5 self-start', !u.active && 'opacity-60 grayscale')} />
        <span className="min-w-0 flex-1 text-[0.8125rem] leading-snug text-muted-foreground">
          <span
            className={cn(
              'flex items-baseline justify-between gap-3 text-[1.0625rem] leading-snug sm:text-[0.9375rem]',
              u.active && 'text-foreground'
            )}
          >
            <span className="min-w-0 font-medium [overflow-wrap:anywhere] group-hover:text-primary">
              <bdi>{nameOf(u)}</bdi>
            </span>
            {!idle && (
              <span className="shrink-0 font-semibold tabular-nums">
                {num(total)}
                <span className="sr-only"> {t('activity.hits')}</span>
              </span>
            )}
          </span>
          <span className="mt-0.5 block">
            <MetaParts
              parts={[
                u.role === 'admin' && <span className="font-semibold text-info">{t('admin.roleAdmin')}</span>,
                !u.active && t('admin.inactive'),
                ...(idle
                  ? [
                      u.last_seen_ever
                        ? t('activity.lastSeenEver', { when: fmtWhen(u.last_seen_ever, i18n.language, t) })
                        : t('activity.neverSeen'),
                    ]
                  : [n('activity.entryCount', u.writes), n('activity.readCount', u.reads)]),
              ]}
            />
            {/* On a phone, the first figures and the first lines of its detail */}
            {!idle && (
              <span className="max-sm:hidden">
                <Sep />
                <MetaParts parts={[n('activity.dayCount', u.active_days), n('activity.loginCount', u.logins)]} />
                <br />
                <MetaParts parts={u.areas.slice(0, 3).map((a) => L.area(a.area))} />
              </span>
            )}
          </span>
          {!idle && (
            <span className="mt-0.5 block">
              <MetaParts
                parts={[
                  fmtWhen(u.last_at, i18n.language, t),
                  u.unused.length > 0 && (
                    <span className="font-semibold text-warning">{t('activity.unusedCount', { count: u.unused.length })}</span>
                  ),
                ]}
              />
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

// ---------- detail ----------

/** Consecutive lines of the same action on the same thing fold into one «× n». */
function foldTrail(rows) {
  const out = [];
  for (const r of rows) {
    const last = out[out.length - 1];
    if (last && last.action === r.action && last.entity_id === r.entity_id && Math.abs(atDate(last.created_at) - atDate(r.created_at)) < 15 * 60000) {
      last.times += 1;
      continue;
    }
    out.push({ ...r, times: 1 });
  }
  return out;
}

function TrailLine({ r }) {
  const { i18n } = useTranslation();
  const L = useLabels();
  const Icon = KIND_ICONS[r.kind] || IconEye;
  const entity = r.entity
    ? `${i18n.language === 'ar' && r.entity.label_ar ? r.entity.label_ar : r.entity.label}${r.entity.date ? ` · ${fmtDate(r.entity.date)}` : ''}`
    : r.entity_id && r.area !== 'export'
      ? `#${r.entity_id}`
      : r.area === 'export' && r.entity_id
        ? r.entity_id
        : null;
  const to = AREA_ROUTES[r.area] && r.entity_id && /^\d+$/.test(r.entity_id) ? `${AREA_ROUTES[r.area]}/${r.entity_id}` : null;
  const clock = atDate(r.created_at).toLocaleTimeString(i18n.language === 'ar' ? 'ar-LB-u-nu-latn' : 'fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const line = 'flex min-h-11 items-start gap-3 py-2.5 text-[0.9375rem] leading-snug sm:min-h-10 sm:py-2 sm:text-sm';
  const body = (
    <>
      <span dir="ltr" className="w-10 shrink-0 pt-px text-[0.8125rem] tabular-nums text-muted-foreground rtl:text-right">
        {clock}
      </span>
      <Icon className={cn('mt-0.5 size-4 shrink-0', r.kind === 'write' ? 'text-primary' : 'text-muted-foreground')} />
      <span className="min-w-0 flex-1">
        <span className={cn(r.kind === 'write' && 'font-medium')}>{r.kind === 'login' ? L.action('app.login') : L.action(r.action)}</span>
        {r.times > 1 && <span className="ms-1.5 text-[0.8125rem] tabular-nums text-muted-foreground">× {r.times}</span>}
        {entity && (
          <span className={cn('mt-0.5 block text-[0.8125rem] [overflow-wrap:anywhere]', to ? 'text-primary group-hover:underline' : 'text-muted-foreground')}>
            <bdi>{entity}</bdi>
          </span>
        )}
      </span>
    </>
  );
  // The whole line opens what was touched: the name alone was too low for a thumb
  return (
    <li>
      {to ? (
        <Link to={to} className={cn(line, 'focus-ring group -mx-2 rounded-lg px-2 transition-colors hover:bg-accent/40')}>
          {body}
        </Link>
      ) : (
        <div className={line}>{body}</div>
      )}
    </li>
  );
}

function AccountDetail({ id, days }) {
  const { t, i18n } = useTranslation();
  const L = useLabels();
  const { data, loading, error, reload } = useFetch(`/activity/users/${id}?days=${days}`);
  const [allTrail, setAllTrail] = useState(false);

  if (loading)
    return (
      <div className="space-y-6" aria-busy="true">
        <Skeleton className="h-36 rounded-xl sm:h-20" />
        <Skeleton className="h-40 rounded-xl" />
        <Skeleton className="h-40 rounded-xl" />
      </div>
    );
  if (error || !data) return <ErrorState message={t('error.loadFailed')} onRetry={reload} retryLabel={t('error.retry')} />;

  const { summary, areas, actions, daily, trail, unused } = data;
  const total = summary.reads + summary.writes;
  const n = (key, count) => t(key, { count, n: num(count) });
  const unusedGroups = PERM_GROUPS.map((g) => ({ id: g.id, keys: g.keys.filter((k) => unused.includes(k)) })).filter(
    (g) => g.keys.length
  );
  const folded = foldTrail(trail);
  const shown = allTrail ? folded : folded.slice(0, 40);
  const byDay = [];
  for (const r of shown) {
    const day = fmtAtDate(r.created_at);
    const last = byDay[byDay.length - 1];
    if (last && last.day === day) last.rows.push(r);
    else byDay.push({ day, rows: [r] });
  }

  return (
    <div className="space-y-7 [&>section]:border-t [&>section]:border-border [&>section]:pt-6">
      <div className="space-y-3">
        <Figures className="sm:bg-field sm:shadow-none">
          <Figure label={t('activity.kpi.activeDays')} value={num(summary.active_days)} />
          <Figure label={t('activity.kpi.logins')} value={num(summary.logins)} />
          <Figure label={t('activity.kpi.writes')} value={num(summary.writes)} />
          <Figure label={t('activity.kpi.reads')} value={num(summary.reads)} />
        </Figures>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <IconClock className="size-4 shrink-0" />
          {summary.last_at
            ? t('activity.lastActivity', { when: fmtWhen(summary.last_at, i18n.language, t) })
            : summary.last_seen_ever
              ? t('activity.lastSeenEver', { when: fmtWhen(summary.last_seen_ever, i18n.language, t) })
              : t('activity.neverSeen')}
        </p>
      </div>

      {total === 0 ? (
        <EmptyState icon={<IconClock className="h-6 w-6" />} title={t('activity.noActivityTitle')}>
          {t('activity.noActivityHint', { count: days })}
        </EmptyState>
      ) : (
        <section className="space-y-3">
          <h3 className="text-base font-semibold">{t(days > 90 ? 'activity.byWeek' : 'activity.byDay')}</h3>
          <DayChart days={days} daily={daily} figureOf={callsOf} label={t('activity.hits')} />
        </section>
      )}

      {/* The point of the page: what this account could do and never did */}
      <section className="space-y-3">
        <h3 className="flex flex-wrap items-baseline justify-between gap-x-3 text-base font-semibold">
          {t('activity.unusedTitle')}
          {total > 0 && unused.length > 0 && (
            <span className="text-[0.8125rem] text-warning">{t('activity.unusedCount', { count: unused.length })}</span>
          )}
        </h3>
        {total === 0 ? (
          <p className="text-sm text-muted-foreground">{t('activity.unusedNoData')}</p>
        ) : unusedGroups.length === 0 ? (
          <p className="flex items-center gap-2 text-sm font-medium text-success">
            <IconCheck className="size-4 shrink-0" />
            {t('activity.unusedNone')}
          </p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{t('activity.unusedHint', { count: days })}</p>
            <dl className="space-y-3 rounded-xl bg-field p-4 text-[0.9375rem] leading-relaxed sm:text-sm sm:leading-relaxed">
              {unusedGroups.map((g) => (
                <div key={g.id}>
                  <dt className="text-[0.8125rem] text-muted-foreground">{t(`admin.permGroup.${g.id}`)}</dt>
                  <dd>
                    <MetaParts parts={g.keys.map((k) => L.perm(k))} />
                  </dd>
                </div>
              ))}
            </dl>
            {/* What to do about it is one tap away: the account's rights, on the admin page */}
            {data.user?.role !== 'admin' && (
              <Link
                to={`/admin?edit=${id}`}
                className="focus-ring inline-flex min-h-11 items-center gap-2 rounded text-sm font-medium text-primary hover:underline sm:min-h-0"
              >
                <IconKey className="size-4" />
                {t('activity.editRights')}
              </Link>
            )}
          </>
        )}
      </section>

      {total > 0 && (
        <>
          <section className="space-y-1.5">
            <h3 className="text-base font-semibold">{t('activity.byArea')}</h3>
            <ul className="divide-y divide-border">
              {areas.map((a) => (
                <CountRow
                  key={a.area}
                  label={L.area(a.area)}
                  hint={<MetaParts parts={[n('activity.readCount', a.reads), n('activity.entryCount', a.writes)]} />}
                  count={a.reads + a.writes}
                />
              ))}
            </ul>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-base font-semibold">{t('activity.topActions')}</h3>
            <ul className="divide-y divide-border">
              {actions.slice(0, 10).map((a) => (
                <CountRow key={a.action} label={L.action(a.action)} hint={fmtWhen(a.last_at, i18n.language, t)} count={a.n} />
              ))}
            </ul>
          </section>
        </>
      )}

      {trail.length > 0 && (
        <section className="space-y-4">
          <h3 className="text-base font-semibold">{t('activity.trail')}</h3>
          {byDay.map((d) => (
            <div key={d.day}>
              <h4 className="pb-1 text-[0.8125rem] font-semibold">{d.day}</h4>
              <ul className="divide-y divide-border">
                {d.rows.map((r) => (
                  <TrailLine key={r.id} r={r} />
                ))}
              </ul>
            </div>
          ))}
          {folded.length > 40 && (
            <Button variant="outline" size="sm" onClick={() => setAllTrail((v) => !v)}>
              {allTrail ? t('history.showLess') : t('history.showAll', { count: folded.length })}
            </Button>
          )}
        </section>
      )}
    </div>
  );
}

// ---------- page ----------

function PageSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-live="polite">
      <Skeleton className="h-52 rounded-xl sm:h-26 sm:rounded-2xl" />
      <Skeleton className="h-64 rounded-2xl" />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <Skeleton className="h-80 rounded-2xl" />
        <Skeleton className="h-80 rounded-2xl" />
      </div>
    </div>
  );
}

export default function Activity() {
  const { t, i18n } = useTranslation();
  const L = useLabels();
  const navigate = useNavigate();
  const [days, setDays] = useState(30);
  const [open, setOpen] = useState(null);
  const { data, loading, error, reload } = useFetch(`/activity?days=${days}`);

  const users = data?.users || [];
  const ranked = useMemo(
    () =>
      [...users]
        .filter((u) => u.active || u.reads + u.writes > 0)
        .sort((a, b) => b.reads + b.writes - (a.reads + a.writes) || b.writes - a.writes || b.logins - a.logins),
    [users]
  );
  const used = ranked.filter((u) => u.reads + u.writes > 0);
  const idle = ranked.filter((u) => u.reads + u.writes === 0);
  const totals = used.reduce(
    (s, u) => ({ reads: s.reads + u.reads, writes: s.writes + u.writes, logins: s.logins + u.logins }),
    { reads: 0, writes: 0, logins: 0 }
  );
  const areaItems = (data?.areas || [])
    .map((a) => ({ total: a.reads + a.writes, ...a }))
    .sort((a, b) => b.total - a.total);

  const since = data?.tracking_since && (
    <p className="text-xs leading-relaxed text-muted-foreground">
      {t('activity.trackingSince', { date: fmtAtDate(data.tracking_since) })}
    </p>
  );

  return (
    <div className="space-y-5">
      <DetailHeader
        backLabel={t('nav.admin')}
        onBack={() => navigate('/admin')}
        lead={
          <IconTile tint={3} className="size-14 self-start rounded-2xl sm:self-center [&_svg]:size-7">
            <IconTrendingUp />
          </IconTile>
        }
        title={t('activity.title')}
        meta={t('activity.subtitle')}
      />

      <DetailSheet>
        {/* The period reads as the title of everything under it */}
        <SegmentedControl
          label={t('activity.period')}
          value={days}
          onChange={setDays}
          className="flex w-full sm:inline-flex sm:w-auto"
          options={PERIODS.map((d) => ({
            value: d,
            label: (
              <span className="whitespace-nowrap">
                {t(d === 365 ? 'activity.periodYear' : 'activity.periodDays', { count: d })}
              </span>
            ),
          }))}
        />

        {loading ? (
          <PageSkeleton />
        ) : error ? (
          <ErrorState message={t('error.loadFailed')} onRetry={reload} retryLabel={t('error.retry')} />
        ) : (
          <>
            <Figures>
              <Figure
                label={t('activity.kpi.activeAccounts')}
                value={used.length}
                unit={`/ ${ranked.length}`}
                context={t('activity.kpi.activeAccountsHint', { count: days })}
              />
              <Figure label={t('activity.kpi.logins')} value={num(totals.logins)} />
              <Figure label={t('activity.kpi.writes')} value={num(totals.writes)} context={t('activity.kpi.writesHint')} />
              <Figure label={t('activity.kpi.reads')} value={num(totals.reads)} context={t('activity.kpi.readsHint')} />
            </Figures>

            {used.length === 0 ? (
              <Card>
                <EmptyState icon={<IconTrendingUp className="h-6 w-6" />} title={t('activity.emptyTitle')}>
                  {data.tracking_since ? t('activity.emptyHint', { count: days }) : t('activity.emptyFirst')}
                </EmptyState>
                {since && <CardContent>{since}</CardContent>}
              </Card>
            ) : (
              <>
                <Card>
                  <CardHeader>
                    <CardTitle>{t(days > 90 ? 'activity.byWeek' : 'activity.byDay')}</CardTitle>
                    <CardDescription>{t('activity.chartHint')}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <DayChart days={days} daily={data.daily} figureOf={hitsOf} label={t('activity.hits')} />
                    {since}
                  </CardContent>
                </Card>

                {/* Side by side from xl: beside the menu, a smaller screen left the accounts 300px */}
                <div className="space-y-5 xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] xl:items-start xl:gap-5 xl:space-y-0">
                  <Card>
                    <CardHeader>
                      <CardTitle>{t('activity.ranking')}</CardTitle>
                      <CardDescription>{t('activity.rankingHint')}</CardDescription>
                    </CardHeader>
                    <CardContent className="p-0 pb-2 sm:p-0 sm:pb-2">
                      <ol className="[--line-start:6.25rem] sm:[--line-start:6.5rem]">
                        {used.map((u, i) => (
                          <AccountRow key={u.id} u={u} rank={i + 1} onOpen={setOpen} />
                        ))}
                      </ol>
                    </CardContent>
                  </Card>

                  <div className="space-y-5">
                    <Card>
                      <CardHeader>
                        <CardTitle>{t('activity.areasTitle')}</CardTitle>
                        <CardDescription>{t('activity.areasHint')}</CardDescription>
                      </CardHeader>
                      <CardContent className="pb-2 sm:pb-2">
                        <ul className="divide-y divide-border">
                          {areaItems.map((a) => (
                            <CountRow
                              key={a.area}
                              label={L.area(a.area)}
                              hint={t('activity.areaUsers', { count: a.users })}
                              count={a.total}
                            />
                          ))}
                        </ul>
                      </CardContent>
                    </Card>

                    <Card>
                      <CardHeader>
                        <CardTitle>{t('activity.idleTitle', { count: idle.length })}</CardTitle>
                        <CardDescription>{t('activity.idleHint', { count: days })}</CardDescription>
                      </CardHeader>
                      <CardContent className="p-0 pb-2 sm:p-0 sm:pb-2">
                        {idle.length === 0 ? (
                          <p className="flex items-center gap-2 px-4 pb-2 text-sm font-medium text-success sm:px-5">
                            <IconCheck className="size-4 shrink-0" />
                            {t('activity.idleNone')}
                          </p>
                        ) : (
                          <ul className="sm:[--line-start:4.625rem]">
                            {idle.map((u) => (
                              <AccountRow key={u.id} u={u} onOpen={setOpen} />
                            ))}
                          </ul>
                        )}
                      </CardContent>
                    </Card>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </DetailSheet>

      <Dialog
        open={!!open}
        onClose={() => setOpen(null)}
        title={open ? nameOf(open) : ''}
        description={
          open ? (
            <MetaParts
              parts={[
                open.role === 'admin' ? t('admin.roleAdmin') : t('admin.roleUser'),
                open.leader_name,
                t('activity.periodDays', { count: days }),
              ]}
            />
          ) : undefined
        }
        size="lg"
        autoFocus={false}
      >
        {open && <AccountDetail id={open.id} days={days} />}
      </Dialog>
    </div>
  );
}
