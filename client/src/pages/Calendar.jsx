import { Fragment, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { useAuth, usePerms } from '../auth';
import { useFetch, useUrlFilters } from '../hooks';
import { displayError } from '../lib/errors';
import { monthEnd, monthStart, toDate, toISO } from '../lib/date';
import { fmtLongDate } from '../lib/meetings';
import { useSection } from '../section';
import { branchName, fmtTime, todayISO } from '../utils';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitle,
  cn,
  Dialog,
  ErrorState,
  PageHeader,
  Skeleton,
  useToast,
  IconBack,
  IconPencil,
} from '../components/ui';

/*
 * التقويم: a Gregorian month with, on each day, its hijri date, the religious events and
 * Côte d'Ivoire's public holidays. The server does all the reckoning (server/calendar.js):
 * phones disagree on the hijri date, and the admin's own month starts live there.
 *
 * The أنشطة come from their own list, not from /calendar: that one is open to every account,
 * while a نشاط is seen only by whoever has the right to it, in his قسم and his فرق.
 */

const locale = (lng) => (lng === 'ar' ? 'ar-LB-u-nu-latn' : 'fr-FR');
const fmt = (iso, lng, options) => new Intl.DateTimeFormat(locale(lng), options).format(toDate(iso));
const daysBetween = (from, to) => Math.round((toDate(to) - toDate(from)) / 86_400_000);
const addDays = (iso, n) => {
  const d = toDate(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
};

// The week opens as in the date fields: Saturday in Arabic, Monday in French
const firstWeekday = (lng) => (lng === 'ar' ? 6 : 1);

function groupByDate(rows) {
  const out = new Map();
  for (const r of rows || []) {
    if (!out.has(r.date)) out.set(r.date, []);
    out.get(r.date).push(r);
  }
  return out;
}

/** The hijri date of a day, from the months the server sent. */
function hijriOf(months, iso) {
  const m = (months || []).findLast((x) => x.start <= iso);
  return m ? { year: m.year, month: m.month, day: daysBetween(m.start, iso) + 1 } : null;
}

function useCalendarLabels() {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const monthName = (m) => t(`calendar.hijri.${m}`);
  return {
    t,
    lng,
    monthName,
    hijri: (h) => t('calendar.hijriDate', { day: h.day, month: monthName(h.month), year: h.year }),
    holiday: (h) => {
      const name = t(`calendar.holiday.${h.key}`);
      return h.after ? t('calendar.dayAfter', { name }) : name;
    },
    // Only the main events have a French name; the rest stay as the source wrote them
    event: (e) => (lng === 'fr' && e.title_fr) || e.title,
  };
}

/** The day a month begins, or a holiday falls: one of the five around the computed date. */
function DayChoiceDialog({ choice, onClose, onSaved }) {
  const { t, lng, monthName, holiday } = useCalendarLabels();
  const toast = useToast();
  const [picked, setPicked] = useState(null);
  const [saving, setSaving] = useState(false);
  const { kind, item } = choice || {};
  const isMonth = kind === 'month';
  const current = item && (isMonth ? item.start : item.date);
  const confirmed = item && (isMonth ? item.confirmed : !item.estimated);
  const value = picked ?? current;
  const names = item && (isMonth ? { month: monthName(item.month), year: item.year } : { name: holiday(item) });

  function close() {
    setPicked(null);
    onClose();
  }

  async function save(date) {
    setSaving(true);
    try {
      await api.put(
        isMonth ? `/calendar/months/${item.year}/${item.month}` : `/calendar/holidays/${item.key}/${item.hijri_year}`,
        { date }
      );
      toast.success(t('calendar.saved'));
      close();
      onSaved(isMonth ? null : (date ?? item.computed));
    } catch (err) {
      toast.error(err.message === 'month_does_not_fit' ? t('calendar.errFit') : displayError(err));
    } finally {
      setSaving(false);
    }
  }

  const hintOf = (o) => {
    if (!o.ok) return t('calendar.doesNotFit');
    const n = daysBetween(item.computed, o.date);
    const gap =
      n === 0
        ? t(isMonth ? 'calendar.computedDay' : 'calendar.estimatedDay')
        : t(n < 0 ? 'calendar.daysBefore' : 'calendar.daysAfter', { count: Math.abs(n) });
    if (!o.moves_previous) return gap;
    const moved = t('calendar.movesPrevious', {
      month: monthName(item.month === 1 ? 12 : item.month - 1),
      date: fmt(o.moves_previous, lng, { day: 'numeric', month: 'long' }),
    });
    return `${gap} · ${moved}`;
  };

  return (
    <Dialog
      open={!!choice}
      onClose={close}
      size="sm"
      title={item ? t(isMonth ? 'calendar.startTitle' : 'calendar.holidayTitle', names) : ''}
      description={item ? t(isMonth ? 'calendar.startHint' : 'calendar.holidayHint', names) : ''}
      footer={
        item && (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {confirmed && (
              <Button variant="ghost" className="me-auto" disabled={saving} onClick={() => save(null)}>
                {t('calendar.reset')}
              </Button>
            )}
            <Button variant="outline" disabled={saving} onClick={close}>
              {t('common.cancel')}
            </Button>
            {/* The computed day can be saved as it is: that is how it gets confirmed */}
            <Button variant="brand" loading={saving} disabled={confirmed && value === current} onClick={() => save(value)}>
              {t('common.save')}
            </Button>
          </div>
        )
      }
    >
      {item && (
        <div className="space-y-2">
          <div
            role="radiogroup"
            aria-label={t(isMonth ? 'calendar.startTitle' : 'calendar.holidayTitle', names)}
            className="rounded-lg border border-border p-1.5"
          >
            {item.options.map((o) => (
              <label
                key={o.date}
                className={cn(
                  'flex min-h-12 items-center gap-3 rounded-md px-2.5 py-1.5',
                  o.ok ? 'cursor-pointer hover:bg-accent/60' : 'text-muted-foreground',
                  value === o.date && 'bg-accent'
                )}
              >
                <input
                  type="radio"
                  name="calendar-day"
                  className="shrink-0"
                  checked={value === o.date}
                  disabled={!o.ok}
                  onChange={() => setPicked(o.date)}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium first-letter:uppercase">{fmtLongDate(o.date, lng)}</span>
                  <span className="block text-xs text-muted-foreground">{hintOf(o)}</span>
                </span>
              </label>
            ))}
          </div>
          {confirmed && item.set_by && (
            <p className="px-1 text-xs text-muted-foreground">{t('calendar.fixedBy', { name: item.set_by })}</p>
          )}
        </div>
      )}
    </Dialog>
  );
}

/** One hijri month under the title: when it began, and for the admin the way to say so. */
function MonthStart({ month, isAdmin, onChange }) {
  const { t, lng, monthName } = useCalendarLabels();
  const name = `${monthName(month.month)} ${month.year}`;
  const body = (
    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-medium text-foreground">{name}</span>
      <span>{t('calendar.monthStarts', { date: fmt(month.start, lng, { day: 'numeric', month: 'short' }) })}</span>
      <Badge variant={month.confirmed ? 'success' : 'outline'}>{t(month.confirmed ? 'calendar.fixed' : 'calendar.computed')}</Badge>
    </span>
  );
  const box = 'flex min-h-11 w-full items-center gap-2 rounded-lg text-sm text-muted-foreground sm:min-h-9 sm:w-auto';
  if (!isAdmin) return <div className={box}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onChange}
      title={t('calendar.changeStart', { month: monthName(month.month), year: month.year })}
      className={cn(
        box,
        'focus-ring cursor-pointer border border-border bg-card px-3 py-1 text-start transition-colors hover:border-primary/35 hover:bg-accent'
      )}
    >
      {body}
      <IconPencil className="h-3.5 w-3.5" />
      <span className="sr-only">{t('calendar.changeStart', { month: monthName(month.month), year: month.year })}</span>
    </button>
  );
}

