import { displayError } from '../lib/errors';
import { Fragment, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, isFeminine, leaderFits } from '../api';
import { usePerms } from '../auth';
import { useBack, useFetch } from '../hooks';
import { avatarName, branchName, fmtAmount, fmtDate, fmtPhone, fmtTime, memberName, todayISO } from '../utils';
import { toDate } from '../lib/date';
import {
  CORE_STAFF,
  EXPENSE_CATEGORIES,
  STAFF_ROLES,
  chiefLabel,
  dayNumber,
  dueOf,
  eventPhase,
  eventScopeLabels,
  fmtDateRange,
  participantKind,
  participantName,
  payState,
  signed,
  staffRoleLabel,
} from '../lib/events';
import AmountInput from '../components/AmountInput';
import Combobox from '../components/Combobox';
import DatePicker from '../components/DatePicker';
import EventFormDialog from '../components/EventForm';
import FilterSelect from '../components/FilterSelect';
import SearchInput from '../components/SearchInput';
import SearchSelect from '../components/SearchSelect';
import TimePicker from '../components/TimePicker';
import { EntriesCard, EntryLine } from '../components/Entries';
import { UnderlineTabs, WhatsAppTile, telHref, waHref } from '../components/MemberParts';
import { DayBar, MEMBER_STATUSES, PresenceTick } from '../components/RollCall';
import AttachedFiles from '../components/AttachedFiles';
import { EventEvaluation } from '../components/SessionEvaluation';
import { EventSafetyTab, FormFooter, campHealthAlerts, readinessFacts } from '../components/CampSafety';
import ExportPdfButton from '../components/ExportPdfButton';
import { contactPhones, familyCount, remainingOf, unpaidFamilies, unpaidOf } from '../lib/campFile';
import { fmtScore } from '../lib/evaluations';
import { nameMatches, personMatches } from '../lib/nameSearch';
import {
  AddLine,
  Avatar,
  Button,
  Card,
  CardTitle,
  ChipRow,
  cn,
  DayMark,
  DetailHeader,
  DetailSheet,
  Dialog,
  EmptyState,
  ErrorState,
  Figure,
  Figures,
  HeaderAction,
  IconTile,
  Input,
  ITEM_LINE,
  Label,
  MetaParts,
  ProgressBar,
  SegmentedControl,
  Select,
  Sep,
  SheetTabs,
  SkeletonPage,
  Textarea,
  useConfirm,
  useToast,
  IconAlert,
  IconArrow,
  IconBack,
  IconCalendar,
  IconCalendarDays,
  IconChevronDown,
  IconCoins,
  IconHandHeart,
  IconMore,
  IconPencil,
  IconPhone,
  IconPin,
  IconPlus,
  IconReceipt,
  IconSchool,
  IconSearch,
  IconStar,
  IconTent,
  IconTrash,
  IconUsers,
  IconWallet,
  IconWhatsApp,
  IconX,
} from '../components/ui';

const TABS = ['program', 'staff', 'participants', 'safety', 'money', 'eval', 'files'];

// ar-LB: the Levantine month names (أيلول، تشرين…) the فوج uses, Latin digits
const intlLocale = (lng) => (lng === 'ar' ? 'ar-LB-u-nu-latn' : 'fr-FR');
const fmtDay = (iso, lng) =>
  new Intl.DateTimeFormat(intlLocale(lng), { weekday: 'long', day: 'numeric', month: 'long' })
    .format(toDate(iso))
    .replace(/[‎‏؜]/g, '');

// Every day of the event, first to last
function eventDays(ev) {
  const out = [];
  const d = toDate(ev.start_date);
  const last = toDate(ev.end_date);
  while (d <= last && out.length < 400) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    d.setDate(d.getDate() + 1);
  }
  return out;
}

// The server's refusals that read as something to fix, in words
function errorText(t, err) {
  const known = {
    forbidden_branch: 'session.forbiddenBranch',
    date_outside_event: 'event.errDateOutside',
    sessions_outside_dates: 'event.errSessionsOutside',
    staff_exists: 'event.errStaffExists',
  };
  return known[err.message] ? t(known[err.message]) : displayError(err);
}

const timeRange = (s) =>
  s.start_time && s.end_time ? `${fmtTime(s.start_time)} – ${fmtTime(s.end_time)}` : fmtTime(s.start_time);

// Name search that accepts the parts in any order — «سالم محمد» finds «محمد سالم» — and,
// like the عناصر list and the server, either script: «Mohamed» finds «محمد»
function nameMatcher(query) {
  if (!query.trim()) return () => true;
  return (p) => (p.guest_name ? nameMatches(query, [p.guest_name]) : personMatches(query, p));
}

// Each kind its drawing and its tint, on the tile at the head of the page
const KIND_TILE = {
  camp: { tint: 4, Icon: IconTent },
  course: { tint: 3, Icon: IconSchool },
  trip: { tint: 2, Icon: IconPin },
  other: { tint: 1, Icon: IconCalendarDays },
};

// «Dupliquer» — two stacked sheets, as on a séance
const IconCopy = ({ className }) => (
  <svg
    className={cn('h-4 w-4 shrink-0', className)}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <rect x="8" y="8" width="14" height="14" rx="2" />
    <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
  </svg>
);

// What names a part of the quiet line; a فرقة with its طلائع may wrap inside its own part
const ink = (text) => <span className="font-medium whitespace-normal text-foreground">{text}</span>;
// What is still to come in or to do: in amber, under the figure it is about
const owing = (text) => <span className="font-medium text-warning">{text}</span>;
// «1 présent sur 7»: the word follows the count, and the قسم
const presentOf = (t, g, count, total) => `${g('meeting.presentCount', { count })} ${t('session.ofTotal', { total })}`;

/**
 * Before anything else while the camp is not over: whose file holds a medical alert, and
 * what is missing to leave. Names only — the alert itself is read in «Préparation».
 */
function BeforeLeaving({ ev, t, onOpen }) {
  const alerts = campHealthAlerts(ev);
  const ready = readinessFacts(t, ev.readiness);
  const line = (tone, title, facts) => (
    <div className={cn('flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl px-4 py-3 text-sm font-medium', tone)}>
      <IconAlert className="h-5 w-5 shrink-0" />
      <p className="min-w-0 flex-1 basis-48 first-letter:uppercase">
        {title}
        {facts && (
          <span className="font-normal">
            <Sep />
            {facts}
          </span>
        )}
      </p>
      {onOpen && (
        <button
          type="button"
          onClick={onOpen}
          className="focus-ring ms-auto inline-flex min-h-11 cursor-pointer items-center rounded text-sm font-medium underline underline-offset-2 sm:min-h-0"
        >
          {t('safety.tab')}
        </button>
      )}
    </div>
  );
  return (
    <>
      {alerts.length > 0 &&
        line(
          'bg-destructive-soft text-destructive',
          `${t('safety.healthCampTitle')} (${alerts.length})`,
          <>
            {alerts.slice(0, 3).map((p, i) => (
              <Fragment key={p.id}>
                {i > 0 && t('member.listSep')}
                <bdi>{memberName(p)}</bdi>
              </Fragment>
            ))}
            {alerts.length > 3 && <span dir="ltr"> +{alerts.length - 3}</span>}
          </>
        )}
      {ready?.ready === false && line('bg-warning-soft text-warning', <MetaParts parts={ready.parts} />)}
    </>
  );
}

/**
 * The event's numbers: who takes part, what came in against what is expected, what
 * was given, what went out, and what is left. Money only for who may see amounts.
 */
function EventFigures({ ev, t, onTransferGain }) {
  const s = ev.summary;
  if (!s)
    return (
      <Figures>
        <Figure label={t('event.participants')} value={ev.participant_total} />
        <Figure label={t('event.sessions')} value={ev.sessions.length} />
      </Figures>
    );
  const pct = s.expected ? Math.round((100 * s.collected) / s.expected) : 0;
  const states = [
    s.paid && t('event.statePaidCount', { count: s.paid }),
    s.partial && t('event.statePartialCount', { count: s.partial }),
    s.unpaid && t('event.stateUnpaidCount', { count: s.unpaid }),
    s.exempt && t('event.stateExemptCount', { count: s.exempt }),
  ].filter(Boolean);
  // «مجّاني» only when it is: a camp with a fee and nobody on its list yet asks nothing
  // so far, it is not free
  const free = !(ev.fee > 0);
  // Money from the caisses gets its own figure once there is any
  const funds = s.funding_count > 0;
  return (
    // Five or six amounts in millions do not fit one strip below a wide screen: three a row.
    // A phone keeps who comes, what came in and the balance: the others head their own card
    // under «Finances», and the tabs come sooner
    <Figures className={funds ? 'sm:grid sm:grid-cols-3' : 'sm:max-xl:grid sm:max-xl:grid-cols-3'}>
      <Figure
        label={t('event.participants')}
        value={s.participants}
        context={states.length > 0 ? <MetaParts parts={states} /> : free && t('event.free')}
      />
      {/* The expected sum on its own line: «117,500 / 190,000» at this size breaks in two on a phone */}
      <Figure
        label={t('event.collected')}
        value={fmtAmount(s.collected)}
        context={
          s.expected > 0 ? (
            <MetaParts
              parts={[
                t('event.ofExpected', { amount: fmtAmount(s.expected) }),
                s.outstanding > 0
                  ? owing(t('event.outstandingShort', { amount: fmtAmount(s.outstanding) }))
                  : t('event.allCollected'),
              ]}
            />
          ) : (
            free && t('event.free')
          )
        }
      >
        {s.expected > 0 && <ProgressBar value={pct} label={t('event.collected')} className="h-1.5" />}
      </Figure>
      <Figure
        label={t('event.donations')}
        value={fmtAmount(s.donations)}
        context={t('event.donationCount', { count: s.donation_count })}
        className="max-sm:hidden"
      />
      {funds && (
        <Figure
          label={t('event.fromCaisses')}
          value={<span dir="ltr">{signed(s.funded - s.returned)}</span>}
          context={
            s.returned > 0 &&
            t('event.fundingTakenReturned', { taken: fmtAmount(s.funded), returned: fmtAmount(s.returned) })
          }
          className="max-sm:hidden"
        />
      )}
      <Figure
        label={t('event.expenses')}
        value={fmtAmount(s.expenses)}
        context={t('event.expenseCount', { count: s.expense_count })}
        className="max-sm:hidden"
      />
      {/* Last figure: the bottom line of the account, coloured only when it is short */}
      <Figure
        label={t('event.balance')}
        value={
          <span dir="ltr" className={s.balance < 0 ? 'text-destructive' : undefined}>
            {signed(s.balance)}
          </span>
        }
        context={
          s.outstanding > 0 ? (
            <>
              {t('event.projected')}{' '}
              <span dir="ltr" className="font-medium whitespace-nowrap tabular-nums">
                {/* Today's balance plus what is still owed: rebuilt from «expected», it left
                    out what a guest paid and what anyone paid above his share */}
                {signed(s.balance + s.outstanding)}
              </span>
            </>
          ) : (
            // An even account — nothing in, nothing out yet — is neither a surplus nor a deficit
            s.balance !== 0 && t(s.balance < 0 ? 'event.deficit' : 'event.surplus')
          )
        }
        wide
        className={funds ? undefined : 'sm:max-xl:col-span-2'}
      >
        {/* A gain with nothing left to collect goes to a caisse — the فرقة's or the فوج's */}
        {onTransferGain && s.balance > 0 && s.outstanding === 0 && (
          // White on a phone, where the figure itself is filled
          <Button
            size="sm"
            variant="secondary"
            onClick={onTransferGain}
            className="h-auto min-h-11 whitespace-normal text-start max-sm:bg-card sm:h-auto sm:min-h-8"
          >
            <IconWallet />
            {t('event.fundingTransferGain')}
          </Button>
        )}
      </Figure>
    </Figures>
  );
}

/** The quiet line under a name or a title */
const Quiet = ({ parts }) =>
  parts.some(Boolean) && (
    <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">
      <MetaParts parts={parts} />
    </span>
  );

/**
 * Who a participant is, under the name: فرقة and طليعة, قائد (قائدة in قسم الفتيات), or
 * ضيف. The فرقة is left out when every عنصر is from the same one: twelve «الكشافة» down a
 * list say nothing — nor does «قائد» under every name of the قادة's own group.
 */
function whoParts(p, { t, lng, section, showBranch = true, showGroup = true, showKind = true }) {
  const kind = participantKind(p);
  return [
    ...(kind === 'member'
      ? [showBranch && branchName(p, lng), showGroup && p.group_name, p.member_role && t(`resp.role.${p.member_role}`)]
      : [showKind && t(kind === 'leader' ? (isFeminine(section) ? 'event.kindLeaderF' : 'event.kindLeader') : 'event.kindGuest')]),
    p.status === 'inactive' && t('member.inactive'),
  ];
}

// More than one فرقة among the عناصر taking part: only then is the فرقة worth naming
const mixedBranches = (ev) => new Set(ev.participants.filter((p) => p.member_id).map((p) => p.branch_id)).size > 1;

// A list of people, its hairlines starting under the names; and the tap that covers a line
const PEOPLE_LIST = '[--line-start:4.25rem] sm:[--line-start:4.5rem]';
const ROW_TAP =
  'focus-ring absolute inset-x-1 inset-y-0.5 cursor-pointer rounded-xl transition-colors active:bg-field pointer-fine:hover:bg-accent/50';
// A search field, and a row of chips, that sit on a sheet: filled, not outlined
const ON_SHEET = '[&_input]:h-11 [&_input]:bg-field [&_input]:shadow-none [&_input]:inset-ring-0 sm:[&_input]:h-10';
const CHIPS_ON_SHEET = '[&>button[aria-pressed=false]]:bg-field';

/** One person on a line. `tap` covers it whole, so what is drawn over it lets the finger through. */
function PersonRow({ photo, face, name, quiet, tap, lit = true, children }) {
  return (
    <li className={cn(ITEM_LINE, 'flex min-h-15 items-center gap-3 px-4 py-1.5 sm:px-5')}>
      {tap}
      <Avatar
        photo={photo}
        name={face}
        className={cn(
          'pointer-events-none relative transition-[background-color,color,filter] duration-200',
          !lit && (photo ? 'opacity-70 grayscale' : 'bg-field text-muted-foreground')
        )}
      />
      <span className="pointer-events-none relative min-w-0 flex-1">
        <span
          aria-hidden={!!tap || undefined}
          className="block text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] sm:text-[0.9375rem]"
        >
          <bdi>{name}</bdi>
        </span>
        <Quiet parts={quiet} />
      </span>
      {children}
    </li>
  );
}

