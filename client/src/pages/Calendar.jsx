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
import { Popover, PopoverContent, PopoverTrigger } from '../components/shadcn/popover';
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  cn,
  DayMark,
  DetailSheet,
  Dialog,
  ErrorState,
  ITEM_LINE,
  MetaParts,
  PageHeader,
  Sep,
  Skeleton,
  useToast,
  IconArrow,
  IconBack,
  IconChevronDown,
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

// A date stays whole: on a narrow screen a line breaks between two of them, not inside one
const unbroken = (s) => s.replace(/ /g, '\u00a0');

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
      autoFocus={false} // the keyboard comes to the chosen day, not to the first of the five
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
            <Button loading={saving} disabled={confirmed && value === current} onClick={() => save(value)}>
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
            className="rounded-xl bg-field p-1.5"
          >
            {item.options.map((o) => (
              <label
                key={o.date}
                className={cn(
                  'flex min-h-12 items-center gap-3 rounded-lg px-2.5 py-1.5 transition-colors',
                  o.ok ? 'cursor-pointer hover:bg-card' : 'text-muted-foreground',
                  value === o.date && 'bg-card'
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
                  <span className="block text-[0.9375rem] font-medium leading-snug first-letter:uppercase">{fmtLongDate(o.date, lng)}</span>
                  <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">{hintOf(o)}</span>
                </span>
              </label>
            ))}
          </div>
          {confirmed && item.set_by && (
            <p className="px-1 text-[0.8125rem] text-muted-foreground">{t('calendar.fixedBy', { name: item.set_by })}</p>
          )}
        </div>
      )}
    </Dialog>
  );
}

/** One hijri month: when it began, and for the admin the way to say so. */
function MonthStart({ month, isAdmin, onChange }) {
  const { t, lng, monthName } = useCalendarLabels();
  const name = `${monthName(month.month)} ${month.year}`;
  const body = (
    <span className="min-w-0 flex-1">
      <span className="block text-[0.9375rem] font-medium leading-snug">{name}</span>
      <span className="block text-[0.8125rem] text-muted-foreground">
        <MetaParts
          parts={[
            t('calendar.monthStarts', { date: fmt(month.start, lng, { day: 'numeric', month: 'short' }) }),
            t(month.confirmed ? 'calendar.fixed' : 'calendar.computed'),
          ]}
        />
      </span>
    </span>
  );
  const box = 'flex min-h-14 w-full items-center gap-3 rounded-lg px-2.5 py-2';
  if (!isAdmin) return <div className={box}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onChange}
      title={t('calendar.changeStart', { month: monthName(month.month), year: month.year })}
      className={cn(box, 'focus-ring cursor-pointer text-start transition-colors hover:bg-accent')}
    >
      {body}
      <IconPencil className="size-4 shrink-0 text-muted-foreground" />
      <span className="sr-only">{t('calendar.changeStart', { month: monthName(month.month), year: month.year })}</span>
    </button>
  );
}

/** «Joumada ath-thania – Rajab 1448» beside the Gregorian month; opened, when each one began. */
function HijriMonths({ months, isAdmin, onChange, className }) {
  const { t, monthName } = useCalendarLabels();
  const [open, setOpen] = useState(false);
  // The year once, after the last month, unless the hijri year turns in between
  const names = months.map((m, i) => monthName(m.month) + (months[i + 1]?.year === m.year ? '' : ` ${m.year}`));
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className={cn(
          'focus-ring -mx-1.5 inline-flex min-h-11 min-w-0 cursor-pointer items-center gap-2 justify-self-start rounded-lg px-1.5 text-start text-sm leading-snug text-muted-foreground transition-colors hover:text-foreground sm:min-h-9',
          className
        )}
      >
        <span>
          {names.map((name, i) => (
            <Fragment key={name}>
              {i > 0 && ' – '}
              <bdi>{name}</bdi>
            </Fragment>
          ))}
        </span>
        {isAdmin ? <IconPencil className="size-3.5 shrink-0" /> : <IconChevronDown className="size-4 shrink-0" />}
      </PopoverTrigger>
      <PopoverContent aria-label={t('calendar.hijriMonths')} className="w-72 p-1.5">
        <p className="px-2.5 pt-2 pb-1 text-[0.8125rem] font-medium text-muted-foreground">{t('calendar.hijriMonths')}</p>
        {months.map((m) => (
          <MonthStart
            key={`${m.year}-${m.month}`}
            month={m}
            isAdmin={isAdmin}
            onChange={() => {
              setOpen(false);
              onChange(m);
            }}
          />
        ))}
      </PopoverContent>
    </Popover>
  );
}