const SESSION_KIND = {
  visit: { key: 'session.kindVisit', variant: 'warning' },
  leaders: { key: 'session.kindLeaders', variant: 'info' },
  group: { key: 'session.kindGroup', variant: 'info' },
};

/** Whose نشاط it is: its فرقة (and how many more share it), or its قسم when it has none. */
function useSessionScope() {
  const { t, lng } = useCalendarLabels();
  const { section } = useSection();
  return (s) => {
    if (!s.branch_id) return section ? '' : t(`section.name${s.section}`);
    const more = (s.branch_ids?.length || 1) - 1;
    // Isolated: beside an Arabic name the sign would slip to the other side of the number
    return branchName(s, lng) + (more > 0 ? ` \u2066+${more}\u2069` : '');
  };
}

// A نشاط is a dash among the round dots: on a phone colour alone would have to tell them apart
const DOTS = { holiday: 'bg-warning', session: 'w-3 bg-info', main: 'bg-primary', other: 'bg-muted-foreground/50' };
const Dot = ({ kind }) => <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', DOTS[kind])} />;

function DayCell({ iso, hijri, holidays, sessions, events, selected, isToday, onSelect }) {
  const { t, lng, monthName, hijri: hijriLabel, holiday, event } = useCalendarLabels();
  const main = events.filter((e) => e.main);
  // What the cell has room to name, from sm up: a holiday first
  const named = [
    ...holidays.map((h) => ({ key: `h${h.key}${h.after ? 1 : 0}`, kind: 'holiday', label: holiday(h) })),
    ...main.map((e) => ({ key: e.id, kind: 'main', label: event(e) })),
  ];
  // The أنشطة have a line of their own: the title of the only one, or how many there are
  const shown = named.slice(0, sessions.length ? 1 : 2);
  const sessionCount = t('calendar.sessions', { count: sessions.length });
  const rest = holidays.length + events.length - shown.length;
  const label = [
    fmtLongDate(iso, lng),
    hijri && hijriLabel(hijri),
    ...holidays.map((h) => `${t('calendar.publicHoliday')} : ${holiday(h)}`),
    sessions.length > 0 && sessionCount,
    events.length > 0 && t('calendar.events', { count: events.length }),
  ].filter(Boolean);
  return (
    <button
      type="button"
      data-day={iso}
      tabIndex={selected ? 0 : -1}
      aria-pressed={selected}
      aria-current={isToday ? 'date' : undefined}
      aria-label={label.join(lng === 'ar' ? '، ' : ', ')}
      onClick={() => onSelect(iso)}
      className={cn(
        'flex min-h-15 min-w-0 cursor-pointer flex-col items-center gap-1 rounded-lg border p-1 text-start transition-colors sm:min-h-26 sm:items-stretch sm:p-1.5',
        'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-1 focus-visible:outline-ring',
        holidays.length ? 'bg-warning-soft' : 'hover:bg-accent/60',
        selected ? 'border-primary inset-ring inset-ring-primary' : holidays.length ? 'border-warning-line' : 'border-border'
      )}
    >
      <span className="flex flex-col items-center sm:flex-row sm:justify-between sm:gap-1">
        <span
          className={cn(
            'flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-sm font-semibold tabular-nums',
            isToday && 'bg-primary text-primary-foreground'
          )}
        >
          {Number(iso.slice(8))}
        </span>
        {hijri && (
          <span
            className={cn(
              'text-xs tabular-nums',
              hijri.day === 1 ? 'font-semibold text-primary' : 'text-muted-foreground'
            )}
          >
            {hijri.day}
          </span>
        )}
      </span>
      <span className="flex gap-0.5 sm:hidden">
        {holidays.length > 0 && <Dot kind="holiday" />}
        {sessions.length > 0 && <Dot kind="session" />}
        {main.length > 0 && <Dot kind="main" />}
        {events.length > main.length && <Dot kind="other" />}
      </span>
      <span className="hidden min-w-0 flex-col gap-0.5 sm:flex">
        {hijri?.day === 1 && <span className="text-xs font-semibold text-primary">{monthName(hijri.month)}</span>}
        {sessions.length > 0 && (
          <bdi className="line-clamp-2 rounded-xs bg-info-soft px-1 py-0.5 text-xs font-medium leading-snug text-info">
            {sessions.length === 1 ? sessions[0].title : sessionCount}
          </bdi>
        )}
        {shown.map((n) => (
          <bdi
            key={n.key}
            className={cn('line-clamp-3 text-xs leading-snug', n.kind === 'holiday' ? 'font-medium text-warning' : 'text-foreground')}
          >
            {n.label}
          </bdi>
        ))}
        {rest > 0 && (
          <span dir="ltr" className="self-start text-xs text-muted-foreground">
            +{rest}
          </span>
        )}
      </span>
    </button>
  );
}