/* ============================================================
   البرنامج: الجلسات يومًا يومًا
   ============================================================ */

/** How the جلسة went: a thin bar, the excused in amber, the rest left as empty track — then in words. */
function SessionFigures({ marks, total, t, g }) {
  const count = (status) => marks.filter((a) => a.status === status).length;
  const share = (status) => ({ width: `${(100 * count(status)) / total}%` });
  return (
    <span className="col-start-2 block min-w-0 space-y-1.5 text-[0.8125rem] leading-snug tabular-nums text-muted-foreground sm:col-start-3">
      <span aria-hidden="true" className="flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-foreground/10">
        <span className="rounded-e-full bg-primary" style={share('present')} />
        {count('excused') > 0 && <span className="rounded-full bg-warning" style={share('excused')} />}
      </span>
      <span className="block">
        <MetaParts
          parts={[
            <span className="font-medium text-foreground">{presentOf(t, g, count('present'), total)}</span>,
            marks.length < total && t('event.unmarkedCount', { count: total - marks.length }),
          ]}
        />
      </span>
    </span>
  );
}

/**
 * The plan to read, then the program day after day, on the lines of the journal: the hours
 * lead, since at camp one looks for what comes next. A tap on a line takes its présence.
 */
function ProgramTab({ ev, t, g, lng, canEdit, onAdd, onEdit, onOpen, onEditPlan }) {
  const today = todayISO();
  const ids = new Set(ev.participants.map((p) => p.id));
  const total = ev.participants.length;
  // Beyond a week the month places a day better than its weekday
  const sub = dayNumber(ev, ev.end_date) > 7 ? 'month' : 'weekday';

  return (
    <>
      {ev.plan ? (
        <Card>
          <div className="flex items-center justify-between gap-3 px-4 pt-4 sm:px-5">
            <CardTitle>{t('event.plan')}</CardTitle>
            {canEdit && (
              <Button variant="ghost" size="sm" onClick={onEditPlan} className="-my-2 -me-3 text-primary">
                <IconPencil />
                {t('common.edit')}
              </Button>
            )}
          </div>
          {/* auto: an Arabic plan keeps its own direction on the French screen, and vice versa —
              no wider than its text, so a short one stays under its title */}
          <p
            dir="auto"
            className="w-fit max-w-prose px-4 pt-1.5 pb-4 text-[0.9375rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] sm:px-5"
          >
            {ev.plan}
          </p>
        </Card>
      ) : (
        canEdit && (
          <Card className="overflow-hidden py-1">
            <ul>
              <AddLine onClick={onEditPlan} hint={t('event.planHint')}>
                {t('event.addPlan')}
              </AddLine>
            </ul>
          </Card>
        )
      )}

      <Card className="overflow-hidden pb-2">
        {ev.sessions.length === 0 ? (
          <EmptyState
            icon={<IconCalendar className="h-6 w-6" />}
            title={t('event.noSessions')}
            action={
              canEdit && (
                <Button onClick={onAdd}>
                  <IconPlus />
                  {t('event.addSession')}
                </Button>
              )
            }
          >
            {t('event.noSessionsHint')}
          </EmptyState>
        ) : (
          <>
            <div className="px-4 pt-4 pb-1.5 sm:px-5">
              <CardTitle>{t('event.program')}</CardTitle>
              {total > 0 && (
                <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">{t('event.programHint')}</p>
              )}
            </div>
            <ul className="[--line-start:4.5rem] sm:[--line-start:5rem]">
              {ev.sessions.map((s, i) => {
                const repeat = i > 0 && ev.sessions[i - 1].date === s.date;
                const marks = ev.attendance.filter((a) => a.session_id === s.id && ids.has(a.participant_id));
                const time = timeRange(s);
                return (
                  <li key={s.id} className={cn(ITEM_LINE, 'flex items-start gap-1 px-4 py-3 sm:items-center sm:px-5')}>
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-label={[s.title, fmtDay(s.date, lng), time].filter(Boolean).join(', ')}
                      onClick={() => onOpen(s)}
                      className={ROW_TAP}
                    />
                    <span
                      className={cn(
                        'pointer-events-none relative grid min-w-0 flex-1 grid-cols-[2.75rem_minmax(0,1fr)] gap-x-3 gap-y-2 sm:items-center sm:gap-x-4',
                        marks.length > 0 && 'sm:grid-cols-[2.75rem_minmax(0,1fr)_14rem]'
                      )}
                    >
                      <span className="relative self-start pt-0.5">
                        <DayMark iso={s.date} sub={sub} repeat={repeat} />
                        {s.date === today && !repeat && <span aria-hidden="true" className="absolute end-0.5 top-0 size-1.5 rounded-full bg-sun" />}
                      </span>
                      <span className="min-w-0">
                        <span aria-hidden="true" className="block text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] sm:text-[0.9375rem]">
                          <bdi>{s.title}</bdi>
                        </span>
                        <Quiet
                          parts={[
                            // In the page's direction, so the first hour leads on both
                            time && ink(<span dir={lng === 'ar' ? 'rtl' : 'ltr'}>{time}</span>),
                            !repeat && (s.date === today ? ink(t('common.today')) : t('event.dayN', { n: dayNumber(ev, s.date) })),
                            s.responsible,
                          ]}
                        />
                        {s.notes && (
                          <span
                            dir="auto"
                            className="mt-1 block w-fit max-w-prose text-[0.8125rem] leading-relaxed whitespace-pre-line text-muted-foreground [overflow-wrap:anywhere]"
                          >
                            {s.notes}
                          </span>
                        )}
                        {total > 0 && marks.length === 0 && s.date <= today && (
                          <span className="mt-1 block text-[0.8125rem] font-semibold leading-snug text-warning">{t('session.notMarked')}</span>
                        )}
                      </span>
                      {marks.length > 0 && <SessionFigures marks={marks} total={total} t={t} g={g} />}
                    </span>
                    {canEdit && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => onEdit(s)}
                        className="relative -my-1 -me-2.5 shrink-0 text-muted-foreground"
                        aria-label={`${t('common.edit')} — ${s.title}`}
                        title={t('common.edit')}
                      >
                        <IconPencil />
                      </Button>
                    )}
                  </li>
                );
              })}
              {canEdit && <AddLine onClick={onAdd}>{t('event.addSession')}</AddLine>}
            </ul>
          </>
        )}
      </Card>
    </>
  );
}

/** Add or edit one جلسة of the program — its day is one of the event's days. */
function SessionDialog({ ev, session, open, onClose, onSaved, leaders, t, lng }) {
  const toast = useToast();
  const confirm = useConfirm();
  const blank = { title: '', date: ev.start_date, start_time: '', end_time: '', responsible: '', notes: '' };
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  // Every opening starts from the جلسة tapped, or from an empty one on day 1 — or on
  // today, when the event is under way
  useEffect(() => {
    if (!open) return;
    setError(null);
    const today = todayISO();
    setForm(
      session
        ? {
            title: session.title,
            date: session.date,
            start_time: session.start_time || '',
            end_time: session.end_time || '',
            responsible: session.responsible || '',
            notes: session.notes || '',
          }
        : { ...blank, date: today >= ev.start_date && today <= ev.end_date ? today : ev.start_date }
    );
  }, [open, session]); // eslint-disable-line react-hooks/exhaustive-deps

  const days = eventDays(ev);
  // A month-long دورة would make a long list: past a month, a calendar instead
  const pickFromList = days.length <= 31;

  async function save(e) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const body = {
        ...form,
        start_time: form.start_time || null,
        end_time: form.end_time || null,
        responsible: form.responsible || null,
        notes: form.notes || null,
      };
      const payload = session
        ? await api.put(`/events/${ev.id}/sessions/${session.id}`, body)
        : await api.post(`/events/${ev.id}/sessions`, body);
      onSaved(payload, session ? 'event.sessionUpdated' : 'event.sessionAdded');
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (
      !(await confirm({
        title: t('event.deleteSession'),
        message: t('event.deleteSessionConfirm', { title: session.title }),
        confirmLabel: t('common.delete'),
      }))
    )
      return;
    try {
      onSaved(await api.del(`/events/${ev.id}/sessions/${session.id}`), 'event.sessionDeleted');
    } catch (err) {
      toast.error(errorText(t, err));
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t(session ? 'event.editSession' : 'event.addSession')}
      footer={
        <FormFooter
          form="event-session-form"
          error={error}
          saving={saving}
          onCancel={onClose}
          start={session && <RemoveAction label={t('common.delete')} onClick={remove} />}
        />
      }
    >
      <form id="event-session-form" onSubmit={save} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="es_title">{t('event.sessionTitle')}</Label>
          <Input
            id="es_title"
            required
            maxLength={200}
            autoComplete="off"
            placeholder={t('event.sessionTitleHint')}
            value={form.title}
            onChange={set('title')}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="es_date">{t('event.day')}</Label>
          {pickFromList ? (
            <Select id="es_date" required value={form.date} onChange={set('date')}>
              {days.map((d, i) => (
                <option key={d} value={d}>
                  {`${t('event.dayN', { n: i + 1 })} — ${fmtDay(d, lng)}`}
                </option>
              ))}
            </Select>
          ) : (
            <DatePicker id="es_date" required clearable={false} value={form.date} onChange={set('date')} />
          )}
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="es_start">{t('event.startTime')}</Label>
            <TimePicker id="es_start" value={form.start_time} onChange={set('start_time')} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="es_end">{t('event.endTime')}</Label>
            <TimePicker id="es_end" value={form.end_time} onChange={set('end_time')} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="es_resp">{t('event.responsible')}</Label>
          {/* قائد of the قسم, or a trainer from outside the فوج typed by hand */}
          <Combobox
            id="es_resp"
            maxLength={120}
            placeholder={t('event.responsibleHint')}
            value={form.responsible}
            options={leaders.filter((l) => leaderFits(l, ev.section) && l.status === 'active').map((l) => memberName(l))}
            onChange={set('responsible')}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="es_notes">{t('event.sessionNotes')}</Label>
          <Textarea id="es_notes" rows={4} maxLength={4000} value={form.notes} onChange={set('notes')} />
        </div>
      </form>
    </Dialog>
  );
}

// «who» filter values: '' everyone, 'b:<id>' the عناصر of a فرقة, the قادة, the ضيوف
const whoMatch = (who) => (p) =>
  !who ||
  (who === 'leaders'
    ? participantKind(p) === 'leader'
    : who === 'guests'
      ? participantKind(p) === 'guest'
      : participantKind(p) === 'member' && `b:${p.branch_id}` === who);

// «group» filter values: '' every طليعة, '<id>', 'none' = بلا طليعة. A طليعة is of عناصر only.
const groupMatch = (group) => (p) =>
  !group || (participantKind(p) === 'member' && (group === 'none' ? !p.group_id : String(p.group_id) === group));

/**
 * حضور جلسة: the call of a جلسة, taken like a نشاط's. A tap anywhere on the line says
 * «here», a second one «absent»; «excused» waits behind the line's own button. The screen
 * goes first and the server follows (a refusal rolls it back).
 * The list narrows to a فرقة, its طلائع, the قادة or the ضيوف; the bulk buttons then
 * mark only what is shown.
 */