const SESSION_KIND = { visit: 'session.kindVisit', leaders: 'session.kindLeaders', group: 'session.kindGroup' };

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

// A نشاط is a full dot, a religious event an open one: colour alone would not tell them apart
const DOTS = {
  holiday: 'size-2.5 rounded-[0.1875rem] bg-warning-line',
  session: 'size-1.5 rounded-full bg-primary',
  main: 'size-1.5 rounded-full ring-[1.5px] ring-inset ring-primary',
  other: 'size-1 rounded-full bg-input',
};
const Dot = ({ kind }) => <span aria-hidden="true" className={cn('shrink-0', DOTS[kind])} />;

function DayCell({ iso, hijri, holidays, sessions, events, selected, isToday, onSelect }) {
  const { t, lng, monthName, hijri: hijriLabel, holiday, event } = useCalendarLabels();
  const saturday = toDate(iso).getDay() === 6;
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
        'flex min-w-0 cursor-pointer flex-col items-center rounded-xl pt-1 pb-2 text-start transition-colors sm:min-h-29 sm:items-stretch sm:p-1.5',
        'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-1 focus-visible:outline-ring',
        // Saturday is the day of the أنشطة: its column stands out by itself
        holidays.length ? 'bg-warning-soft' : saturday ? 'bg-field' : 'hover:bg-accent/60'
      )}
    >
      <span className="flex flex-col items-center gap-1 sm:flex-row sm:items-start sm:justify-between">
        {/* Same today and same chosen day as in the date fields (shadcn/calendar) */}
        <span
          className={cn(
            'relative flex size-11 shrink-0 flex-col items-center justify-center gap-1 rounded-lg leading-none tabular-nums transition-colors',
            selected ? 'bg-foreground text-background' : isToday && 'bg-primary text-primary-foreground',
            isToday &&
              'after:absolute after:end-1 after:top-1 after:size-1.5 after:rounded-full after:bg-sun after:content-[""]'
          )}
        >
          <span className={cn('text-lg leading-none sm:text-xl sm:leading-none', saturday || selected || isToday ? 'font-semibold' : 'font-medium')}>
            {Number(iso.slice(8))}
          </span>
          {hijri && (
            <span
              className={cn(
                'text-xs leading-none',
                hijri.day === 1 ? 'font-semibold' : !selected && !isToday && 'text-muted-foreground'
              )}
            >
              {hijri.day}
            </span>
          )}
        </span>
        <span className="flex h-1.5 items-center justify-center gap-0.75 sm:h-auto sm:max-w-9 sm:flex-wrap sm:justify-end sm:gap-y-1.5 sm:pt-1.5">
          {/* One dot each: a full Saturday shows from afar. Past four, the first and their number */}
          {sessions.length > 4 ? (
            <>
              <Dot kind="session" />
              <span className="text-[0.6875rem] font-semibold leading-none tabular-nums">{sessions.length}</span>
            </>
          ) : (
            sessions.map((s) => <Dot key={s.id} kind="session" />)
          )}
          {main.length > 0 && <Dot kind="main" />}
          {events.length > main.length && (
            <span className="flex sm:hidden">
              <Dot kind="other" />
            </span>
          )}
          {rest > 0 && (
            <span dir="ltr" className="ms-0.5 hidden text-xs leading-none text-muted-foreground sm:inline">
              +{rest}
            </span>
          )}
        </span>
      </span>
      <span className="hidden min-w-0 flex-col gap-1 ps-1.5 pt-1.5 sm:flex">
        {hijri?.day === 1 && <span className="text-xs font-semibold">{monthName(hijri.month)}</span>}
        {sessions.length > 0 && (
          <span className="line-clamp-2 text-xs font-medium leading-snug">
            <bdi>{sessions.length === 1 ? sessions[0].title : sessionCount}</bdi>
          </span>
        )}
        {shown.map((n) => (
          <span
            key={n.key}
            className={cn(
              'text-xs leading-snug',
              shown.length > 1 ? 'line-clamp-2' : 'line-clamp-3',
              n.kind === 'holiday' ? 'font-medium text-warning' : 'text-muted-foreground'
            )}
          >
            <bdi>{n.label}</bdi>
          </span>
        ))}
      </span>
    </button>
  );
}