/** One نشاط of the chosen day, opening its page. */
function SessionLine({ s }) {
  const { t } = useCalendarLabels();
  const scopeOf = useSessionScope();
  const tag = SESSION_KIND[s.kind];
  const facts = [fmtTime(s.start_time), scopeOf(s), s.place?.trim(), s.leader].filter(Boolean);
  return (
    <Link
      to={`/sessions/${s.id}`}
      className="focus-ring group flex gap-2.5 px-4 py-3 transition-colors hover:bg-accent/40 sm:px-5"
    >
      <span className="flex h-5 items-center">
        <Dot kind="session" />
      </span>
      <span className="min-w-0 flex-1 space-y-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <bdi className="text-sm font-medium [overflow-wrap:anywhere] group-hover:text-primary">{s.title}</bdi>
          {tag && <Badge variant={tag.variant}>{t(tag.key)}</Badge>}
        </span>
        {/* Each fact keeps its own direction, and the dot stays with the one before it */}
        {facts.length > 0 && (
          <span className="block text-sm text-muted-foreground">
            {facts.map((f, i) => (
              <Fragment key={i}>
                {i > 0 && '\u00a0· '}
                <bdi>{f}</bdi>
              </Fragment>
            ))}
          </span>
        )}
      </span>
    </Link>
  );
}