function AttendanceDialog({ ev, session, open, onClose, onMark, canMark, onAddPeople, t, g, lng }) {
  const confirm = useConfirm();
  const [query, setQuery] = useState('');
  // Kept from one جلسة to the next: a قائد marks his own فرقة, session after session
  const [who, setWho] = useState('');
  const [group, setGroup] = useState('');
  const [busy, setBusy] = useState(false);
  // The one whose three states are open
  const [picked, setPicked] = useState(null);
  useEffect(() => {
    if (open) setQuery('');
  }, [open, session?.id]);
  if (!session) return <Dialog open={false} onClose={onClose} title="" />;

  const statusOf = new Map(
    ev.attendance.filter((a) => a.session_id === session.id).map((a) => [a.participant_id, a.status])
  );
  const people = ev.participants;
  const members = people.filter((p) => participantKind(p) === 'member');
  const count = (st) => people.filter((p) => statusOf.get(p.id) === st).length;
  const marked = people.filter((p) => statusOf.has(p.id)).length;
  const [absent, excused] = [count('absent'), count('excused')];

  // Who: each فرقة in the server's order, then the قادة and the ضيوف — only what is there
  const branchRows = [...new Map(members.map((p) => [p.branch_id, p])).values()];
  const whoOptions = [
    ...branchRows.map((p) => ({ value: `b:${p.branch_id}`, label: branchName(p, lng) })),
    { value: 'leaders', label: g('event.group_leader') },
    { value: 'guests', label: t('event.group_guest') },
  ]
    .map((o) => ({ ...o, count: people.filter(whoMatch(o.value)).length }))
    .filter((o) => o.count > 0);
  const whoNow = whoOptions.some((o) => o.value === who) ? who : '';
  const whoChips = whoOptions.length > 1 ? [{ value: '', label: t('member.tabAll'), count: people.length }, ...whoOptions] : null;

  // طلائع once the list is a single فرقة — the one picked, or the only one taking part.
  // Across فرق they would pile up, and two «طليعة 1» could not be told apart.
  const branchId = whoNow.startsWith('b:') ? Number(whoNow.slice(2)) : !whoNow && branchRows.length === 1 ? branchRows[0].branch_id : null;
  const pool = branchId === null ? [] : members.filter((p) => p.branch_id === branchId);
  const groups = [...new Map(pool.filter((p) => p.group_id).map((p) => [p.group_id, p.group_name])).entries()]
    .map(([id, name]) => ({ value: String(id), label: name, count: pool.filter((p) => p.group_id === id).length }))
    .sort((a, b) => a.label.localeCompare(b.label, lng));
  const unassigned = pool.filter((p) => !p.group_id).length;
  const groupChips = groups.length
    ? [
        { value: '', label: t('member.allGroups'), count: pool.length },
        ...groups,
        ...(unassigned ? [{ value: 'none', label: t('member.noGroup'), count: unassigned }] : []),
      ]
    : null;
  const groupNow = groupChips?.some((c) => c.value === group) ? group : '';

  const shown = people.filter((p) => whoMatch(whoNow)(p) && groupMatch(groupNow)(p) && nameMatcher(query)(p));
  const untouched = shown.filter((p) => !statusOf.has(p.id));
  const filtered = !!(whoNow || groupNow || query.trim());
  const showBranch = mixedBranches(ev) && !branchId;
  const hasToolbar = people.length > 8 || whoChips || groupChips;
  const wordOf = (status) => t(MEMBER_STATUSES.find((s) => s.value === status)?.key || 'session.unmarked');
  const restLabel = (status) => t(status === 'present' ? 'session.markRestPresent' : 'session.markRestAbsent', { count: untouched.length });
  const person = picked && people.find((p) => p.id === picked);

  function pickWho(v) {
    setWho(v);
    setGroup('');
  }
  function clearFilters() {
    setQuery('');
    setWho('');
    setGroup('');
  }

  async function markRest(status) {
    // The count, not «الجميع»: with a فرقة picked, «everyone» would read as the whole camp
    const label = restLabel(status);
    const ok = await confirm({
      title: label,
      message: t(status === 'present' ? 'event.markShownPresentConfirm' : 'event.markShownAbsentConfirm'),
      destructive: false,
      confirmLabel: label,
    });
    if (!ok) return;
    setBusy(true);
    await onMark(
      session.id,
      untouched.map((p) => ({ participant_id: p.id, status }))
    );
    setBusy(false);
  }

  const description = [
    t('event.dayN', { n: dayNumber(ev, session.date) }),
    fmtDay(session.date, lng),
    timeRange(session),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    // No focus on the search box at opening: on a phone it would cover the list with the keyboard
    <Dialog
      open={open}
      onClose={onClose}
      title={session.title}
      description={description}
      size="lg"
      autoFocus={false}
      footer={
        canMark &&
        people.length > 0 && (
          // Always there, so the list does not jump under the finger with the last name marked.
          // The buttons say how many they touch: what the filters show, nothing hidden
          <div className="flex items-center gap-3">
            <p className="me-auto min-w-0 text-sm leading-snug tabular-nums">
              {untouched.length ? t('event.markRest', { count: untouched.length }) : t('session.marked', { marked, total: people.length })}
            </p>
            <div className="flex gap-2">
              {untouched.length ? (
                <>
                  <Button variant="outline" loading={busy} aria-label={restLabel('present')} onClick={() => markRest('present')}>
                    {t('event.restPresent', { count: untouched.length })}
                  </Button>
                  <Button variant="outline" loading={busy} aria-label={restLabel('absent')} onClick={() => markRest('absent')}>
                    {t('event.restAbsent', { count: untouched.length })}
                  </Button>
                </>
              ) : (
                <Button variant="outline" onClick={onClose}>
                  {t('common.close')}
                </Button>
              )}
            </div>
          </div>
        )
      }
    >
      {people.length === 0 ? (
        <EmptyState
          icon={<IconUsers className="h-6 w-6" />}
          title={t('event.noParticipants')}
          action={
            onAddPeople && (
              <Button onClick={onAddPeople}>
                <IconPlus />
                {t('event.addParticipants')}
              </Button>
            )
          }
        >
          {t('event.attendanceNeedsPeople')}
        </EmptyState>
      ) : (
        <>
          <p className="text-[1.625rem] font-semibold tracking-[-0.025em] tabular-nums" aria-live="polite">
            {presentOf(t, g, count('present'), people.length)}
          </p>
          <DayBar value={(100 * marked) / people.length} label={t('session.attendance')} className="mt-3" />
          <p className="mt-3 mb-2 min-h-5 text-[0.8125rem] leading-snug text-muted-foreground">
            <MetaParts
              parts={[
                absent > 0 && g('meeting.absentCount', { count: absent }),
                excused > 0 && g('session.excusedCount', { count: excused }),
                marked < people.length && t('event.unmarkedCount', { count: people.length - marked }),
              ]}
            />
          </p>

          {/* Search and filters stay in sight while the list scrolls under them: with
              forty names, going back up to switch فرقة would cost the whole list.
              --gutter: the chips slide to the edges of the sheet, as they do on a page.
              One pixel over the top edge: flush with it, a sliver of the names showed above */}
          {hasToolbar && (
            <div className="sticky -top-[1.0625rem] z-10 -mx-4 space-y-2 bg-card px-4 py-2 [--gutter:1rem] sm:-top-[1.3125rem] sm:-mx-5 sm:px-5 sm:[--gutter:0px]">
              {people.length > 8 && (
                <div className={ON_SHEET}>
                  <SearchInput
                    value={query}
                    onChange={setQuery}
                    autoFocusHotkey={false}
                    placeholder={t('event.searchParticipant')}
                  />
                </div>
              )}
              {whoChips && (
                <ChipRow label={t('event.filterPeople')} options={whoChips} value={whoNow} onChange={pickWho} className={CHIPS_ON_SHEET} />
              )}
              {groupChips && (
                <ChipRow label={t('session.filterByGroup')} options={groupChips} value={groupNow} onChange={setGroup} className={CHIPS_ON_SHEET} />
              )}
            </div>
          )}

          {/* While narrowed, the list keeps its room: a dialog that shrank around one name
              would re-centre and slide the next chip from under the finger */}
          <div className={cn(filtered && 'min-h-[50dvh]')}>
            {shown.length === 0 ? (
              <EmptyState
                icon={<IconSearch className="h-6 w-6" />}
                title={t('common.noResults')}
                action={
                  filtered && (
                    <Button variant="secondary" onClick={clearFilters}>
                      {t('common.clearFilters')}
                    </Button>
                  )
                }
              />
            ) : (
              <ul className={cn(PEOPLE_LIST, '-mx-4 sm:-mx-5')}>
                {shown.map((p) => {
                  const status = statusOf.get(p.id) ?? null;
                  const here = status === 'present';
                  const name = participantName(p);
                  return (
                    <PersonRow
                      key={p.id}
                      photo={p.photo}
                      face={p.guest_name || avatarName(p)}
                      name={name}
                      quiet={whoParts(p, { t, lng, section: ev.section, showBranch, showGroup: !groupNow || groupNow === 'none' })}
                      // The face lights up once its owner is here
                      lit={here}
                      tap={
                        canMark && (
                          <button
                            type="button"
                            aria-pressed={here}
                            aria-label={`${name}, ${wordOf(status)}`}
                            onClick={() => onMark(session.id, [{ participant_id: p.id, status: here ? 'absent' : 'present' }])}
                            className={ROW_TAP}
                          />
                        )
                      }
                    >
                      {canMark && (
                        <button
                          type="button"
                          onClick={() => setPicked(p.id)}
                          aria-haspopup="dialog"
                          aria-label={`${t('session.attendance')} — ${name}`}
                          className="focus-ring relative -mx-1 flex h-11 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                        >
                          <IconMore className="size-5" />
                        </button>
                      )}
                      {/* «Absent» in words: an empty ring is someone not called yet */}
                      {status === 'absent' || status === 'excused' ? (
                        <span
                          aria-hidden={canMark || undefined}
                          className={cn(
                            'pointer-events-none relative shrink-0 rounded-full px-3 py-1.5 text-[0.8125rem] font-semibold leading-tight',
                            status === 'excused' ? 'bg-warning-soft text-warning' : 'bg-field text-muted-foreground'
                          )}
                        >
                          {t(status === 'excused' ? 'session.excusedShort' : 'session.absent')}
                        </span>
                      ) : canMark || here ? (
                        <PresenceTick on={here} className="pointer-events-none" />
                      ) : (
                        <span className="shrink-0 text-[0.8125rem] text-muted-foreground">{wordOf(status)}</span>
                      )}
                      {!canMark && here && <span className="sr-only">{wordOf(status)}</span>}
                    </PersonRow>
                  );
                })}
              </ul>
            )}
          </div>

          <Dialog
            open={!!person}
            onClose={() => setPicked(null)}
            title={person ? <bdi>{participantName(person)}</bdi> : ''}
            description={session.title}
            size="sm"
            autoFocus={false}
            guard={false}
          >
            {person && (
              <SegmentedControl
                className="flex w-full"
                label={participantName(person)}
                value={statusOf.get(person.id) ?? null}
                onChange={(status) => {
                  onMark(session.id, [{ participant_id: person.id, status }]);
                  setPicked(null);
                }}
                options={MEMBER_STATUSES.map((s) => ({ ...s, label: t(s.key) }))}
              />
            )}
          </Dialog>
        </>
      )}
    </Dialog>
  );
}

/* ============================================================
   الهيئة القيادية
   ============================================================ */

/**
 * Who holds what in the camp: قائد المخيم first, then each post. The usual posts stand
 * as empty places until someone holds them, so the قائد sees at a glance what is left
 * to fill; the others appear once added. A name leads to its file, where its phone is.
 */
function StaffTab({ ev, t, canEdit, canLeaders, onAssign, onEdit, onEditChief }) {
  const rows = [
    {
      key: 'chief',
      label: chiefLabel(t, ev.kind, ev.section),
      person: ev.leader_id ? { leader_id: ev.leader_id, name: ev.leader_name } : null,
      edit: onEditChief,
    },
  ];
  for (const role of STAFF_ROLES) {
    const held = ev.staff.filter((st) => st.role === role);
    for (const st of held)
      rows.push({
        key: st.id,
        label: staffRoleLabel(t, st.role, st.title, ev.section),
        person: { leader_id: st.leader_id, name: st.leader_id ? memberName(st) : st.name, photo: st.photo, outside: !st.leader_id },
        edit: () => onEdit(st),
      });
    if (!held.length && CORE_STAFF.includes(role))
      rows.push({ key: role, label: staffRoleLabel(t, role, null, ev.section), person: null, edit: () => onAssign(role) });
  }
  // A post still empty is something to do until the camp is over, not after
  const over = eventPhase(ev, todayISO()) === 'past';

  return (
    <Card className="overflow-hidden py-2">
      <ul aria-label={t('event.tabStaff')} className={PEOPLE_LIST}>
        {rows.map(({ key, label, person, edit }) => {
          if (!person)
            return (
              <li key={key} className={cn(ITEM_LINE, 'flex min-h-15 items-center gap-3 px-4 py-1.5 sm:px-5')}>
                {canEdit && <button type="button" aria-haspopup="dialog" aria-label={t('event.assignRole', { role: label })} onClick={edit} className={ROW_TAP} />}
                <span aria-hidden="true" className="pointer-events-none relative grid size-10 shrink-0 place-items-center rounded-full bg-field text-muted-foreground">
                  {canEdit ? <IconPlus /> : '—'}
                </span>
                <span className="pointer-events-none relative min-w-0 flex-1">
                  <span className="block text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] sm:text-[0.9375rem]">{label}</span>
                  <span
                    className={cn('mt-0.5 block text-[0.8125rem] leading-snug', over ? 'text-muted-foreground' : 'font-semibold text-warning')}
                  >
                    {t('event.unassigned')}
                  </span>
                </span>
                {canEdit && (
                  <span aria-hidden="true" className="pointer-events-none relative shrink-0 text-sm font-semibold text-primary">
                    {t('event.assign')}
                  </span>
                )}
              </li>
            );
          const to = person.leader_id && canLeaders ? `/leaders/${person.leader_id}` : null;
          return (
            <PersonRow
              key={key}
              photo={person.photo}
              face={person.name}
              name={person.name}
              quiet={[label, person.outside && t('event.outside')]}
              tap={to && <Link to={to} aria-label={person.name} className={ROW_TAP} />}
            >
              {canEdit && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={edit}
                  aria-haspopup="dialog"
                  aria-label={`${t('common.edit')} — ${label}`}
                  title={t('common.edit')}
                  className="relative -me-2.5 shrink-0 text-muted-foreground"
                >
                  <IconPencil />
                </Button>
              )}
            </PersonRow>
          );
        })}
        {canEdit && <AddLine onClick={() => onAssign(null)}>{t('event.addStaff')}</AddLine>}
      </ul>
    </Card>
  );
}