/** One نشاط of the chosen day, opening its page. */
function SessionLine({ s }) {
  const { t } = useCalendarLabels();
  const scopeOf = useSessionScope();
  const kind = SESSION_KIND[s.kind];
  const facts = [fmtTime(s.start_time), kind && t(kind), scopeOf(s), s.place?.trim(), s.leader].filter(Boolean);
  return (
    <Link
      to={`/sessions/${s.id}`}
      className="focus-ring flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-accent/40 focus-visible:[outline-offset:-2px]! sm:px-5"
    >
      <span className="flex h-6 w-2.5 shrink-0 items-center justify-center self-start">
        <Dot kind="session" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] sm:text-[0.9375rem]">
          <bdi>{s.title}</bdi>
        </span>
        {facts.length > 0 && (
          <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">
            <MetaParts parts={facts} />
          </span>
        )}
      </span>
      <IconArrow className="shrink-0 text-muted-foreground rtl:rotate-180" />
    </Link>
  );
}

/** «Nothing» is only said once the month has answered: until then, a line of its size. */
const Nothing = ({ loading, children }) => (
  <div className="px-4 pt-0.5 pb-3 text-sm text-muted-foreground sm:px-5">
    {loading ? <Skeleton className="my-0.5 h-4 w-40" /> : <p>{children}</p>}
  </div>
);