/** Everything of the chosen day, with the source's own text under each event. */
function DayPanel({ iso, hijri, holidays, sessions, events, isAdmin, onChangeHoliday, headRef }) {
  const { t, lng, hijri: hijriLabel, holiday, event } = useCalendarLabels();
  return (
    // Beside the grid it stays on screen, and a long day scrolls inside its card
    <Card className="xl:sticky xl:top-4 xl:max-h-[calc(100dvh-2rem)] xl:overflow-y-auto">
      {/* Scrolled to, it leaves room for the first lines above the phone's tab bar */}
      <CardHeader ref={headRef} className="scroll-mt-20 scroll-mb-[calc(var(--bottomnav-h)+8rem)]">
        <CardTitle className="first-letter:uppercase">{fmtLongDate(iso, lng)}</CardTitle>
        {hijri && <p className="text-sm text-muted-foreground">{hijriLabel(hijri)}</p>}
      </CardHeader>
      {holidays.length + sessions.length + events.length === 0 ? (
        <p className="px-4 pb-5 text-sm text-muted-foreground sm:px-5">{t('calendar.nothing')}</p>
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {holidays.map((h) => (
            <li key={`${h.key}${h.after ? 1 : 0}`} className="space-y-2 px-4 py-3 sm:px-5">
              <p className="font-medium">{holiday(h)}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="warning">{t('calendar.publicHolidayLong')}</Badge>
                {h.estimated && <Badge variant="outline">{t('calendar.estimated')}</Badge>}
              </div>
              {h.estimated && <p className="text-xs text-muted-foreground">{t('calendar.estimatedHint')}</p>}
              {isAdmin && h.options && (
                <Button variant="outline" size="sm" onClick={() => onChangeHoliday(h)}>
                  <IconPencil className="h-3.5 w-3.5" />
                  {t('calendar.changeDate')}
                </Button>
              )}
            </li>
          ))}
          {sessions.map((s) => (
            <li key={`s${s.id}`}>
              <SessionLine s={s} />
            </li>
          ))}
          {events.map((e) => (
            <li key={e.id} className="flex gap-2.5 px-4 py-3 sm:px-5">
              <span className="flex h-5 items-center">
                <Dot kind={e.main ? 'main' : 'other'} />
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <p dir="auto" className={cn('text-sm', e.main && 'font-medium')}>
                  {event(e)}
                </p>
                {e.body && (
                  <p lang="ar" dir="rtl" className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
                    {e.body}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The month's holidays, أنشطة and main events, day after day. */
function Agenda({ days, months, onSelect }) {
  const { t, lng, monthName, holiday, event } = useCalendarLabels();
  const scopeOf = useSessionScope();
  return (
    <section aria-labelledby="calendar-agenda" className="space-y-2">
      <h2 id="calendar-agenda" className="px-1 text-base font-semibold">
        {t('calendar.agenda')}
      </h2>
      <Card className="overflow-hidden">
        {days.length === 0 ? (
          <p className="px-4 py-5 text-sm text-muted-foreground sm:px-5">{t('calendar.agendaEmpty')}</p>
        ) : (
          <ul className="divide-y divide-border">
            {days.map(({ iso, holidays, sessions, main }) => {
              const h = hijriOf(months, iso);
              return (
                <li key={iso}>
                  <button
                    type="button"
                    onClick={() => onSelect(iso)}
                    className="focus-ring grid w-full cursor-pointer grid-cols-[5.5rem_minmax(0,1fr)] gap-3 px-4 py-3 text-start transition-colors hover:bg-accent/40 sm:px-5"
                  >
                    <span>
                      <span className="block text-sm font-medium tabular-nums">
                        {fmt(iso, lng, { weekday: 'short', day: 'numeric' })}
                      </span>
                      {h && (
                        <span className="block text-xs tabular-nums text-muted-foreground">
                          {h.day} {monthName(h.month)}
                        </span>
                      )}
                    </span>
                    <span className="min-w-0 space-y-1 text-sm">
                      {holidays.map((x) => (
                        <span key={`${x.key}${x.after ? 1 : 0}`} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium">{holiday(x)}</span>
                          <Badge variant="warning">{t('calendar.publicHoliday')}</Badge>
                          {x.estimated && <Badge variant="outline">{t('calendar.estimated')}</Badge>}
                        </span>
                      ))}
                      {sessions.map((s) => (
                        <span key={`s${s.id}`} className="flex gap-2">
                          <span className="flex h-5 items-center">
                            <Dot kind="session" />
                          </span>
                          <span className="min-w-0 [overflow-wrap:anywhere]">
                            <bdi className="font-medium">{s.title}</bdi>
                            {[fmtTime(s.start_time), scopeOf(s)].filter(Boolean).map((f) => (
                              <span key={f} className="text-muted-foreground">
                                {'\u00a0· '}
                                <bdi>{f}</bdi>
                              </span>
                            ))}
                          </span>
                        </span>
                      ))}
                      {main.map((e) => (
                        <span key={e.id} className="block">
                          {event(e)}
                        </span>
                      ))}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </section>
  );
}

export default function Calendar() {
  const { t, lng, hijri: hijriLabel } = useCalendarLabels();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const { has } = usePerms();
  const seesSessions = has('sessions.read');
  const [sp, patch] = useUrlFilters();
  const [choice, setChoice] = useState(null); // { kind: 'month' | 'holiday', item }
  const gridRef = useRef(null);
  const dayRef = useRef(null);

  const today = todayISO();
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.get('m') || '') ? sp.get('m') : today.slice(0, 7);
  const [year, monthNo] = month.split('-').map(Number);
  const from = `${month}-01`;
  const to = toISO(monthEnd(year, monthNo - 1));
  const count = Number(to.slice(8));
  const isos = Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  // The day is kept here as well as in the URL: the router applies URL changes in a
  // transition, and the arrow keys would run ahead of the highlighted day
  const [picked, setPicked] = useState(null);
  const selected = [picked, sp.get('d'), today, from].find((iso) => isos.includes(iso));

  const { data, error, loading, reload } = useFetch(`/calendar?from=${from}&to=${to}`);
  // Apart from the calendar itself: if this one fails, the hijri month still shows
  const sessionList = useFetch(`/sessions?from=${from}&to=${to}&sort=date_asc`, { skip: !seesSessions });
  const sessions = groupByDate(
    [...(sessionList.data || [])].sort((a, b) => fmtTime(a.start_time).localeCompare(fmtTime(b.start_time)))
  );
  const holidays = groupByDate(data?.holidays);
  const events = groupByDate(data?.events);
  const months = data?.months;

  const week = firstWeekday(lng);
  const blanks = (monthStart(year, monthNo - 1).getDay() - week + 7) % 7;
  // 2024-01-07 is a Sunday: seven known days to read the names from
  const weekdays = Array.from({ length: 7 }, (_, i) => addDays('2024-01-07', (week + i) % 7));

  // The current month and today stay out of the URL: a kept link always opens on the present
  const showMonth = (m, d = '') => patch({ m: m === today.slice(0, 7) ? '' : m, d: d === today ? '' : d });
  const select = (iso) => {
    setPicked(iso);
    showMonth(iso.slice(0, 7), iso);
  };
  const go = (n) => {
    setPicked(null);
    showMonth(toISO(monthStart(year, monthNo - 1 + n)).slice(0, 7));
  };
  // A tap must show what it opened: on a phone the day's card sits below the grid, and
  // from the list under it, above. The arrow keys stay on the grid.
  const [opened, setOpened] = useState(0);
  const open = (iso) => {
    select(iso);
    setOpened((n) => n + 1);
  };
  // Once the new day is laid out: its card may be much taller than the last one
  useEffect(() => {
    if (!opened) return;
    dayRef.current?.scrollIntoView({
      block: 'nearest',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }, [opened]);

  function onKeyDown(e) {
    const side = document.documentElement.dir === 'rtl' ? -1 : 1;
    const step = { ArrowLeft: -side, ArrowRight: side, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = addDays(e.target.closest('[data-day]')?.dataset.day || selected, step);
    if (!isos.includes(next)) return;
    select(next);
    gridRef.current?.querySelector(`[data-day="${next}"]`)?.focus();
  }

  const agenda = isos
    .map((iso) => ({
      iso,
      holidays: holidays.get(iso) || [],
      sessions: sessions.get(iso) || [],
      main: (events.get(iso) || []).filter((e) => e.main),
    }))
    .filter((d) => d.holidays.length || d.sessions.length || d.main.length);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('calendar.title')}
        description={
          data
            ? t('calendar.today', { gregorian: fmtLongDate(today, lng), hijri: hijriLabel(data.today) })
            : fmtLongDate(today, lng)
        }
      />

      {error ? (
        <ErrorState message={t('error.loadFailed')} onRetry={reload} retryLabel={t('error.retry')} />
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
          <Card className="p-2 sm:p-4" aria-busy={loading}>
            <div className="flex items-center justify-between gap-2 px-1 pb-3">
              <h2 className="text-lg font-semibold first-letter:uppercase sm:text-xl" aria-live="polite">
                {fmt(from, lng, { month: 'long', year: 'numeric' })}
              </h2>
              <div className="flex items-center gap-1.5">
                {month !== today.slice(0, 7) && (
                  <Button variant="outline" size="sm" onClick={() => select(today)}>
                    {t('common.today')}
                  </Button>
                )}
                <Button variant="outline" size="icon-sm" aria-label={t('common.previousMonth')} onClick={() => go(-1)}>
                  <IconBack className="rtl:rotate-180" />
                </Button>
                <Button variant="outline" size="icon-sm" aria-label={t('common.nextMonth')} onClick={() => go(1)}>
                  <IconBack className="ltr:rotate-180" />
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 px-1 pb-3">
              {data ? (
                months.map((m) => (
                  <MonthStart
                    key={`${m.year}-${m.month}`}
                    month={m}
                    isAdmin={isAdmin}
                    onChange={() => setChoice({ kind: 'month', item: m })}
                  />
                ))
              ) : (
                <Skeleton className="h-9 w-64" />
              )}
            </div>

            {sessionList.error && (
              <div role="alert" className="flex flex-wrap items-center gap-2 px-1 pb-3 text-sm text-warning">
                {t('calendar.sessionsFailed')}
                <Button variant="outline" size="sm" onClick={() => sessionList.reload()}>
                  {t('error.retry')}
                </Button>
              </div>
            )}

            <div aria-hidden="true" className="grid grid-cols-7 gap-1 pb-1 text-center text-xs text-muted-foreground">
              {weekdays.map((d) => (
                <span key={d} className="truncate">
                  {fmt(d, lng, { weekday: 'short' })}
                </span>
              ))}
            </div>
            <div
              ref={gridRef}
              role="group"
              aria-label={fmt(from, lng, { month: 'long', year: 'numeric' })}
              onKeyDown={onKeyDown}
              className="grid grid-cols-7 gap-1"
            >
              {isos.map((iso, i) => (
                <div key={iso} className="grid min-w-0" style={i === 0 ? { gridColumnStart: blanks + 1 } : undefined}>
                  <DayCell
                    iso={iso}
                    hijri={hijriOf(months, iso)}
                    holidays={holidays.get(iso) || []}
                    sessions={sessions.get(iso) || []}
                    events={events.get(iso) || []}
                    selected={iso === selected}
                    isToday={iso === today}
                    onSelect={open}
                  />
                </div>
              ))}
            </div>

            <ul className="flex flex-wrap gap-x-4 gap-y-1 px-1 pt-3 text-xs text-muted-foreground">
              {[
                ['holiday', 'calendar.publicHolidayLong'],
                ...(seesSessions ? [['session', 'calendar.session']] : []),
                ['main', 'calendar.mainEvent'],
                ['other', 'calendar.otherEvent'],
              ].map(([kind, key]) => (
                <li key={kind} className="flex items-center gap-1.5">
                  {/* From sm up the cells count these instead of dotting them */}
                  {kind === 'other' && (
                    <span dir="ltr" className="hidden sm:inline">
                      +1
                    </span>
                  )}
                  <span className={cn('flex', kind === 'other' && 'sm:hidden')}>
                    <Dot kind={kind} />
                  </span>
                  {t(key)}
                </li>
              ))}
            </ul>
          </Card>

          <DayPanel
            headRef={dayRef}
            iso={selected}
            hijri={hijriOf(months, selected)}
            holidays={holidays.get(selected) || []}
            sessions={sessions.get(selected) || []}
            events={events.get(selected) || []}
            isAdmin={isAdmin}
            onChangeHoliday={(item) => setChoice({ kind: 'holiday', item })}
          />
        </div>
      )}

      {data && <Agenda days={agenda} months={months} onSelect={open} />}
      <p className="px-1 text-xs text-muted-foreground">{t('calendar.source')}</p>

      {isAdmin && (
        <DayChoiceDialog
          choice={choice}
          onClose={() => setChoice(null)}
          onSaved={(date) => {
            reload({ quiet: true });
            // The card follows the holiday to its new day
            if (date) select(date);
          }}
        />
      )}
    </div>
  );
}