function StaffDialog({ ev, staff, presetRole, open, onClose, onSaved, leaders, t }) {
  const toast = useToast();
  const confirm = useConfirm();
  const blank = { role: 'gathering', title: '', mode: 'leader', leader_id: '', name: '' };
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const fem = isFeminine(ev.section);
  const g = (key) => t(fem ? [`${key}F`, key] : key);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm(
      staff
        ? {
            role: staff.role,
            title: staff.title || '',
            mode: staff.leader_id ? 'leader' : 'outside',
            leader_id: staff.leader_id ? String(staff.leader_id) : '',
            name: staff.name || '',
          }
        : { ...blank, role: presetRole || 'gathering' }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, staff, presetRole]);

  // The قادة of the camp's قسم; an archived one stays on the post he already held
  const leaderOptions = leaders
    .filter((l) => leaderFits(l, ev.section) && (l.status === 'active' || l.id === staff?.leader_id))
    .map((l) => ({ value: l.id, label: memberName(l) }));

  async function save(e) {
    e.preventDefault();
    setError(null);
    if (form.mode === 'leader' && !form.leader_id) return setError(g('event.pickLeader'));
    setSaving(true);
    try {
      const body = {
        role: form.role,
        title: form.role === 'other' ? form.title : null,
        leader_id: form.mode === 'leader' ? Number(form.leader_id) : null,
        name: form.mode === 'outside' ? form.name : null,
      };
      const res = staff
        ? await api.put(`/events/${ev.id}/staff/${staff.id}`, body)
        : await api.post(`/events/${ev.id}/staff`, body);
      onSaved(res, 'event.staffSaved');
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    const role = staffRoleLabel(t, staff.role, staff.title, ev.section);
    if (
      !(await confirm({
        title: t('event.removeStaff'),
        message: t('event.removeStaffConfirm', { name: staff.leader_id ? memberName(staff) : staff.name, role }),
        confirmLabel: t('event.removeStaff'),
      }))
    )
      return;
    try {
      onSaved(await api.del(`/events/${ev.id}/staff/${staff.id}`), 'event.staffRemoved');
    } catch (err) {
      toast.error(errorText(t, err));
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      // Named after the post being filled — «تعيين أمين الإعلام» — and following the pick
      title={
        staff
          ? t('event.editStaff')
          : form.role === 'other'
            ? t('event.addStaff')
            : t('event.assignRole', { role: staffRoleLabel(t, form.role, null, ev.section) })
      }
      footer={
        <FormFooter
          form="event-staff-form"
          error={error}
          saving={saving}
          onCancel={onClose}
          start={staff && <RemoveAction label={t('event.removeStaff')} onClick={remove} />}
        />
      }
    >
      <form id="event-staff-form" onSubmit={save} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="st_role">{t('event.staffRole')}</Label>
          <Select id="st_role" value={form.role} onChange={set('role')}>
            {STAFF_ROLES.map((r) => (
              <option key={r} value={r}>
                {r === 'other' ? t('event.role_other') : staffRoleLabel(t, r, null, ev.section)}
              </option>
            ))}
          </Select>
        </div>
        {form.role === 'other' && (
          <div className="space-y-1.5">
            <Label htmlFor="st_title">{t('event.staffTitle')}</Label>
            <Input
              id="st_title"
              required
              maxLength={80}
              autoComplete="off"
              placeholder={t('event.staffTitleHint')}
              value={form.title}
              onChange={set('title')}
            />
          </div>
        )}
        <div className="space-y-1.5">
          <Label>{t('event.staffWho')}</Label>
          <SegmentedControl
            className="w-full"
            label={t('event.staffWho')}
            value={form.mode}
            onChange={(v) => setForm((f) => ({ ...f, mode: v }))}
            options={[
              { value: 'leader', label: g('event.personLeader') },
              { value: 'outside', label: t('event.personOutside') },
            ]}
          />
        </div>
        {form.mode === 'leader' ? (
          <SearchSelect
            id="st_leader"
            value={form.leader_id}
            onChange={set('leader_id')}
            options={leaderOptions}
            placeholder={g('event.pickLeader')}
            searchPlaceholder={t('session.searchLeader')}
            emptyLabel={t('member.noListValue')}
            ariaLabel={g('event.pickLeader')}
          />
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="st_name">{t('event.staffName')}</Label>
            <Input id="st_name" required maxLength={120} autoComplete="off" value={form.name} onChange={set('name')} />
            <p className="text-xs text-muted-foreground">{t('event.staffOutsideHint')}</p>
          </div>
        )}
      </form>
    </Dialog>
  );
}

/* ============================================================
   المشاركون و الدفع
   ============================================================ */

// A free event has no payment on every line, unless some money was recorded anyway
const asksMoney = (ev) => ev.fee > 0 || ev.participants.some((p) => p.paid !== null || p.amount_due !== null);
// A guest is never charged: nothing to show or to record for him, unless he gave something
const neverCharged = (p, ev) => !!p.guest_name && payState(p, ev) === 'free';
// The file of who takes part, for an account that may open it; a guest has none
const fileOf = (p, links) =>
  p.member_id && links.members ? `/members/${p.member_id}` : p.leader_id && links.leaders ? `/leaders/${p.leader_id}` : null;

const PAY_WORD = { unpaid: 'event.notPaid', exempt: 'event.exempt', free: 'event.free' };

/** His payment in words, for the line's own label and for the account that only reads it */
function payWords(p, ev, t, g) {
  const state = payState(p, ev);
  if (PAY_WORD[state]) return g(PAY_WORD[state]);
  const paid = t('event.paidAmount', { amount: fmtAmount(p.paid) });
  return state === 'partial'
    ? `${paid} · ${t('event.outstandingShort', { amount: fmtAmount(remainingOf(p, ev)) })}`
    : paid;
}

/**
 * What he paid, at the end of his line, and the roll call's tick, lit once he owes nothing.
 * Nothing paid stays quiet: on a camp's first day it is nearly everyone.
 */
function PayEnd({ p, ev, t, g, ring, hidden }) {
  const state = payState(p, ev);
  const owes = state === 'unpaid' || state === 'partial';
  return (
    <span aria-hidden={hidden || undefined} className="pointer-events-none relative flex shrink-0 items-center gap-3 text-end">
      {PAY_WORD[state] ? (
        <span className="text-[0.8125rem] text-muted-foreground">{g(PAY_WORD[state])}</span>
      ) : (
        <span className="text-[0.9375rem] font-medium leading-snug tabular-nums">
          {fmtAmount(p.paid)}
          {owes && (
            <span className="block text-[0.8125rem] text-warning">
              {t('event.outstandingShort', { amount: fmtAmount(remainingOf(p, ev)) })}
            </span>
          )}
        </span>
      )}
      {(state === 'paid' || (ring && owes)) && <PresenceTick on={state === 'paid'} />}
    </span>
  );
}

const PAY_FILTERS = ['unpaid', 'partial', 'paid', 'exempt'];

/**
 * The list, taken like a roll call: one line a person, his payment at its end, and a tap
 * anywhere on it opens what this account can do for him. Where it can do nothing, the line
 * leads to his file; where it has not even that, it is only read.
 */
function ParticipantsTab({ ev, t, g, lng, canEdit, canPay, canFees, showPay, links, onAdd, onOpen, onRestore, onRemind }) {
  const [query, setQuery] = useState('');
  const [payFilter, setPayFilter] = useState('');
  const people = ev.participants;
  const match = nameMatcher(query);
  const filtered = people.filter((p) => match(p) && (!payFilter || payState(p, ev) === payFilter));
  const payTabs = PAY_FILTERS.map((s) => ({
    value: s,
    label: t(`event.state_${s}`),
    count: people.filter((p) => payState(p, ev) === s).length,
  })).filter((o) => o.count > 0 || o.value === payFilter);
  const groups = ['member', 'leader', 'guest']
    .map((kind) => ({ kind, rows: filtered.filter((p) => participantKind(p) === kind) }))
    .filter((x) => x.rows.length > 0);
  const hidden = ev.participant_total - people.length;
  const showBranch = mixedBranches(ev);
  // E2 : qui doit encore, et la feuille de relance avec les téléphones des parents
  const unpaid = showPay ? unpaidOf(ev) : [];
  const unpaidTotal = unpaid.reduce((n, p) => n + remainingOf(p, ev), 0);

  // Said even over an empty list: the camp may have people, only not of these فرق
  const others = hidden > 0 && (
    <p className="px-4 pt-3 text-[0.8125rem] leading-snug text-muted-foreground sm:px-5">{t('event.ownBranchesOnly', { count: hidden })}</p>
  );

  return (
    <Card className="pb-2">
      {people.length === 0 && others}
      {people.length === 0 ? (
        <EmptyState
          icon={<IconUsers className="h-6 w-6" />}
          title={t('event.noParticipants')}
          action={
            canEdit && (
              <Button onClick={onAdd}>
                <IconPlus />
                {t('event.addParticipants')}
              </Button>
            )
          }
        >
          {t('event.noParticipantsHint')}
        </EmptyState>
      ) : (
        <>
          <div className="flex items-center gap-2 px-4 pt-4 sm:justify-between sm:px-5">
            <SearchInput
              value={query}
              onChange={setQuery}
              autoFocusHotkey={false}
              placeholder={t('event.searchParticipant')}
              className={cn('min-w-0 sm:max-w-xs', ON_SHEET)}
            />
            {canEdit && (
              <HeaderAction variant="secondary" icon={<IconPlus />} label={t('event.addParticipants')} onClick={onAdd} className="max-sm:size-12" />
            )}
          </div>
          {showPay && payTabs.length > 0 && (
            <SheetTabs
              label={t('event.payment')}
              value={payFilter}
              onChange={setPayFilter}
              options={[{ value: '', label: t('member.tabAll'), count: people.length }, ...payTabs]}
            />
          )}
          {unpaid.length > 0 && (
            <div className="mx-4 mt-2 flex flex-wrap items-center gap-1 rounded-xl bg-field py-2 ps-4 pe-2 sm:mx-5">
              <p className="min-w-0 flex-1 text-[0.9375rem] font-semibold tabular-nums text-warning max-sm:basis-full max-sm:pt-1">
                {t('campFile.unpaidLine', { amount: fmtAmount(unpaidTotal), count: familyCount(unpaid) })}
              </p>
              <Button size="sm" variant="ghost" onClick={onRemind} className="max-sm:-ms-3.5">
                <IconPhone />
                {t('campFile.remind')}
              </Button>
              <ExportPdfButton kind="event-unpaid" id={ev.id} variant="ghost" />
            </div>
          )}
          {others}
          {groups.length === 0 && <EmptyState icon={<IconSearch className="h-6 w-6" />} title={t('common.noResults')} />}
          {groups.map(({ kind, rows }) => (
            <section key={kind}>
              <h3 className="px-4 pt-5 pb-1 text-sm font-semibold sm:px-5">
                {kind === 'leader' ? g('event.group_leader') : t(`event.group_${kind}`)}
                <span className="ms-1.5 text-[0.8125rem] font-medium tabular-nums text-muted-foreground">{rows.length}</span>
              </h3>
              <ul className={PEOPLE_LIST}>
                {rows.map((p) => {
                  const charged = showPay && !neverCharged(p, ev);
                  const records = charged && canPay;
                  const to = fileOf(p, links);
                  const label = [participantName(p), charged && payWords(p, ev, t, g)].filter(Boolean).join(', ');
                  // Attended out of the جلسات marked for him — one nobody marked yet says nothing
                  const marks = ev.attendance.filter((a) => a.participant_id === p.id);
                  return (
                    <PersonRow
                      key={p.id}
                      photo={p.photo}
                      face={p.guest_name || avatarName(p)}
                      name={participantName(p)}
                      quiet={[
                        ...whoParts(p, { t, lng, section: ev.section, showBranch, showKind: false }),
                        marks.length > 0 &&
                          g('event.attended', { present: marks.filter((a) => a.status === 'present').length, total: marks.length }),
                      ]}
                      tap={
                        records || canEdit ? (
                          <button type="button" aria-haspopup="dialog" aria-label={label} onClick={() => onOpen(p)} className={ROW_TAP} />
                        ) : (
                          to && <Link to={to} aria-label={label} className={ROW_TAP} />
                        )
                      }
                    >
                      {charged && <PayEnd p={p} ev={ev} t={t} g={g} ring={records} hidden={records || canEdit || !!to} />}
                    </PersonRow>
                  );
                })}
              </ul>
            </section>
          ))}
        </>
      )}
      <WithdrawnParticipants
        ev={ev}
        t={t}
        lng={lng}
        canEdit={canEdit}
        canFees={canFees}
        links={links}
        showBranch={showBranch}
        onRestore={onRestore}
      />
    </Card>
  );
}

/**
 * من أُزيل من اللائحة: لم يشارك، و ملفّه يقول ذلك. زرّ واحد يعيده بدفعه و حضوره كما كانا — لمن
 * أُزيل خطأً. Folded away: it is the exception, not the list.
 */
function WithdrawnParticipants({ ev, t, lng, canEdit, canFees, links, showBranch, onRestore }) {
  const rows = ev.withdrawn || [];
  if (rows.length === 0) return null;
  return (
    <details className="group mt-3">
      <summary className="focus-ring flex min-h-13 cursor-pointer select-none list-none items-center gap-1.5 border-t border-border px-4 py-2.5 text-sm font-semibold transition-colors hover:bg-accent/40 focus-visible:[outline-offset:-2px]! sm:px-5 [&::-webkit-details-marker]:hidden">
        {t('event.withdrawn')}
        <span className="text-[0.8125rem] font-medium tabular-nums text-muted-foreground">{rows.length}</span>
        <IconChevronDown className="ms-auto text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <p className="px-4 pt-1 pb-2 text-[0.8125rem] leading-snug text-muted-foreground sm:px-5">{t('event.withdrawnHint')}</p>
      <ul className={PEOPLE_LIST}>
        {rows.map((p) => {
          const name = participantName(p);
          const to = fileOf(p, links);
          return (
            <PersonRow
              key={p.id}
              photo={p.photo}
              face={avatarName(p)}
              lit={false}
              name={name}
              quiet={[
                ...whoParts(p, { t, lng, section: ev.section, showBranch }),
                // Who took him off and when — and the payment that no longer counts, until he is back
                p.withdrawn_by && t('event.withdrawnBy', { name: p.withdrawn_by, date: fmtDate(p.withdrawn_at) }),
                canFees && p.paid > 0 && t('event.withdrawnPaid', { amount: fmtAmount(p.paid) }),
              ]}
              tap={to && <Link to={to} aria-label={name} className={ROW_TAP} />}
            >
              {canEdit && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="relative shrink-0"
                  onClick={() => onRestore(p)}
                  aria-label={t('event.restoreParticipant', { name })}
                >
                  {t('event.restore')}
                </Button>
              )}
            </PersonRow>
          );
        })}
      </ul>
    </details>
  );
}

/**
 * إضافة مشاركين: عناصر الفرق المعنية، قادة القسم، و ضيوف بأسمائهم. Three lists in one
 * dialog, one save — a camp is usually filled in a single sitting.
 */