/** Everything of the chosen day, with the source's own text under each event. */
function DayPanel({ iso, hijri, holidays, sessions, events, loading, isAdmin, onChangeHoliday, headRef }) {
  const { t, lng, hijri: hijriLabel, holiday, event } = useCalendarLabels();
  return (
    <Card className="pb-2 xl:col-start-2">
      {/* Scrolled to, it leaves room for the first lines above the phone's tab bar */}
      <CardHeader ref={headRef} className="scroll-mt-5 scroll-mb-[calc(var(--bottomnav-h)+8rem)] gap-0.5 pb-1.5 sm:pb-1.5">
        <CardTitle className="first-letter:uppercase">{fmtLongDate(iso, lng)}</CardTitle>
        {hijri && <p className="text-[0.8125rem] text-muted-foreground">{hijriLabel(hijri)}</p>}
      </CardHeader>
      {holidays.length + sessions.length + events.length === 0 ? (
        <Nothing loading={loading}>{t('calendar.nothing')}</Nothing>
      ) : (
        <ul className="[--line-start:2.375rem] sm:[--line-start:2.625rem]">
          {holidays.map((h) => (
            <li key={`${h.key}${h.after ? 1 : 0}`} className={cn(ITEM_LINE, 'flex gap-3 px-4 py-2.5 sm:px-5')}>
              <span className="flex h-6 shrink-0 items-center">
                <Dot kind="holiday" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[1.0625rem] font-medium leading-snug sm:text-[0.9375rem]">{holiday(h)}</p>
                <p className="mt-0.5 text-[0.8125rem] leading-snug font-semibold text-warning">
                  <MetaParts parts={[t('calendar.publicHolidayLong'), h.estimated && t('calendar.estimated')]} />
                </p>
                {h.estimated && <p className="mt-1 text-[0.8125rem] leading-snug text-muted-foreground">{t('calendar.estimatedHint')}</p>}
                {isAdmin && h.options && (
                  <Button variant="secondary" size="sm" className="mt-2.5 mb-1" onClick={() => onChangeHoliday(h)}>
                    <IconPencil className="size-3.5" />
                    {t('calendar.changeDate')}
                  </Button>
                )}
              </div>
            </li>
          ))}
          {sessions.map((s) => (
            <li key={`s${s.id}`} className={ITEM_LINE}>
              <SessionLine s={s} />
            </li>
          ))}
          {events.map((e) => (
            <li key={e.id} className={cn(ITEM_LINE, 'flex gap-3 px-4 py-2.5 sm:px-5')}>
              <span className="flex h-6 w-2.5 shrink-0 items-center justify-center">
                <Dot kind={e.main ? 'main' : 'other'} />
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <p className={cn('text-[0.9375rem] leading-snug', e.main && 'font-medium')}>
                  <bdi>{event(e)}</bdi>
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

/** One thing of a day, behind the mark it has in the grid. */
const AgendaItem = ({ kind, children }) => (
  <span className="flex gap-2.5">
    <span className="flex h-5.25 w-2.5 shrink-0 items-center justify-center">
      <Dot kind={kind} />
    </span>
    <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
  </span>
);

/** The month's holidays, أنشطة and main events, day after day. */
function Agenda({ days, months, loading, onSelect }) {
  const { t, lng, monthName, holiday, event } = useCalendarLabels();
  const scopeOf = useSessionScope();
  return (
    <Card role="region" aria-labelledby="calendar-agenda" className="overflow-clip pb-2 xl:col-start-2">
      <CardHeader className="pb-1.5 sm:pb-1.5">
        <CardTitle id="calendar-agenda">{t('calendar.agenda')}</CardTitle>
      </CardHeader>
      {days.length === 0 ? (
        <Nothing loading={loading}>{t('calendar.agendaEmpty')}</Nothing>
      ) : (
        <ul className="[--line-start:4.5rem] sm:[--line-start:4.75rem]">
          {days.map(({ iso, holidays, sessions, main }) => {
            const h = hijriOf(months, iso);
            return (
              <li key={iso} className={ITEM_LINE}>
                <button
                  type="button"
                  onClick={() => onSelect(iso)}
                  className="focus-ring grid w-full cursor-pointer grid-cols-[2.75rem_minmax(0,1fr)] gap-3 px-4 py-3 text-start transition-colors hover:bg-accent/40 focus-visible:[outline-offset:-2px]! sm:px-5"
                >
                  <DayMark iso={iso} className="pt-0.5" />
                  <span className="min-w-0 space-y-1.5 text-[0.9375rem] leading-snug">
                    {h && (
                      <span className="block text-xs tabular-nums text-muted-foreground">
                        {h.day} {monthName(h.month)}
                      </span>
                    )}
                    {holidays.map((x) => (
                      <AgendaItem key={`${x.key}${x.after ? 1 : 0}`} kind="holiday">
                        <span className="flex flex-wrap items-baseline gap-x-2">
                          <span className="font-medium">{holiday(x)}</span>
                          <span className="text-[0.8125rem] font-semibold text-warning">
                            <MetaParts parts={[t('calendar.publicHoliday'), x.estimated && t('calendar.estimated')]} />
                          </span>
                        </span>
                      </AgendaItem>
                    ))}
                    {sessions.map((s) => (
                      <AgendaItem key={`s${s.id}`} kind="session">
                        <bdi className="font-medium">{s.title}</bdi>
                        {[fmtTime(s.start_time), scopeOf(s)].filter(Boolean).map((f) => (
                          <span key={f} className="text-[0.8125rem] text-muted-foreground">
                            <Sep />
                            <bdi className="whitespace-nowrap">{f}</bdi>
                          </span>
                        ))}
                      </AgendaItem>
                    ))}
                    {main.map((e) => (
                      <AgendaItem key={e.id} kind="main">
                        {event(e)}
                      </AgendaItem>
                    ))}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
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
    <div className="space-y-3.5 sm:space-y-4">
      <PageHeader
        title={t('calendar.title')}
        description={
          data
            ? t('calendar.today', { gregorian: unbroken(fmtLongDate(today, lng)), hijri: unbroken(hijriLabel(data.today)) })
            : fmtLongDate(today, lng)
        }
      />

      <DetailSheet className="max-sm:pt-3 xl:grid xl:grid-cols-[minmax(0,1fr)_22rem] xl:grid-rows-[auto_1fr] xl:items-start xl:gap-4 xl:space-y-0">
        {error ? (
          <ErrorState message={t('error.loadFailed')} onRetry={reload} retryLabel={t('error.retry')} />
        ) : (
          <>
            <Card
              className="px-2 pb-1 sm:px-4 sm:pt-4 sm:pb-4 xl:sticky xl:top-4 xl:col-start-1 xl:row-span-2 xl:row-start-1"
              aria-busy={loading}
            >
              {/* The month and its hijri months. On a phone each has its line, with at its end the
                  way to the next month, then the way back to today */}
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 px-2 pb-2 sm:flex sm:gap-x-3.5 sm:px-1.5 sm:pb-3">
                <h2
                  className="text-[1.375rem] font-semibold leading-tight tracking-[-0.018em] first-letter:uppercase sm:text-2xl"
                  aria-live="polite"
                >
                  {fmt(from, lng, { month: 'long', year: 'numeric' })}
                </h2>
                {data ? (
                  <HijriMonths
                    months={months}
                    isAdmin={isAdmin}
                    onChange={(item) => setChoice({ kind: 'month', item })}
                    className="max-sm:col-start-1 max-sm:row-start-2 max-sm:-mt-2"
                  />
                ) : (
                  <Skeleton className="mt-0.5 mb-2.5 h-6 w-48 max-sm:col-start-1 max-sm:row-start-2 sm:my-1.5" />
                )}
                {month !== today.slice(0, 7) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="-me-3 justify-self-end text-primary max-sm:col-start-2 max-sm:row-start-2 max-sm:-mt-2 sm:ms-auto sm:me-0"
                    onClick={() => select(today)}
                  >
                    {t('common.today')}
                  </Button>
                )}
                <div className={cn('-me-3 flex justify-self-end max-sm:col-start-2 max-sm:row-start-1 sm:-me-2', month === today.slice(0, 7) && 'sm:ms-auto')}>
                  <Button variant="ghost" size="icon" aria-label={t('common.previousMonth')} onClick={() => go(-1)}>
                    <IconBack className="rtl:rotate-180" />
                  </Button>
                  <Button variant="ghost" size="icon" aria-label={t('common.nextMonth')} onClick={() => go(1)}>
                    <IconBack className="ltr:rotate-180" />
                  </Button>
                </div>
              </div>

              {sessionList.error && (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2 pb-3 text-[0.8125rem] font-semibold text-warning sm:px-1.5">
                  {t('calendar.sessionsFailed')}
                  <Button variant="secondary" size="sm" onClick={() => sessionList.reload()}>
                    {t('error.retry')}
                  </Button>
                </div>
              )}

              <div aria-hidden="true" className="grid grid-cols-7 gap-0.5 pb-1.5 text-center text-xs text-muted-foreground sm:gap-1">
                {weekdays.map((d) => (
                  <span
                    key={d}
                    className={cn('truncate sm:ms-1.5 sm:w-11 sm:overflow-visible', toDate(d).getDay() === 6 && 'font-semibold text-foreground')}
                  >
                    {fmt(d, lng, { weekday: 'short' })}
                  </span>
                ))}
              </div>
              <div
                ref={gridRef}
                role="group"
                aria-label={fmt(from, lng, { month: 'long', year: 'numeric' })}
                onKeyDown={onKeyDown}
                className="grid grid-cols-7 gap-0.5 sm:gap-1"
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

              <ul className="flex flex-wrap gap-x-4 gap-y-1.5 px-2 pt-3 text-xs text-muted-foreground sm:px-1.5 sm:pt-4">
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
              loading={loading || sessionList.loading}
              isAdmin={isAdmin}
              onChangeHoliday={(item) => setChoice({ kind: 'holiday', item })}
            />
          </>
        )}

        {data && <Agenda days={agenda} months={months} loading={loading || sessionList.loading} onSelect={open} />}
        <p className="text-xs text-muted-foreground sm:px-1 xl:col-span-2">{t('calendar.source')}</p>
      </DetailSheet>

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