function AddParticipantsDialog({ ev, open, onClose, onAdded, t, lng }) {
  const candidates = useFetch(open ? `/events/${ev.id}/candidates` : null, { skip: !open });
  const [mode, setMode] = useState('member');
  const [members, setMembers] = useState([]);
  const [leaders, setLeaders] = useState([]);
  const [guests, setGuests] = useState([]);
  const [guestInput, setGuestInput] = useState('');
  const [query, setQuery] = useState('');
  const [branch, setBranch] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setMode('member');
    setMembers([]);
    setLeaders([]);
    setGuests([]);
    setGuestInput('');
    setQuery('');
    setBranch('');
    setError(null);
  }, [open]);

  const data = candidates.data || { members: [], leaders: [] };
  const match = nameMatcher(query);
  const poolBranches = [...new Map(data.members.map((m) => [m.branch_id, m])).values()];
  // Ticked rows never hide behind a search: a selection must not look lost
  const shownMembers = data.members.filter(
    (m) => (!branch || m.branch_id === Number(branch)) && (members.includes(m.id) || match(m))
  );
  const shownLeaders = data.leaders.filter((l) => leaders.includes(l.id) || match(l));
  const pendingGuest = guestInput.trim().replace(/\s+/g, ' ');
  const guestList = pendingGuest && !guests.includes(pendingGuest) ? [...guests, pendingGuest] : guests;
  const total = members.length + leaders.length + guestList.length;

  const toggle = (setter) => (id) => setter((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));
  // اختيار الكل only touches the rows on screen
  function toggleAll(rows, picked, setter) {
    const ids = rows.map((r) => r.id);
    const all = ids.length > 0 && ids.every((id) => picked.includes(id));
    setter((xs) => (all ? xs.filter((x) => !ids.includes(x)) : [...new Set([...xs, ...ids])]));
  }

  function addGuest() {
    if (!pendingGuest) return;
    setGuests((g) => (g.includes(pendingGuest) ? g : [...g, pendingGuest]));
    setGuestInput('');
  }

  async function save() {
    setError(null);
    setSaving(true);
    try {
      const payload = await api.post(`/events/${ev.id}/participants`, {
        member_ids: members,
        leader_ids: leaders,
        guest_names: guestList,
      });
      onAdded(payload, total);
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setSaving(false);
    }
  }

  const picker = (rows, picked, setter, line, empty) => {
    const allPicked = rows.length > 0 && rows.every((r) => picked.includes(r.id));
    if (rows.length === 0)
      return (
        <p className="rounded-xl bg-field px-4 py-3 text-sm text-muted-foreground">
          {query ? t('common.noResults') : empty}
        </p>
      );
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[0.8125rem] text-muted-foreground tabular-nums">
            {t('session.selectedCount', { count: picked.length })}
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="-my-1 -me-2 px-2 text-primary"
            aria-pressed={allPicked}
            onClick={() => toggleAll(rows, picked, setter)}
          >
            {t(allPicked ? 'common.clearSelection' : 'common.selectAll')}
          </Button>
        </div>
        <div className="max-h-[45dvh] overflow-y-auto rounded-xl bg-field p-1.5">
          {rows.map((r) => (
            <label
              key={r.id}
              className={cn(
                'flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-card',
                picked.includes(r.id) && 'bg-card'
              )}
            >
              <input type="checkbox" checked={picked.includes(r.id)} onChange={() => toggle(setter)(r.id)} />
              <span className="min-w-0 flex-1">
                <span className="block text-[0.9375rem] font-medium leading-snug [overflow-wrap:anywhere]">
                  <bdi>{memberName(r)}</bdi>
                </span>
                {line && <Quiet parts={line(r)} />}
              </span>
            </label>
          ))}
        </div>
      </div>
    );
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('event.addParticipants')}
      size="lg"
      footer={
        <div className="space-y-2">
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          )}
          <div className="flex gap-2 sm:justify-end">
            <Button variant="outline" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button onClick={save} loading={saving} disabled={total === 0} className="max-sm:flex-1">
              {total > 0 ? t('event.addCount', { count: total }) : t('event.addParticipants')}
            </Button>
          </div>
        </div>
      }
    >
      {candidates.error ? (
        <ErrorState message={t('error.loadFailed')} onRetry={candidates.reload} retryLabel={t('error.retry')} />
      ) : (
        <div className="space-y-4">
          <SegmentedControl
            label={t('event.addParticipants')}
            value={mode}
            onChange={(v) => {
              setMode(v);
              setQuery('');
            }}
            className="flex w-full"
            options={[
              { value: 'member', label: `${t('event.group_member')}${members.length ? ` · ${members.length}` : ''}` },
              {
                value: 'leader',
                label: `${t(isFeminine(ev.section) ? 'event.group_leaderF' : 'event.group_leader')}${leaders.length ? ` · ${leaders.length}` : ''}`,
              },
              { value: 'guest', label: `${t('event.group_guest')}${guestList.length ? ` · ${guestList.length}` : ''}` },
            ]}
          />
          {mode !== 'guest' && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <SearchInput
                value={query}
                onChange={setQuery}
                autoFocusHotkey={false}
                placeholder={t(mode === 'member' ? 'session.searchMember' : 'session.searchLeader')}
                className={ON_SHEET}
              />
              {mode === 'member' && poolBranches.length > 1 && (
                <FilterSelect
                  value={branch}
                  onChange={setBranch}
                  allLabel={t('member.allBranches')}
                  ariaLabel={t('member.branch')}
                  className="sm:w-auto sm:min-w-40"
                  options={poolBranches.map((m) => ({ value: m.branch_id, label: branchName(m, lng) }))}
                />
              )}
            </div>
          )}
          {candidates.loading ? (
            <div className="space-y-2" aria-busy="true">
              <div className="skeleton h-12 rounded-xl" />
              <div className="skeleton h-12 rounded-xl" />
              <div className="skeleton h-12 rounded-xl" />
            </div>
          ) : mode === 'member' ? (
            picker(
              shownMembers,
              members,
              setMembers,
              (m) => [poolBranches.length > 1 && branchName(m, lng), m.group_name],
              t('event.noMoreMembers')
            )
          ) : mode === 'leader' ? (
            picker(shownLeaders, leaders, setLeaders, null, t('event.noMoreLeaders'))
          ) : (
            <div className="space-y-3">
              <div className="flex gap-2">
                <Input
                  autoComplete="off"
                  maxLength={120}
                  aria-label={t('session.guestPlaceholder')}
                  placeholder={t('session.guestPlaceholder')}
                  value={guestInput}
                  onChange={(e) => setGuestInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addGuest();
                    }
                  }}
                />
                <Button variant="secondary" onClick={addGuest} disabled={!pendingGuest} className="shrink-0">
                  <IconPlus />
                  {t('session.addGuest')}
                </Button>
              </div>
              {guests.length > 0 ? (
                <ul className="flex flex-wrap gap-2">
                  {guests.map((name) => (
                    <li key={name} className="inline-flex items-center rounded-xl bg-field ps-4 text-sm font-medium">
                      <bdi>{name}</bdi>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground"
                        onClick={() => setGuests((g) => g.filter((x) => x !== name))}
                        aria-label={`${t('common.delete')} — ${name}`}
                      >
                        <IconX className="h-3.5 w-3.5" />
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">{t('event.guestsHint')}</p>
              )}
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}

/**
 * One person of the list. ما دفعه حتى الآن first (تراكمي — دفعة ثانية تُكتب مجموعًا)، ثم لمن
 * ينظّم المخيم ما يُطلب منه: قيمة الاشتراك، أو معفى، أو مبلغ خاص. Then his file, and the way
 * off the list. An account that may not record payments reads what he paid instead.
 */
function ParticipantDialog({ ev, participant: p, open, onClose: close, onSaved, onRemove, canEdit, canPay, showPay, links, t, g, lng }) {
  const toast = useToast();
  // The receipt goes with the dialog: the next one, often another child of the same camp
  // paid right after, must not open for a moment on this one's family
  const onClose = () => {
    setDone(null);
    close();
  };
  const [paid, setPaid] = useState('');
  const [dueMode, setDueMode] = useState('fee');
  const [custom, setCustom] = useState('');
  const [saving, setSaving] = useState(false);
  // Once money came in and the family has a number: the receipt, one tap away
  // ({ amount, left, phones }), as for the monthly dues
  const [done, setDone] = useState(null);

  useEffect(() => {
    if (!open || !p) return;
    const due = dueOf(p, ev);
    // Most pay the whole amount at once: the field opens on it, a confirmation away
    setPaid(p.paid !== null && p.paid !== undefined ? String(p.paid) : due > 0 ? String(due) : '');
    setDueMode(p.amount_due === null || p.amount_due === undefined ? 'fee' : p.amount_due === 0 ? 'exempt' : 'custom');
    setCustom(p.amount_due ? String(p.amount_due) : '');
    setDone(null);
  }, [open, p]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!p) return <Dialog open={false} onClose={onClose} title="" />;
  const name = participantName(p);
  const charged = showPay && !neverCharged(p, ev);
  const records = charged && canPay;
  const to = fileOf(p, links);
  // A guest is never charged: nothing «to pay in full» for him
  const nextDue = p.guest_name ? 0 : dueMode === 'exempt' ? 0 : dueMode === 'custom' ? Number(custom) || 0 : (ev.fee ?? 0);
  // What the amount typed comes to: a second instalment is added by hand to the first, so
  // the field says what this one brings and what is left — before saving, not after
  const before = p.paid ?? 0;
  const typed = paid.trim() === '' ? 0 : Number(paid);
  const added = Number.isFinite(typed) ? typed - before : 0;
  const leftAfter = nextDue - typed;
  const preview =
    Number.isFinite(typed) && (typed > 0 || before > 0)
      ? [
          before > 0 && added > 0 && t('event.payDelta', { amount: fmtAmount(added) }),
          nextDue > 0 &&
            (leftAfter > 0
              ? t('event.outstandingShort', { amount: fmtAmount(leftAfter) })
              : leftAfter === 0
                ? t('event.paySettled')
                : t('event.payOver', { amount: fmtAmount(-leftAfter) })),
        ]
      : [];

  async function save(e) {
    e.preventDefault();
    const raw = paid.trim();
    const amount = raw === '' ? null : Number(raw);
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) return;
    const body = { paid: amount };
    if (canEdit) {
      const due = dueMode === 'fee' ? null : dueMode === 'exempt' ? 0 : Number(custom);
      if (dueMode === 'custom' && (!custom.trim() || !Number.isFinite(due) || due < 0)) return;
      if (due !== (p.amount_due ?? null)) body.amount_due = due;
    }
    setSaving(true);
    try {
      const res = await api.put(`/events/${ev.id}/participants/${p.id}`, body);
      onSaved(res);
      const after = res.participant;
      const received = (after.paid ?? 0) - before;
      // The parents' (or the قائد's) numbers come only to an account that may see them
      const phones = contactPhones(after).slice(0, 2);
      if (received > 0 && phones.length > 0) setDone({ amount: received, left: remainingOf(after, ev), phones });
      else onClose();
    } catch (err) {
      toast.error(errorText(t, err));
    } finally {
      setSaving(false);
    }
  }

  if (done) {
    const text = [
      t('campFile.receiptMessage', { amount: fmtAmount(done.amount), name, title: ev.title }),
      done.left > 0 && t('dues.waReceiptLeft', { amount: fmtAmount(done.left) }),
    ]
      .filter(Boolean)
      .join(' ');
    return (
      <Dialog
        open={open}
        onClose={onClose}
        title={<bdi>{name}</bdi>}
        autoFocus={false}
        footer={
          <div className="flex sm:justify-end">
            <Button variant="outline" onClick={onClose} className="max-sm:flex-1">
              {t('common.close')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl bg-success-soft px-4 py-3" role="status">
            <IconCoins className="mt-px size-5 shrink-0 text-success" />
            <div className="min-w-0">
              <p className="text-[0.9375rem] font-semibold text-success">
                {t('campFile.receiptSaved', { amount: fmtAmount(done.amount) })}
              </p>
              <p className="mt-0.5 text-sm">
                {done.left > 0 ? t('event.outstandingShort', { amount: fmtAmount(done.left) }) : t('event.paySettled')}
              </p>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">{t('campFile.receiptHint')}</p>
          <ul className="space-y-2">
            {done.phones.map((ph) => (
              <li key={ph.number}>
                <a
                  href={`${waHref(ph.number)}?text=${encodeURIComponent(text)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t('campFile.receiptTo', { number: fmtPhone(ph.number) })}
                  className="focus-ring flex min-h-14 items-center gap-3 rounded-xl bg-field px-3.5 py-2 transition-colors hover:bg-whatsapp/15"
                >
                  <IconWhatsApp className="size-6 shrink-0 text-whatsapp" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[0.9375rem] font-semibold leading-snug">{t('dues.sendReceipt')}</span>
                    <Quiet parts={[<span dir="ltr" className="tabular-nums">{fmtPhone(ph.number)}</span>, ph.mother && t('member.motherShort')]} />
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={<bdi>{name}</bdi>}
      description={
        <MetaParts
          parts={[
            ...whoParts(p, { t, lng, section: ev.section, showBranch: mixedBranches(ev) }),
            charged && !p.guest_name && t('event.dueLine', { amount: fmtAmount(dueOf(p, ev)) }),
          ]}
        />
      }
      // The amount is already there: on a phone the keyboard would only hide the rest
      autoFocus={records && !window.matchMedia?.('(pointer: coarse)').matches}
      footer={
        records && (
          <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
            <Button variant="outline" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="event-payment-form" loading={saving}>
              {t('common.save')}
            </Button>
          </div>
        )
      }
    >
      <div className="space-y-5">
        {records ? (
          <form id="event-payment-form" onSubmit={save} className="space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor="ep_paid">{t('event.paidLabel')}</Label>
              <AmountInput
                id="ep_paid"
                placeholder={g('event.notPaid')}
                value={paid}
                onChange={(e) => setPaid(e.target.value)}
                aria-describedby="ep_paid_preview ep_paid_hint"
              />
              {/* Always in the page, so a reader hears it change as the amount is typed */}
              <p
                id="ep_paid_preview"
                aria-live="polite"
                className={cn(
                  'min-h-5 text-sm font-medium tabular-nums',
                  nextDue > 0 && leftAfter < 0
                    ? 'text-warning'
                    : nextDue > 0 && leftAfter === 0
                      ? 'text-success'
                      : 'text-muted-foreground'
                )}
              >
                <MetaParts parts={preview} />
              </p>
              <div className="flex flex-wrap gap-2">
                {nextDue > 0 && (
                  <Button variant="secondary" size="sm" onClick={() => setPaid(String(nextDue))}>
                    {t('event.payFull', { amount: fmtAmount(nextDue) })}
                  </Button>
                )}
                <Button variant="secondary" size="sm" onClick={() => setPaid('')}>
                  {g('event.notPaid')}
                </Button>
              </div>
              <p id="ep_paid_hint" className="pt-0.5 text-xs text-muted-foreground">
                {t('event.paidHint')}
              </p>
            </div>
            {canEdit && (
              <div className="space-y-1.5">
                <Label>{t('event.dueLabel')}</Label>
                <SegmentedControl
                  label={t('event.dueLabel')}
                  value={dueMode}
                  onChange={setDueMode}
                  className="flex w-full"
                  options={[
                    { value: 'fee', label: ev.fee ? t('event.dueStandard') : t('event.free') },
                    { value: 'exempt', label: g('event.exempt') },
                    { value: 'custom', label: t('event.dueCustom') },
                  ]}
                />
                {dueMode === 'custom' && (
                  <AmountInput
                    aria-label={t('event.dueCustom')}
                    value={custom}
                    onChange={(e) => setCustom(e.target.value)}
                    required
                  />
                )}
                <p className="text-xs text-muted-foreground">{t('event.dueHint')}</p>
              </div>
            )}
            {p.recorded_by && p.paid_at && (
              <p className="text-xs text-muted-foreground">
                {t('event.recordedBy', { name: p.recorded_by, date: fmtDate(p.paid_at.slice(0, 10)) })}
              </p>
            )}
          </form>
        ) : (
          charged && (
            <p className="flex min-h-13 items-center justify-between gap-3 rounded-xl bg-field px-3.5 text-sm">
              {t('event.payment')}
              <span className="text-end font-semibold tabular-nums">{payWords(p, ev, t, g)}</span>
            </p>
          )
        )}
        {(to || canEdit) && (
          <div className="divide-y divide-border rounded-xl bg-field text-sm font-semibold">
            {to && (
              <Link
                to={to}
                className="focus-ring flex min-h-12 items-center justify-between gap-3 rounded-xl px-3.5 transition-colors hover:bg-secondary"
              >
                {t(p.member_id ? 'session.openFile' : 'memberForms.openProfile')}
                <IconArrow className="text-muted-foreground rtl:-scale-x-100" />
              </Link>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={() => onRemove(p)}
                className="focus-ring flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3.5 text-start text-destructive transition-colors hover:bg-destructive-soft"
              >
                {t('event.removeParticipant')}
                <IconX />
              </button>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

/* ============================================================
   المالية: المصاريف، التبرعات، الصناديق — the same lines as a نشاط's money (Entries.jsx)
   ============================================================ */

// «Supprimer» at the start of a window's footer: its word where there is room for it
const RemoveAction = ({ label, onClick }) => (
  <HeaderAction variant="destructive-ghost" icon={<IconTrash />} label={label} onClick={onClick} className="-ms-2" />
);

function ExpensesCard({ ev, t, canWrite, onAdd, onEdit }) {
  const list = ev.expenses || [];
  const byCategory = EXPENSE_CATEGORIES.map((c) => ({
    c,
    sum: list.filter((x) => x.category === c).reduce((n, x) => n + x.amount, 0),
  }))
    .filter((r) => r.sum > 0)
    .sort((a, b) => b.sum - a.sum);

  return (
    <EntriesCard
      title={t('event.expenses')}
      count={list.length}
      total={fmtAmount(list.reduce((n, x) => n + x.amount, 0))}
      hint={t(canWrite ? 'event.noExpensesHint' : 'event.noExpenses')}
      note={byCategory.length > 1 && <MetaParts parts={byCategory.map((r) => `${t(`event.cat_${r.c}`)} ${fmtAmount(r.sum)}`)} />}
      add={canWrite ? [[t('event.addExpense'), onAdd]] : []}
    >
      {list.map((x) => (
        <EntryLine
          key={x.id}
          onOpen={canWrite ? () => onEdit(x) : null}
          label={`${t('common.edit')} — ${x.label} ${fmtAmount(x.amount)}`}
          tint={1}
          icon={<IconReceipt />}
          title={x.label}
          meta={[t(`event.cat_${x.category}`), x.date && fmtDate(x.date), x.paid_by && t('event.paidByLine', { name: x.paid_by })]}
          amount={fmtAmount(x.amount)}
        />
      ))}
    </EntriesCard>
  );
}

function ExpenseDialog({ ev, expense, open, onClose, onSaved, t }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [form, setForm] = useState({ label: '', amount: '', category: 'other', date: '', paid_by: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm(
      expense
        ? {
            label: expense.label,
            amount: String(expense.amount),
            category: expense.category,
            date: expense.date || '',
            paid_by: expense.paid_by || '',
          }
        : { label: '', amount: '', category: 'other', date: todayISO(), paid_by: '' }
    );
  }, [open, expense]);

  async function save(e) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const body = { ...form, amount: Number(form.amount), date: form.date || null, paid_by: form.paid_by || null };
      const res = expense
        ? await api.put(`/events/${ev.id}/expenses/${expense.id}`, body)
        : await api.post(`/events/${ev.id}/expenses`, body);
      onSaved(res, expense ? 'event.expenseUpdated' : 'event.expenseAdded');
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (
      !(await confirm({
        title: t('event.deleteExpense'),
        message: t('event.deleteExpenseConfirm', { label: expense.label, amount: fmtAmount(expense.amount) }),
        confirmLabel: t('common.delete'),
      }))
    )
      return;
    try {
      onSaved(await api.del(`/events/${ev.id}/expenses/${expense.id}`), 'event.expenseDeleted');
    } catch (err) {
      toast.error(errorText(t, err));
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t(expense ? 'event.editExpense' : 'event.addExpense')}
      footer={
        <FormFooter
          form="event-expense-form"
          error={error}
          saving={saving}
          onCancel={onClose}
          start={expense && <RemoveAction label={t('common.delete')} onClick={remove} />}
        />
      }
    >
      <form id="event-expense-form" onSubmit={save} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="ex_label">{t('event.expenseLabel')}</Label>
          <Input
            id="ex_label"
            required
            maxLength={200}
            autoComplete="off"
            placeholder={t('event.expenseLabelHint')}
            value={form.label}
            onChange={set('label')}
          />
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ex_amount">{t('event.amount')}</Label>
            <AmountInput
              id="ex_amount"
              required
              value={form.amount}
              onChange={set('amount')}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ex_cat">{t('event.category')}</Label>
            <Select id="ex_cat" value={form.category} onChange={set('category')}>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`event.cat_${c}`)}
                </option>
              ))}
            </Select>
          </div>
          {/* The whole width on a phone: half of it cut the date to «16/10/20…» beside its
              clear button, and «paid by» to half its hint */}
          <div className="col-span-2 space-y-1.5 sm:col-span-1">
            <Label htmlFor="ex_date">{t('common.date')}</Label>
            <DatePicker id="ex_date" value={form.date} onChange={set('date')} />
          </div>
          <div className="col-span-2 space-y-1.5 sm:col-span-1">
            <Label htmlFor="ex_by">{t('event.paidBy')}</Label>
            <Input
              id="ex_by"
              maxLength={120}
              autoComplete="off"
              placeholder={t('event.paidByHint')}
              value={form.paid_by}
              onChange={set('paid_by')}
            />
          </div>
        </div>
      </form>
    </Dialog>
  );
}

// The caisse a line comes from or goes to: the فوج's, or a فرقة's
const caisseName = (f, t, lng) => (f.branch_id ? branchName(f, lng) : t('treasury.groupShort'));
const withSign = (n) => (n < 0 ? `−${fmtAmount(-n)}` : fmtAmount(n));

/**
 * Money between the فوج's caisses and this event: taken from the group's or a فرقة's
 * caisse for it, or handed back once it is over. Each line is in that caisse too.
 * Written by whoever holds the caisse (`ev.funding_boxes`).
 */
function FundingsCard({ ev, t, lng, onAdd, onEdit }) {
  const list = ev.fundings || [];
  const boxes = ev.funding_boxes || [];
  const sum = (direction) => list.reduce((n, f) => n + (f.direction === direction ? f.amount : 0), 0);
  const taken = sum('to_event');
  const returned = sum('from_event');
  return (
    <EntriesCard
      title={t('event.fundings')}
      count={list.length}
      total={signed(taken - returned)}
      note={returned > 0 && t('event.fundingTakenReturned', { taken: fmtAmount(taken), returned: fmtAmount(returned) })}
      hint={t('event.fundingsHint')}
      add={
        boxes.length > 0
          ? [
              [t('event.fundingTake'), () => onAdd('to_event')],
              [t('event.fundingReturn'), () => onAdd('from_event')],
            ]
          : []
      }
    >
      {list.map((f) => {
        const into = f.direction === 'to_event';
        const title = t(into ? 'event.fundingFromRow' : 'event.fundingToRow', { name: caisseName(f, t, lng) });
        return (
          <EntryLine
            key={f.id}
            onOpen={boxes.some((b) => b.key === f.box) ? () => onEdit(f) : null}
            label={`${t('common.edit')} — ${title} ${fmtAmount(f.amount)}`}
            tint={3}
            icon={<IconWallet />}
            title={title}
            meta={[fmtDate(f.date), f.label, f.created_by && t('treasury.recordedBy', { name: f.created_by })]}
            amount={
              <span className={into ? 'text-success' : undefined}>
                {into ? '+' : '−'}
                {fmtAmount(f.amount)}
              </span>
            }
          />
        );
      })}
    </EntriesCard>
  );
}

/**
 * Taking money from a caisse for the event, or handing it back to one: which caisse,
 * how much, which day. Taking says what the caisse keeps after.
 */
function FundingDialog({ ev, funding, direction, open, onClose, onSaved, t, lng }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [form, setForm] = useState({ box: '', amount: '', date: '', label: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const boxes = ev.funding_boxes || [];
  const dir = funding?.direction || direction;

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (funding) {
      setForm({ box: funding.box, amount: String(funding.amount), date: funding.date, label: funding.label || '' });
      return;
    }
    // A camp of one فرقة is first paid for by that فرقة's caisse
    const own = boxes.find((b) => b.branch_id && ev.branch_ids?.length === 1 && b.branch_id === ev.branch_ids[0]);
    // Handing money to a caisse: the camp's gain, ready to be sent whole
    const gain = dir === 'from_event' && ev.summary?.balance > 0 ? String(ev.summary.balance) : '';
    setForm({ box: (own || boxes[0])?.key || '', amount: gain, date: todayISO(), label: '' });
  }, [open, funding]); // eslint-disable-line react-hooks/exhaustive-deps -- the caisses on opening

  async function save(e) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const body = {
        direction: dir,
        box: form.box,
        amount: Number(form.amount),
        date: form.date,
        label: form.label.trim() || null,
      };
      const res = funding
        ? await api.put(`/events/${ev.id}/fundings/${funding.id}`, body)
        : await api.post(`/events/${ev.id}/fundings`, body);
      onSaved(res, funding ? 'event.fundingUpdated' : 'event.fundingAdded');
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (
      !(await confirm({
        title: t('event.fundingEdit'),
        message: t('event.deleteFundingConfirm', { amount: fmtAmount(funding.amount) }),
        confirmLabel: t('common.delete'),
      }))
    )
      return;
    try {
      onSaved(await api.del(`/events/${ev.id}/fundings/${funding.id}`), 'event.fundingDeleted');
    } catch (err) {
      toast.error(errorText(t, err));
    }
  }

  const box = boxes.find((b) => b.key === form.box);
  // Editing: what the line already took out of this caisse goes back before the new amount
  const back =
    funding && funding.direction === 'to_event' && funding.box === form.box && box?.start && funding.date >= box.start.date
      ? funding.amount
      : 0;
  const after = dir === 'to_event' && box?.start && form.amount ? box.balance + back - Number(form.amount) : null;
  // Handing back: what the camp has — this line's own amount counted in when editing it —
  // and what it keeps after
  const gain = (ev.summary?.balance ?? 0) + (funding && funding.direction === 'from_event' ? funding.amount : 0);
  const leftInEvent = dir === 'from_event' && form.amount ? gain - Number(form.amount) : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t(funding ? 'event.fundingEdit' : dir === 'to_event' ? 'event.fundingTitleTake' : 'event.fundingTitleReturn')}
      footer={
        <FormFooter
          form="event-funding-form"
          error={error}
          saving={saving}
          onCancel={onClose}
          start={funding && <RemoveAction label={t('common.delete')} onClick={remove} />}
        />
      }
    >
      <form id="event-funding-form" onSubmit={save} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="fd_box">{t(dir === 'to_event' ? 'treasury.transferFrom' : 'treasury.transferTo')}</Label>
          <Select id="fd_box" value={form.box} onChange={set('box')}>
            {boxes.map((b) => (
              <option key={b.key} value={b.key}>
                {caisseName(b, t, lng)}
              </option>
            ))}
          </Select>
          {box?.start && (
            <p className="text-xs text-muted-foreground">
              {t('event.fundingInBox')} <span dir="ltr" className="tabular-nums">{withSign(box.balance)}</span>
            </p>
          )}
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="fd_amount">{t('event.amount')}</Label>
            <AmountInput
              id="fd_amount"
              required
              value={form.amount}
              onChange={set('amount')}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fd_date">{t('common.date')}</Label>
            <DatePicker id="fd_date" required clearable={false} value={form.date} onChange={set('date')} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="fd_label">{t('treasury.transferNote')}</Label>
          <Input
            id="fd_label"
            maxLength={200}
            autoComplete="off"
            placeholder={t(dir === 'from_event' ? 'event.fundingGainNoteHint' : 'event.fundingNoteHint')}
            value={form.label}
            onChange={set('label')}
          />
        </div>
        {after !== null && (
          <p className={cn('text-sm', after < 0 ? 'font-medium text-destructive' : 'text-muted-foreground')}>
            {after < 0 ? t('treasury.boxShort') : t('treasury.leftAfter', { amount: withSign(after) })}
          </p>
        )}
        {dir === 'from_event' && (
          <p className={cn('text-sm', leftInEvent < 0 ? 'font-medium text-warning' : 'text-muted-foreground')}>
            {leftInEvent === null ? (
              <>
                {t('event.fundingGain')} <span dir="ltr" className="tabular-nums">{withSign(gain)}</span>
              </>
            ) : leftInEvent < 0 ? (
              t('event.fundingOverGain')
            ) : (
              t('event.fundingLeftInEvent', { amount: withSign(leftInEvent) })
            )}
          </p>
        )}
      </form>
    </Dialog>
  );
}

/** Anonymous on purpose: an amount, a day, a note — never who gave it. */
function DonationsCard({ ev, t, canWrite, onAdd, onEdit }) {
  const list = ev.donations || [];
  return (
    <EntriesCard
      title={t('event.donations')}
      count={list.length}
      total={fmtAmount(list.reduce((n, d) => n + d.amount, 0))}
      hint={t('event.noDonations')}
      add={canWrite ? [[t('event.addDonation'), onAdd]] : []}
    >
      {list.map((d) => {
        const title = d.note || t('event.donation');
        return (
          <EntryLine
            key={d.id}
            onOpen={canWrite ? () => onEdit(d) : null}
            label={`${t('common.edit')} — ${title} ${fmtAmount(d.amount)}`}
            tint={2}
            icon={<IconHandHeart />}
            title={title}
            meta={[d.date && fmtDate(d.date)]}
            amount={<span className="text-success">+{fmtAmount(d.amount)}</span>}
          />
        );
      })}
    </EntriesCard>
  );
}

function DonationDialog({ ev, donation, open, onClose, onSaved, t }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [form, setForm] = useState({ amount: '', date: '', note: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm(
      donation
        ? { amount: String(donation.amount), date: donation.date || '', note: donation.note || '' }
        : { amount: '', date: todayISO(), note: '' }
    );
  }, [open, donation]);

  async function save(e) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const body = { amount: Number(form.amount), date: form.date || null, note: form.note || null };
      const res = donation
        ? await api.put(`/events/${ev.id}/donations/${donation.id}`, body)
        : await api.post(`/events/${ev.id}/donations`, body);
      onSaved(res, donation ? 'event.donationUpdated' : 'event.donationAdded');
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (
      !(await confirm({
        title: t('event.deleteDonation'),
        message: t('event.deleteDonationConfirm', { amount: fmtAmount(donation.amount) }),
        confirmLabel: t('common.delete'),
      }))
    )
      return;
    try {
      onSaved(await api.del(`/events/${ev.id}/donations/${donation.id}`), 'event.donationDeleted');
    } catch (err) {
      toast.error(errorText(t, err));
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t(donation ? 'event.editDonation' : 'event.addDonation')}
      footer={
        <FormFooter
          form="event-donation-form"
          error={error}
          saving={saving}
          onCancel={onClose}
          start={donation && <RemoveAction label={t('common.delete')} onClick={remove} />}
        />
      }
    >
      <form id="event-donation-form" onSubmit={save} className="space-y-4">
        {/* Stacked on a phone: at half width the date was cut beside its clear button */}
        <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="dn_amount">{t('event.amount')}</Label>
            <AmountInput
              id="dn_amount"
              required
              value={form.amount}
              onChange={set('amount')}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dn_date">{t('common.date')}</Label>
            <DatePicker id="dn_date" value={form.date} onChange={set('date')} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dn_note">{t('event.donationNote')}</Label>
          <Input
            id="dn_note"
            maxLength={200}
            autoComplete="off"
            placeholder={t('event.donationNoteHint')}
            value={form.note}
            onChange={set('note')}
          />
        </div>
        <p className="text-xs text-muted-foreground">{t('event.donationAnon')}</p>
      </form>
    </Dialog>
  );
}

/* ============================================================
   Dupliquer, relancer
   ============================================================ */

// Day arithmetic on ISO dates, at noon so no clock change moves the day
const isoAt = (iso) => Date.parse(`${iso}T12:00:00Z`);
const isoShift = (iso, days) => new Date(isoAt(iso) + days * 86400000).toISOString().slice(0, 10);
const isoDelta = (from, to) => Math.round((isoAt(to) - isoAt(from)) / 86400000);

/**
 * Le camp de l'an dernier refait : un titre et un premier jour, le reste suit côté serveur
 * (فرق, طلائع, programme, هيئة قيادية, check-list), décalé d'autant de jours. Proposé un an
 * plus tard, les années du titre avancées d'autant («مخيم 2025» → «مخيم 2026»).
 */
function DuplicateDialog({ ev, open, onClose, onDone, t }) {
  const [form, setForm] = useState({ title: '', start_date: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const y = Number(ev.start_date.slice(0, 4)) + 1;
    // 29 February has no twin next year: the 28th then
    const next = `${y}${ev.start_date.slice(4)}`;
    setForm({
      title: ev.title.replace(/\b(19|20)\d{2}\b/g, (m) => String(Number(m) + 1)),
      start_date: next.endsWith('-02-29') ? `${y}-02-28` : next,
    });
  }, [open, ev]);

  const end = form.start_date ? isoShift(ev.end_date, isoDelta(ev.start_date, form.start_date)) : null;

  async function save(e) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      onDone(await api.post(`/events/${ev.id}/duplicate`, { title: form.title.trim(), start_date: form.start_date }));
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('event.duplicateTitle')}
      description={t('event.duplicateHint')}
      footer={
        <FormFooter form="event-duplicate-form" error={error} saving={saving} onCancel={onClose} save={t('event.duplicate')} />
      }
    >
      <form id="event-duplicate-form" onSubmit={save} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="dup_title">{t('event.name')}</Label>
          <Input
            id="dup_title"
            required
            maxLength={200}
            autoComplete="off"
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dup_start">{t('event.startDate')}</Label>
          <DatePicker
            id="dup_start"
            required
            clearable={false}
            value={form.start_date}
            onChange={(e) => setForm((f) => ({ ...f, start_date: e.target.value }))}
          />
          {end && end !== form.start_date && (
            <p className="text-xs text-muted-foreground tabular-nums">
              {t('event.duplicateEnd', { date: fmtDateRange(form.start_date, end) })}
            </p>
          )}
        </div>
      </form>
    </Dialog>
  );
}

/** «Ali», «Ali et Sara», «Ali, Sara et Hadi» — in the screen's language */
function joinNames(names, lng) {
  try {
    return new Intl.ListFormat(lng, { type: 'conjunction' }).format(names);
  } catch {
    return names.join(', ');
  }
}

/**
 * Relancer les impayés : famille par famille (frères et sœurs = un seul message), le reste dû
 * de tous ses enfants, un appel ou un WhatsApp déjà rédigé. Sans members.contact, aucun numéro
 * n'arrive : la feuille PDF reste le moyen.
 */
function RemindDialog({ ev, open, onClose, canContact, t, lng }) {
  const families = unpaidFamilies(ev);
  const total = families.reduce((n, f) => n + f.amount, 0);
  const message = (f) =>
    t('campFile.remindMessage', {
      name: joinNames(f.people.map(participantName), lng),
      amount: fmtAmount(f.amount),
      title: ev.title,
    });
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('campFile.remindTitle')}
      description={t('campFile.unpaidLine', { amount: fmtAmount(total), count: families.length })}
      autoFocus={false}
    >
      {!canContact ? (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">{t('campFile.remindNoContact')}</p>
          <ExportPdfButton kind="event-unpaid" id={ev.id} variant="secondary" />
        </div>
      ) : (
        <ul className="-mx-4 -mt-3 [--line-start:1rem] sm:-mx-5 sm:[--line-start:1.25rem]">
          {families.map((f) => (
            <li key={f.key} className={cn(ITEM_LINE, 'space-y-2 px-4 py-3.5 sm:px-5')}>
              {/* Everybody here owes: the sum stays in ink, or the whole list would be amber */}
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0 text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] sm:text-[0.9375rem]">
                  <bdi>{joinNames(f.people.map(participantName), lng)}</bdi>
                </p>
                <span className="shrink-0 text-[0.9375rem] font-semibold tabular-nums">{fmtAmount(f.amount)}</span>
              </div>
              {f.phones.length === 0 ? (
                <p className="text-[0.8125rem] text-muted-foreground">{t('campFile.remindNoPhone')}</p>
              ) : (
                f.phones.slice(0, 2).map((ph) => (
                  <div key={ph.number} className="flex items-center gap-1 rounded-xl bg-field">
                    <a
                      href={telHref(ph.number)}
                      className="focus-ring flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-xl px-3.5 text-[0.9375rem] font-medium transition-colors hover:bg-accent"
                    >
                      <IconPhone className="text-primary" />
                      <span dir="ltr" className="whitespace-nowrap tabular-nums">
                        {fmtPhone(ph.number)}
                      </span>
                      {ph.mother && <span className="text-[0.8125rem] text-muted-foreground">{t('member.motherShort')}</span>}
                    </a>
                    <WhatsAppTile
                      href={`${waHref(ph.number)}?text=${encodeURIComponent(message(f))}`}
                      label={t('campFile.remindWhatsApp', { number: fmtPhone(ph.number) })}
                    />
                  </div>
                ))
              )}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

/* ============================================================
   الصفحة
   ============================================================ */

/**
 * مخيم أو دورة: الترويسة و أرقامه، ثم ثلاث لوحات — البرنامج (جلسات يومًا يومًا، و
 * حضور كل جلسة من لائحة المشاركين نفسها)، المشاركون و دفعهم، و المالية (المصاريف و التبرعات).
 */
export default function EventDetail() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const navigate = useNavigate();
  const back = useBack('/events');
  const toast = useToast();
  const confirm = useConfirm();
  const { has } = usePerms();
  // Each part of the مخيم has its own right (events.*)
  const canEdit = has('events.manage');
  const canMark = has('events.attendance');
  const canFees = has('events.read.fees');
  const canPay = has('events.payments');
  const canSpend = has('events.expenses');
  const canDelete = has('events.delete');

  const { data: ev, setData: setEv, loading, error, errorStatus, reload } = useFetch(`/events/${id}`);
  const branches = useFetch('/branches');
  const leaders = useFetch('/leader-options', { skip: !canEdit });

  const [sp, setSp] = useSearchParams();
  // «expenses» was the money tab's name before the donations joined it
  const wanted = sp.get('tab') === 'expenses' ? 'money' : sp.get('tab');
  // التقييم: تبويب حين يكون لنوعه استمارة (أو قُيِّم من قبل). «بانتظارك» لقائد أخذ فيه دورًا و لم
  // يقيّمه بعد، و قد بلغ يومه الأخير — لا للمسؤول: تقييمه اختيار لا ينتظره أحد
  const evaluation = ev?.evaluation ?? null;
  const evalPending = !!evaluation?.can_evaluate && !!evaluation.expected && !evaluation.done;
  const tab =
    TABS.includes(wanted) && (wanted !== 'money' || canFees) && (wanted !== 'eval' || evaluation) ? wanted : 'program';
  const setTab = (v) =>
    setSp(
      (prev) => {
        const n = new URLSearchParams(prev);
        v === 'program' ? n.delete('tab') : n.set('tab', v);
        return n;
      },
      { replace: true }
    );

  const [editing, setEditing] = useState(false);
  // { session } — null = closed; session null inside = a new one
  const [sessionDialog, setSessionDialog] = useState(null);
  const [attendanceFor, setAttendanceFor] = useState(null);
  const [adding, setAdding] = useState(false);
  // The participant whose window is open: his payment, his file, the way off the list
  const [person, setPerson] = useState(null);
  const [expenseDialog, setExpenseDialog] = useState(null);
  const [donationDialog, setDonationDialog] = useState(null);
  // { funding, direction } — money taken from or handed back to a caisse
  const [fundingDialog, setFundingDialog] = useState(null);
  // { staff, role } — null = closed; staff null = a new post, role = the slot it fills
  const [staffDialog, setStaffDialog] = useState(null);
  const [duplicating, setDuplicating] = useState(false);
  const [reminding, setReminding] = useState(false);

  if (loading) return <SkeletonPage detail rows={5} />;
  // A مخيم that is gone (deleted, or an old link) is no connection problem: a retry cannot
  // bring it back — the way out can. (errorStatus: the HTTP status of a failed load.)
  if (errorStatus === 404 || errorStatus === 403)
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={back} className="-ms-2">
          <IconBack className="rtl:rotate-180" />
          {t('common.back')}
        </Button>
        <Card>
          <EmptyState icon={<IconTent className="h-6 w-6" />} title={t('error.notFoundTitle')} headingAs="h1">
            {t('error.notFoundBody')}
          </EmptyState>
        </Card>
      </div>
    );
  if (error)
    return <ErrorState message={t('error.loadFailed')} onRetry={reload} retryLabel={t('error.retry')} />;

  const branchList = branches.data || [];
  const named = eventScopeLabels(ev, branchList, lng);
  const today = todayISO();
  const phase = eventPhase(ev, today);
  const totalDays = dayNumber(ev, ev.end_date);
  // قائدة، معفاة، لم تدفع… in قسم الفتيات, where Arabic has the word
  const g = (key, values) => t(isFeminine(ev.section) ? [`${key}F`, key] : key, values);
  const showPay = canFees && asksMoney(ev);
  const links = { members: has('members.read'), leaders: has('leaders.read') };

  /** Optimistic: the marks land on screen first, a refusal puts them back. */
  async function mark(sessionId, records) {
    if (!records.length) return;
    const prev = ev;
    const touched = new Set(records.map((r) => r.participant_id));
    setEv((e) => ({
      ...e,
      attendance: [
        ...e.attendance.filter((a) => !(a.session_id === sessionId && touched.has(a.participant_id))),
        ...records.filter((r) => r.status).map((r) => ({ session_id: sessionId, ...r })),
      ],
    }));
    try {
      await api.post(`/events/${ev.id}/sessions/${sessionId}/attendance`, { records });
    } catch (err) {
      setEv(prev);
      toast.error(errorText(t, err));
    }
  }

  async function removeParticipant(p) {
    const name = participantName(p);
    const paidSome = p.paid > 0;
    // A عنصر or قائد stays on record as «did not take part»; a guest has no file, he is struck off
    const kept = !p.guest_name;
    const key = `event.${kept ? 'withdraw' : 'remove'}${paidSome ? 'Paid' : ''}Confirm`;
    if (
      !(await confirm({
        title: t('event.removeParticipant'),
        message: t(isFeminine(ev.section) ? [`${key}F`, key] : key, {
          name,
          title: ev.title,
          amount: fmtAmount(p.paid),
        }),
        confirmLabel: t('event.remove'),
      }))
    )
      return;
    try {
      setEv(await api.del(`/events/${ev.id}/participants/${p.id}`));
      setPerson(null);
      toast.success(t('event.participantRemoved', { name }));
    } catch (err) {
      toast.error(errorText(t, err));
    }
  }

  // Putting someone taken off the list back on goes through the same route as adding him
  async function restoreParticipant(p) {
    const name = participantName(p);
    try {
      setEv(
        await api.post(
          `/events/${ev.id}/participants`,
          p.member_id ? { member_ids: [p.member_id] } : { leader_ids: [p.leader_id] }
        )
      );
      toast.success(t('event.participantRestored', { name }));
    } catch (err) {
      toast.error(errorText(t, err));
    }
  }

  async function removeEvent() {
    if (
      !(await confirm({
        title: t('event.delete'),
        message: t('event.deleteConfirm', { title: ev.title }),
        confirmLabel: t('common.delete'),
      }))
    )
      return;
    try {
      await api.del(`/events/${ev.id}`);
      toast.success(t('event.deleted'));
      navigate('/events', { replace: true });
    } catch (err) {
      toast.error(displayError(err));
    }
  }

  const tabs = [
    { id: 'program', label: t('event.tabProgram'), count: ev.sessions.length },
    { id: 'staff', label: t('event.tabStaff'), count: ev.staff.length + (ev.leader_id ? 1 : 0) },
    { id: 'participants', label: t('event.tabParticipants'), count: ev.participants.length },
    // E1 : prêt à partir — un point quand il manque une autorisation ou un point de sécurité
    {
      id: 'safety',
      label:
        readinessFacts(t, ev.readiness)?.ready === false ? (
          <>
            {t('safety.tab')}
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-warning" />
            <span className="sr-only">— {t('safety.notReady')}</span>
          </>
        ) : (
          t('safety.tab')
        ),
    },
    ...(canFees
      ? [
          {
            id: 'money',
            label: t('event.tabMoney'),
            count: ev.expenses.length + ev.donations.length + (ev.fundings?.length || 0),
          },
        ]
      : []),
    ...(evaluation
      ? [
          {
            id: 'eval',
            // A dot while it waits for this قائد's marks — the word goes to readers
            label: evalPending ? (
              <>
                {t('session.tabEval')}
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-primary" />
                <span className="sr-only">— {t('eval.toDo')}</span>
              </>
            ) : (
              t('session.tabEval')
            ),
            count: evaluation.count > 0 ? evaluation.count : null,
          },
        ]
      : []),
    // صور المخيم و ملفاته: لكل من يراه، و يضيفها من يسجّل الحضور
    { id: 'files', label: t('event.tabFiles'), count: ev.files?.length || 0 },
  ];
  const openSession = attendanceFor ? ev.sessions.find((s) => s.id === attendanceFor) : null;

  // Who runs it, whose it is, what it costs and the قادة's mark: the line under the dates.
  // The ::after gives a name in the text a whole thumb without pushing the lines apart
  const inLine = 'focus-ring relative cursor-pointer rounded font-medium text-primary after:absolute after:-inset-x-2 after:-inset-y-3 hover:underline';
  const KindIcon = KIND_TILE[ev.kind].Icon;

  return (
    <div className="space-y-5">
      <DetailHeader
        backLabel={t('common.back')}
        onBack={back}
        actions={
          <>
            {/* E2 : le dossier de camp (liste d'appel, encadrement, programme, bilan, check-list),
                et sa variante «rapport à la قيادة» */}
            <ExportPdfButton
              kind="event"
              id={ev.id}
              compact
              extra={[{ query: 'variant=report', title: t('campFile.reportVariant'), hint: t('campFile.reportHint') }]}
            />
            {canEdit && <HeaderAction icon={<IconCopy />} label={t('event.duplicate')} onClick={() => setDuplicating(true)} />}
            {canEdit && <HeaderAction icon={<IconPencil />} label={t('common.edit')} onClick={() => setEditing(true)} />}
            {canDelete && (
              <Button
                variant="destructive-ghost"
                size="icon"
                onClick={removeEvent}
                aria-label={t('common.delete')}
                title={t('common.delete')}
                className="sm:size-10"
              >
                <IconTrash />
              </Button>
            )}
          </>
        }
        lead={
          <IconTile tint={KIND_TILE[ev.kind].tint} className="size-14 self-start rounded-2xl sm:self-center [&_svg]:size-7">
            <KindIcon />
          </IconTile>
        }
        title={ev.title}
        meta={
          <span>
            <MetaParts
              parts={[
                phase === 'ongoing' && (
                  <span className="font-semibold text-success">
                    {t('event.todayIsDay', { n: dayNumber(ev, today), total: totalDays })}
                  </span>
                ),
                phase === 'upcoming' && (
                  <span className="font-medium text-foreground">{t('event.startsIn', { count: 1 - dayNumber(ev, today) })}</span>
                ),
                t(`event.kind_${ev.kind}`),
                // In the page's direction, so the first day leads on both
                <span dir={i18n.dir()} className="tabular-nums">
                  {fmtDateRange(ev.start_date, ev.end_date)}
                </span>,
                phase !== 'ongoing' && totalDays > 1 && t('event.dayCount', { count: totalDays }),
                ev.place?.trim(),
              ]}
            />
          </span>
        }
      >
        <p className="text-[0.9375rem] leading-relaxed text-muted-foreground sm:-mt-2.5 sm:ps-18 sm:text-sm">
          <MetaParts
            parts={[
              ev.leader_name &&
                (ev.leader_id && has('leaders.read') ? (
                  <Link to={`/leaders/${ev.leader_id}`} className={inLine}>
                    {ev.leader_name}
                  </Link>
                ) : (
                  ink(ev.leader_name)
                )),
              ...(named.length ? named.map((b) => ink(b.label)) : [ink(t('event.wholeGroup'))]),
              canFees &&
                (ev.fee ? (
                  <>
                    {t('event.fee')} <span className="font-medium tabular-nums text-foreground">{fmtAmount(ev.fee)}</span>
                  </>
                ) : (
                  t('event.free')
                )),
              // The mark its قادة gave — or, for one who has not rated it yet, the way to do it.
              // Hidden from him until then, like on the tab.
              (evalPending || (evaluation?.count > 0 && evaluation.average !== null)) && (
                <button type="button" onClick={() => setTab('eval')} className={inLine}>
                  <IconStar className="me-1 inline size-3.5 -translate-y-px" />
                  {evalPending ? (
                    t('eval.toDo')
                  ) : (
                    <>
                      <span className="sr-only">{t('session.tabEval')}</span>
                      <span dir="ltr" className="tabular-nums">
                        {fmtScore(evaluation.average, lng)}/5
                      </span>
                    </>
                  )}
                </button>
              ),
            ]}
          />
        </p>
      </DetailHeader>

      <DetailSheet>
        {phase !== 'past' && <BeforeLeaving ev={ev} t={t} onOpen={tab === 'safety' ? null : () => setTab('safety')} />}

        <EventFigures
          ev={ev}
          t={t}
          onTransferGain={
            ev.funding_boxes?.length > 0 ? () => setFundingDialog({ funding: null, direction: 'from_event' }) : null
          }
        />

        <div className="space-y-4">
          <UnderlineTabs
            items={tabs}
            value={tab}
            onChange={setTab}
            label={ev.title}
            idPrefix="event-tab"
            panelId="event-panel"
          />

          <div id="event-panel" role="tabpanel" aria-labelledby={`event-tab-${tab}`} className="space-y-4">
            {tab === 'program' && (
              <ProgramTab
                ev={ev}
                t={t}
                g={g}
                lng={lng}
                canEdit={canEdit}
                onAdd={() => setSessionDialog({ session: null })}
                onEdit={(s) => setSessionDialog({ session: s })}
                onOpen={(s) => setAttendanceFor(s.id)}
                onEditPlan={() => setEditing(true)}
              />
            )}
            {tab === 'staff' && (
              <StaffTab
                ev={ev}
                t={t}
                canEdit={canEdit}
                canLeaders={has('leaders.read')}
                onAssign={(role) => setStaffDialog({ staff: null, role })}
                onEdit={(st) => setStaffDialog({ staff: st, role: null })}
                onEditChief={() => setEditing(true)}
              />
            )}
            {tab === 'participants' && (
              <ParticipantsTab
                ev={ev}
                t={t}
                g={g}
                lng={lng}
                canEdit={canEdit}
                canPay={canPay}
                canFees={canFees}
                showPay={showPay}
                links={links}
                onAdd={() => setAdding(true)}
                onOpen={setPerson}
                onRestore={restoreParticipant}
                onRemind={() => setReminding(true)}
              />
            )}
            {tab === 'safety' && (
              <EventSafetyTab
                ev={ev}
                setEv={setEv}
                canEdit={canEdit}
                canMark={canMark}
                links={links}
              />
            )}
            {tab === 'money' && canFees && (
              <>
                <ExpensesCard
                  ev={ev}
                  t={t}
                  canWrite={canSpend}
                  onAdd={() => setExpenseDialog({ expense: null })}
                  onEdit={(x) => setExpenseDialog({ expense: x })}
                />
                <DonationsCard
                  ev={ev}
                  t={t}
                  canWrite={canSpend}
                  onAdd={() => setDonationDialog({ donation: null })}
                  onEdit={(d) => setDonationDialog({ donation: d })}
                />
                <FundingsCard
                  ev={ev}
                  t={t}
                  lng={lng}
                  onAdd={(direction) => setFundingDialog({ funding: null, direction })}
                  onEdit={(f) => setFundingDialog({ funding: f, direction: f.direction })}
                />
              </>
            )}
            {tab === 'eval' && evaluation && (
              <EventEvaluation event={ev} onChange={(summary) => setEv((e) => ({ ...e, evaluation: summary }))} />
            )}
            {tab === 'files' && (
              <AttachedFiles
                base={`/events/${ev.id}`}
                files={ev.files}
                editable={canMark}
                onChange={(files) => setEv((e) => ({ ...e, files }))}
              />
            )}
          </div>
        </div>
      </DetailSheet>

      {canEdit && (
        <EventFormDialog
          open={editing}
          initial={ev}
          onClose={() => setEditing(false)}
          onSaved={(payload) => {
            setEditing(false);
            setEv(payload);
            toast.success(t('event.updated'));
          }}
        />
      )}
      {canEdit && (
        <DuplicateDialog
          ev={ev}
          t={t}
          open={duplicating}
          onClose={() => setDuplicating(false)}
          onDone={(copy) => {
            setDuplicating(false);
            toast.success(t('event.duplicated'));
            navigate(`/events/${copy.id}`);
          }}
        />
      )}
      {canFees && (
        <RemindDialog
          ev={ev}
          t={t}
          lng={lng}
          open={reminding}
          onClose={() => setReminding(false)}
          canContact={has('members.contact')}
        />
      )}

      <SessionDialog
        ev={ev}
        session={sessionDialog?.session ?? null}
        open={!!sessionDialog}
        onClose={() => setSessionDialog(null)}
        onSaved={(payload, msg) => {
          setSessionDialog(null);
          setEv(payload);
          toast.success(t(msg));
        }}
        leaders={leaders.data || []}
        t={t}
        lng={lng}
      />

      <AttendanceDialog
        ev={ev}
        session={openSession}
        open={!!openSession}
        onClose={() => setAttendanceFor(null)}
        onMark={mark}
        canMark={canMark}
        g={g}
        onAddPeople={
          canEdit
            ? () => {
                setAttendanceFor(null);
                setTab('participants');
                setAdding(true);
              }
            : null
        }
        t={t}
        lng={lng}
      />

      <AddParticipantsDialog
        ev={ev}
        open={adding}
        onClose={() => setAdding(false)}
        onAdded={(payload, count) => {
          setAdding(false);
          setEv(payload);
          toast.success(t('event.participantsAdded', { count }));
        }}
        t={t}
        lng={lng}
      />

      <ParticipantDialog
        ev={ev}
        participant={person}
        open={!!person}
        onClose={() => setPerson(null)}
        onRemove={removeParticipant}
        canEdit={canEdit}
        canPay={canPay}
        showPay={showPay}
        links={links}
        // The dialog closes itself — or stays on the receipt to send, once money came in
        onSaved={({ participant, summary }) => {
          setEv((e) => ({ ...e, summary, participants: e.participants.map((x) => (x.id === participant.id ? participant : x)) }));
          toast.success(t('event.paymentSaved'));
        }}
        t={t}
        g={g}
        lng={lng}
      />

      {canFees && (
        <ExpenseDialog
          ev={ev}
          expense={expenseDialog?.expense ?? null}
          open={!!expenseDialog}
          onClose={() => setExpenseDialog(null)}
          onSaved={({ expenses, summary }, msg) => {
            setExpenseDialog(null);
            setEv((e) => ({ ...e, expenses, summary }));
            toast.success(t(msg));
          }}
          t={t}
        />
      )}

      {canEdit && (
        <StaffDialog
          ev={ev}
          staff={staffDialog?.staff ?? null}
          presetRole={staffDialog?.role ?? null}
          open={!!staffDialog}
          onClose={() => setStaffDialog(null)}
          onSaved={({ staff }, msg) => {
            setStaffDialog(null);
            setEv((e) => ({ ...e, staff }));
            toast.success(t(msg));
          }}
          leaders={leaders.data || []}
          t={t}
        />
      )}

      {canFees && (
        <DonationDialog
          ev={ev}
          donation={donationDialog?.donation ?? null}
          open={!!donationDialog}
          onClose={() => setDonationDialog(null)}
          onSaved={({ donations, summary }, msg) => {
            setDonationDialog(null);
            setEv((e) => ({ ...e, donations, summary }));
            toast.success(t(msg));
          }}
          t={t}
        />
      )}

      {canFees && (
        <FundingDialog
          ev={ev}
          funding={fundingDialog?.funding ?? null}
          direction={fundingDialog?.direction ?? 'to_event'}
          open={!!fundingDialog}
          onClose={() => setFundingDialog(null)}
          onSaved={({ fundings, funding_boxes, summary }, msg) => {
            setFundingDialog(null);
            setEv((e) => ({ ...e, fundings, funding_boxes, summary }));
            toast.success(t(msg));
          }}
          t={t}
          lng={lng}
        />
      )}
    </div>
  );
}
