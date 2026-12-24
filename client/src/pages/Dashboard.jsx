import { displayError } from '../lib/errors';
import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ReadinessBadge, readinessFacts } from '../components/CampSafety';
import { DecisionCheck, DecisionMeta } from '../components/MeetingParts';
import { userText } from '../lib/meetings';
import { useFetch } from '../hooks';
import { api } from '../api';
import { useAuth, usePerms } from '../auth';
import { LeaderDuesCard } from '../components/LeaderDues';
import { AccountButton } from '../components/Layout';
import { NotificationsBell, PushPrompt } from '../components/Notifications';
import PeriodReportButton from '../components/PeriodReport';
import { PresenceButton } from '../components/Presence';
import Scene from '../components/Scene';
import { NAV_ITEMS } from '../lib/nav';
import { useSection } from '../section';
import { branchName, fmtAmount, fmtDate, memberName } from '../utils';
import {
  cn,
  Badge,
  Button,
  ErrorState,
  IconTile,
  PageHeader,
  Sep,
  Skeleton,
  Table,
  Td,
  Th,
  IconAlert,
  IconArrow,
  IconCake,
  IconCalendar,
  IconCheck,
  IconChevronDown,
  IconClipboard,
  IconClock,
  IconCoins,
  IconListChecks,
  IconMessages,
  IconStar,
  IconShield,
  IconTent,
  IconTrendingUp,
  IconUserCheck,
  IconUsers,
  IconX,
  IconSettings,
  Dialog,
  useTheme,
  useToast,
} from '../components/ui';
import { staffingLines } from '../components/GroupResponsibilities';
import { FollowupList } from '../components/Followup';

/* ============================================================
   Helpers
   ============================================================ */

/** A فرقة worth a line on the dashboard: it has عناصر, or it held activities this season. */
const isLive = (b) => (b.member_count ?? 0) > 0 || (b.season?.activities ?? 0) > 0;

/** The قسم of a فرقة whose name another one of `among` bears too («Kachafa», boys and girls); else null. */
const sectionOf = (b, among, lng, t) => {
  const section = among.find((x) => x.id === b.id)?.section;
  const twin = among.some((x) => x.id !== b.id && branchName(x, lng) === branchName(b, lng));
  return section && twin ? t(`section.${section}`) : null;
};

/** Whole days from one YYYY-MM-DD to another. */
const daysBetween = (from, to) =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

const sum = (rows, key) => rows.reduce((n, r) => n + (r[key] || 0), 0);

const rateText = (rate) => (rate == null ? '—' : `${rate}%`);

/**
 * Isolates text people typed — names, titles, فرقة names — inside a composed
 * line. An Arabic title in a French line (or a Latin name in an Arabic one)
 * otherwise drags the dates, counts and separators around it into its own
 * direction: «+1» reads «1+», and «فرقة · طليعة» swaps sides.
 */
const bidi = (s) => (s ? `⁨${s}⁩` : s);

/** «samedi 17 octobre» stays on one line: split, it reads as two facts. */
const unbroken = (s) => s.replace(/ /g, '\u00a0');

/**
 * A composed line («date · présents : 12 · sans paiement : 4») that breaks
 * between its facts, never inside a short one: «sans / paiement : 4», or a name
 * split over two lines, reads as two facts. The no-break space before each «·»
 * keeps a separator from starting a line.
 */
function Facts({ text }) {
  if (typeof text !== 'string') return text;
  return text.split(' · ').map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <Sep />}
      {part.replace(/[\u2066-\u2069]/g, '').length <= 24 ? <span className="whitespace-nowrap">{part}</span> : part}
    </Fragment>
  ));
}

// The ar formatter adds bidi marks that reverse segments inside the UI's ltr islands
const clean = (s) => s.replace(/[‎‏؜]/g, '');
const formats = {};
const intl = (locale, opts) =>
  (formats[locale + JSON.stringify(opts)] ??= new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...opts }));
const noon = (iso) => new Date(`${String(iso).slice(0, 10)}T12:00:00Z`);

/** Date wording for the dashboard, in the active language (Latin digits in both). */
function useFmt() {
  const { t, i18n } = useTranslation();
  const ar = i18n.language === 'ar';
  return useMemo(() => {
    // ar-LB: the Levantine month names (تشرين الأول…) the فوج uses everywhere else
    const locale = ar ? 'ar-LB-u-nu-latn' : 'fr-FR';
    // «samedi 3 octobre» · «السبت، 3 تشرين الأول»
    const day = (iso) => clean(intl(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(noon(iso)));
    return {
      date: (iso) => fmtDate(iso),
      day,
      // «samedi» · «السبت»
      weekday: (iso) => clean(intl(locale, { weekday: 'long' }).format(noon(iso))),
      dayOfMonth: (iso) => clean(intl(locale, { day: 'numeric' }).format(noon(iso))),
      monthShort: (iso) => clean(intl(locale, { month: ar ? 'long' : 'short' }).format(noon(iso))),
      dayCap: (iso) => {
        const s = day(iso);
        return ar ? s : s.charAt(0).toUpperCase() + s.slice(1);
      },
      short: (iso) => clean(intl(locale, { day: '2-digit', month: '2-digit' }).format(noon(iso))),
      month: (ym) => clean(intl(locale, { month: 'long' }).format(noon(`${ym}-15`))),
      ago: (n) => (n <= 0 ? t('common.today') : n === 1 ? t('dashboard.yesterday') : t('dashboard.daysAgo', { count: n })),
    };
  }, [ar, t]);
}

/**
 * Link that first sets the destination page's remembered preference — the فرقة
 * the الفرق page opens on, the sort of the Members list — so the page lands
 * exactly where the dashboard pointed.
 */
function PrefLink({ pref, onClick, ...props }) {
  return (
    <Link
      {...props}
      onClick={(e) => {
        if (pref) {
          try {
            // One [key, value] pair, or several: the فرقة and the tab it opens on
            for (const [k, v] of Array.isArray(pref[0]) ? pref : [pref]) localStorage.setItem(k, JSON.stringify(v));
          } catch {
            /* storage blocked — the page simply opens on its default */
          }
        }
        onClick?.(e);
      }}
    />
  );
}

/* ============================================================
   To-do list — derived from the facts the server sends
   ============================================================ */

/**
 * Everything that asks something of the قائد, most pressing first: `now`
 * (overdue or today), `week` (before the next Saturday), `watch`. Each entry
 * either points at one page (`to`) or opens a sub-list (`items`). `decided`: the
 * تكاليف ticked off (or opened again) on this visit, id → status.
 */
function buildTodos(d, t, f, lng, decided = {}) {
  const todos = [];
  const live = d.branches.filter(isLive);
  const bname = (b) => branchName(b, lng);
  const section = (b) => sectionOf(b, live, lng, t);
  const birthdayItem = (b) => ({
    key: `${b.kind || 'member'}-${b.id}`,
    label: memberName(b),
    meta: [
      t('birthday.turning', { age: b.turning }),
      b.kind === 'leader'
        ? t('branch.leaders')
        : bidi(branchName({ name_fr: b.branch_name_fr, name_ar: b.branch_name_ar }, lng)),
    ].join(' · '),
    to: b.kind === 'leader' ? `/leaders/${b.id}` : `/members/${b.id}`,
  });

  const today = d.birthdays.filter((b) => b.when === 'today');
  if (today.length)
    todos.push({
      key: 'birthday-today',
      level: 'now',
      Icon: IconCake,
      title: t('dashboard.todo.birthdayToday'),
      items: today.map(birthdayItem),
    });

  if (d.unmarked.length)
    todos.push({
      key: 'unmarked',
      level: 'now',
      Icon: IconUserCheck,
      title: t('dashboard.todo.unmarked'),
      // Séances, not عناصر — and every one of them, not just the ten listed (bug 10)
      count: d.unmarked_total ?? d.unmarked.length,
      items: [
        ...d.unmarked.map((u) => ({
          key: u.session_id,
          label: u.title,
          meta: t('dashboard.todo.unmarkedMeta', { date: f.date(u.date), count: u.count }),
          to: `/sessions/${u.session_id}`,
        })),
        // More than the ten shown: the journal's «À régulariser» lists them all
        ...((d.unmarked_total ?? 0) > d.unmarked.length
          ? [
              {
                key: 'more',
                label: t('dashboard.todo.unmarkedAll', { count: d.unmarked_total }),
                to: '/sessions?todo=attendance',
              },
            ]
          : []),
      ],
    });

  // H1 : ce que les réunions ont confié au قائد du compte, coché d'ici même. Ce qui est
  // coché pendant la visite reste dans la liste, coché, jusqu'au prochain chargement ;
  // le plus pressé de ce qui reste fixe le niveau
  if (d.my_decisions?.length) {
    const status = (x) => decided[x.id] ?? x.status;
    const open = d.my_decisions.filter((x) => status(x) === 'open');
    const late = open.filter((x) => x.due_date && x.due_date < d.today);
    const next = open.find((x) => x.due_date && x.due_date >= d.today);
    todos.push({
      key: 'my-decisions',
      level: late.length ? 'now' : next && daysBetween(d.today, next.due_date) <= 7 ? 'week' : 'watch',
      Icon: IconListChecks,
      title: t('dashboard.todo.myDecisions'),
      count: open.length || null,
      meta: open.length
        ? [
            late.length > 0 && t('meeting.overdueCount', { count: late.length }),
            next && t('dashboard.todo.nextDue', { date: f.date(next.due_date) }),
            !late.length && !next && t('dashboard.todo.noDue'),
          ]
            .filter(Boolean)
            .join(' · ')
        : t('dashboard.todo.myDecisionsDone'),
      // Ticked here: done today, as the server records it
      decisions: d.my_decisions.map((x) =>
        status(x) === x.status ? x : { ...x, status: status(x), status_at: status(x) === 'done' ? d.today : null }
      ),
    });
  }

  // Nothing on the plan between today and the فرقة's next نشاط day — the weekday it
  // usually meets on, Saturday by default (bug 12): that نشاط has no subject yet
  const planned = live.filter((b) => b.plan);
  const dayOf = (b) => b.next_day || d.next_day;
  const notPlanned = planned.filter((b) => !b.plan.next || b.plan.next.date > dayOf(b));
  const oneDay = new Set(notPlanned.map(dayOf)).size === 1;
  if (notPlanned.length)
    todos.push({
      key: 'plan',
      level: 'week',
      Icon: IconCalendar,
      title: oneDay
        ? t('dashboard.todo.notPlanned', { day: unbroken(f.day(dayOf(notPlanned[0]))) })
        : t('dashboard.todo.notPlannedNext'),
      items: notPlanned.map((b) => ({
        key: b.id,
        label: oneDay ? bname(b) : `${bidi(bname(b))} · ${f.day(dayOf(b))}`,
        section: section(b),
        meta: b.plan.next
          ? t('dashboard.todo.nextPlanned', { date: f.date(b.plan.next.date) })
          : t('dashboard.todo.planEmpty'),
        to: '/branches',
        pref: ['branches.selected', b.id],
      })),
    });

  const noPrep = planned.filter(
    (b) =>
      b.upcoming_prep &&
      b.plan.next &&
      b.plan.next.date <= dayOf(b) &&
      !b.plan.next.done &&
      !b.upcoming_prep.some((p) => p.date === b.plan.next.date)
  );
  if (noPrep.length)
    todos.push({
      key: 'prep',
      level: 'week',
      Icon: IconClipboard,
      title: t('dashboard.todo.noPrep'),
      items: noPrep.map((b) => ({
        key: b.id,
        label: b.plan.next.title,
        meta: t('dashboard.todo.noPrepMeta', {
          branch: [bidi(bname(b)), section(b)].filter(Boolean).join(' · '),
          date: f.date(b.plan.next.date),
        }),
        to: `/prep-cards?${new URLSearchParams({ new: '1', branch: String(b.id), date: b.plan.next.date, title: b.plan.next.title })}`,
      })),
    });

  const tomorrow = d.birthdays.filter((b) => b.when === 'tomorrow');
  if (tomorrow.length)
    todos.push({
      key: 'birthday-tomorrow',
      level: 'week',
      Icon: IconCake,
      title: t('dashboard.todo.birthdayTomorrow'),
      items: tomorrow.map(birthdayItem),
    });

  if (d.unpaid.length)
    todos.push({
      key: 'unpaid',
      level: 'week',
      Icon: IconCoins,
      title: t('dashboard.todo.unpaid'),
      count: sum(d.unpaid, 'unpaid'),
      items: d.unpaid.map((u) => ({
        key: u.session_id,
        label: u.title,
        meta: t('dashboard.todo.unpaidMeta', { date: f.date(u.date), present: u.present, unpaid: u.unpaid }),
        // Straight to who came without paying
        to: `/sessions/${u.session_id}?status=unpaid`,
      })),
    });

  // G1 : cotisations en retard, par فرقة — straight to the فرقة's late list
  if (d.dues_arrears?.members)
    todos.push({
      key: 'dues-arrears',
      level: 'watch',
      Icon: IconCoins,
      title: t('dashboard.todo.duesArrears'),
      count: d.dues_arrears.members,
      items: d.dues_arrears.branches.map((b) => ({
        key: b.id,
        label: bname(b),
        section: section(b),
        meta: t('arrears.groupLine', { count: b.members, amount: fmtAmount(b.amount) }),
        to: `/members?branch=${b.id}&dues=late`,
      })),
    });

  // أنشطة قادها صاحب الحساب في الأسبوعين الأخيرين و لم يقيّمها بعد
  if (d.to_evaluate?.length)
    todos.push({
      key: 'evaluate',
      level: 'week',
      Icon: IconStar,
      title: t('dashboard.todo.evaluate'),
      count: d.to_evaluate.length,
      items: d.to_evaluate.map((s) => ({
        key: s.session_id,
        label: s.title,
        meta: f.date(s.date),
        // Straight to the form
        to: `/sessions/${s.session_id}?tab=eval`,
      })),
    });

  // E1 : les camps des trois semaines à venir pas encore prêts à partir
  if (d.events_to_prepare?.length)
    todos.push({
      key: 'prepare-events',
      level: 'week',
      Icon: IconShield,
      title: t('dashboard.todo.prepareEvents'),
      count: d.events_to_prepare.length,
      items: d.events_to_prepare.map((e) => ({
        key: e.event_id,
        label: e.title,
        meta: [f.date(e.start_date), ...(readinessFacts(t, e)?.parts || [])].join(' · '),
        to: `/events/${e.event_id}?tab=safety`,
      })),
    });

  // و المخيمات و الدورات التي أخذ فيها دورًا، انتهت في الأسبوعين الأخيرين
  if (d.events_to_evaluate?.length)
    todos.push({
      key: 'evaluate-events',
      level: 'week',
      Icon: IconStar,
      title: t('dashboard.todo.evaluateEvents'),
      count: d.events_to_evaluate.length,
      items: d.events_to_evaluate.map((e) => ({
        key: e.event_id,
        label: e.title,
        meta: `${t(`event.kind_${e.kind}`)} · ${f.date(e.end_date)}`,
        to: `/events/${e.event_id}?tab=eval`,
      })),
    });

  if (d.followup?.length)
    todos.push({
      key: 'followup',
      level: 'watch',
      Icon: IconAlert,
      title: t('dashboard.todo.followup'),
      count: d.followup.length,
      meta: t('dashboard.todo.followupMeta'),
      followup: d.followup,
    });

  // H1 : les تكاليف des autres dont l'échéance est passée, pour qui suit les décisions —
  // les dix plus anciennes, chacune vers sa réunion, et le vrai total
  if (d.late_decisions?.length)
    todos.push({
      key: 'late-decisions',
      level: 'watch',
      Icon: IconMessages,
      title: t('dashboard.todo.lateDecisions'),
      count: d.late_decisions_total ?? d.late_decisions.length,
      items: [
        ...d.late_decisions.map((x) => ({
          key: x.id,
          label: userText(x.text),
          meta: [
            x.owner && bidi(x.owner),
            t('meeting.overdueSince', { date: f.date(x.due_date) }),
            bidi(userText(x.meeting_title)),
          ]
            .filter(Boolean)
            .join(' · '),
          to: `/meetings/${x.meeting_id}`,
        })),
        ...((d.late_decisions_total ?? 0) > d.late_decisions.length
          ? [{ key: 'more', label: t('dashboard.todo.lateDecisionsAll'), to: '/meetings' }]
          : []),
      ],
    });

  if (d.promotions?.count) {
    const more = d.promotions.count - d.promotions.sample.length;
    todos.push({
      key: 'promotions',
      level: 'watch',
      Icon: IconTrendingUp,
      title: t('dashboard.pendingPromotions'),
      count: d.promotions.count,
      meta: [
        ...d.promotions.sample.map((p) => bidi(memberName(p))),
        more > 0 && bidi(t('dashboard.todo.more', { count: more })),
      ]
        .filter(Boolean)
        .join(' · '),
      to: '/promotions',
    });
  }

  // Bug 8 : sans date de naissance, le ترفيع ne les voit jamais
  if (d.promotions?.missing_birth_date)
    todos.push({
      key: 'missing-birth-date',
      level: 'watch',
      Icon: IconAlert,
      title: t('admission.todoMissingBirth'),
      count: d.promotions.missing_birth_date,
      meta: t('admission.todoMissingBirthMeta'),
      to: '/promotions#missing-birth-date',
    });

  // A فرقة with عناصر and no نشاط for two weeks — or none at all this season
  const idle = live.filter(
    (b) =>
      'last_activity' in b &&
      (b.member_count ?? 0) > 0 &&
      (!b.last_activity || daysBetween(b.last_activity.date, d.today) > 14)
  );
  if (idle.length)
    todos.push({
      key: 'idle',
      level: 'watch',
      Icon: IconClock,
      title: t('dashboard.todo.idle'),
      items: idle.map((b) => ({
        key: b.id,
        label: bname(b),
        section: section(b),
        meta: b.last_activity
          ? t('dashboard.todo.idleSince', { date: f.date(b.last_activity.date) })
          : t('dashboard.todo.idleNever'),
        to: '/branches',
        pref: ['branches.selected', b.id],
      })),
    });

  // طليعة بلا عريف، عدد خارج الحدّين، فرقة تحتاج قسمة، نشطون بلا طليعة (C1)
  if (d.staffing?.length)
    todos.push({
      key: 'staffing',
      level: 'watch',
      Icon: IconUsers,
      title: t('dashboard.todo.staffing'),
      items: d.staffing.map((b) => ({
        key: b.id,
        label: bname(b),
        section: section(b),
        meta: staffingLines(t, b).join(' · '),
        to: '/branches',
        pref: [
          ['branches.selected', b.id],
          ['branches.tab', 'groups'],
        ],
      })),
    });

  return todos;
}

/** Every kind of to-do, in list order, for the «Personnaliser» panel. */
const TODO_TYPES = [
  ['birthday-today', 'dashboard.todo.birthdayToday'],
  ['unmarked', 'dashboard.todo.unmarked'],
  ['my-decisions', 'dashboard.todo.myDecisions'],
  ['plan', 'dashboard.todo.notPlannedNext'],
  ['prep', 'dashboard.todo.noPrep'],
  ['birthday-tomorrow', 'dashboard.todo.birthdayTomorrow'],
  ['unpaid', 'dashboard.todo.unpaid'],
  ['dues-arrears', 'dashboard.todo.duesArrears'],
  ['evaluate', 'dashboard.todo.evaluate'],
  ['prepare-events', 'dashboard.todo.prepareEvents'],
  ['evaluate-events', 'dashboard.todo.evaluateEvents'],
  ['followup', 'dashboard.todo.followup'],
  ['late-decisions', 'dashboard.todo.lateDecisions'],
  ['promotions', 'dashboard.pendingPromotions'],
  ['missing-birth-date', 'admission.todoMissingBirth'],
  ['idle', 'dashboard.todo.idle'],
  ['staffing', 'dashboard.todo.staffing'],
];

/**
 * What a to-do holds right now. A masked to-do stays masked while this holds,
 * and comes back on its own once something new joins it (another séance, a
 * new name): masking says «seen», not «never again».
 */
const todoSig = (todo) => {
  const list = todo.items || todo.followup || todo.decisions;
  return [todo.count ?? '', ...(list ? list.map((i) => i.key ?? i.id) : [todo.meta ?? ''])].join('|');
};

// A dot on the icon's tile for what is due: red now, amber this week. What can wait has
// none. The words carry the meaning; the dot only repeats it.
const LEVEL_DOTS = {
  now: 'bg-destructive',
  week: 'bg-sun',
};

// One tint per subject, so a list of ten reads by its colours before its words
const TODO_TINTS = {
  'birthday-today': 1,
  'birthday-tomorrow': 1,
  unmarked: 6,
  'my-decisions': 2,
  plan: 4,
  prep: 3,
  unpaid: 1,
  'dues-arrears': 1,
  evaluate: 5,
  'evaluate-events': 5,
  'prepare-events': 2,
  followup: 3,
  'late-decisions': 5,
  promotions: 4,
  'missing-birth-date': 5,
  idle: 6,
  staffing: 2,
};

/**
 * «Mes تكاليف» opened: each one with its tick — a button for who follows decisions up
 * (meetings.followup), a plain mark otherwise — and the text, which opens its meeting.
 * Tick and text line up with the to-do's icon and title above: the tick's circle sits
 * on the icon's centre line, the text where the title starts.
 */
function DecisionList({ decisions, today, canFollow, busy, onToggle }) {
  const { t } = useTranslation();
  return (
    <ul className="divide-y divide-border">
      {decisions.map((x) => (
        <li key={x.id} className="flex items-start gap-2 ps-3 pe-4 sm:gap-3 sm:ps-5 sm:pe-5">
          <DecisionCheck
            status={x.status}
            busy={busy === x.id}
            onToggle={canFollow ? () => onToggle(x) : null}
            label={t(x.status === 'done' ? 'meeting.markOpen' : 'meeting.markDone', { text: x.text })}
          />
          <Link
            to={`/meetings/${x.meeting_id}`}
            className="focus-ring group/decision flex min-w-0 flex-1 items-start gap-3 rounded-md py-3 text-sm sm:py-2"
          >
            <span className="min-w-0 flex-1">
              <span
                className={cn(
                  'block font-medium [overflow-wrap:anywhere] group-hover/decision:text-primary',
                  x.status !== 'open' && 'text-muted-foreground'
                )}
              >
                <bdi>{userText(x.text)}</bdi>
              </span>
              {/* Mine, so no owner: the deadline, then the meeting it came from */}
              <DecisionMeta
                d={{ ...x, owner: null }}
                t={t}
                today={today}
                extra={[<span key="meeting">{userText(x.meeting_title)}</span>]}
              />
            </span>
            <IconArrow className="mt-0.5 shrink-0 text-muted-foreground rtl:rotate-180" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * One to-do. A single destination makes the whole row a link; several make it a
 * disclosure whose sub-list opens under it (the follow-up to-do opens the people,
 * «Mes تكاليف» its decisions, each with its tick). The row ends on one mark: the chevron
 * of a disclosure, which keeps «Masquer» as the last line of what it opens; or a link's
 * arrow, whose place the × takes on hover and on focus, and for good on a touch screen.
 */
function TodoRow({ todo, onDismiss, decisionProps, className }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const regionId = useId();
  const single = !todo.followup && !todo.decisions && todo.items?.length === 1 ? todo.items[0] : null;
  const target = todo.to ? todo : single;
  const meta = single ? [bidi(single.label), single.section, single.meta].filter(Boolean).join(' · ') : todo.meta;
  // A sub-list says how many it holds before it is opened
  const count = todo.count ?? (!target && todo.items?.length > 1 ? todo.items.length : null);
  const { Icon } = todo;

  // Rows run edge to edge inside a clipped card: the focus ring is drawn inside them.
  // Their insets follow the card header's (p-4, sm:p-5) so icon, title and end mark line up.
  const rowCls =
    'focus-ring flex min-h-16 w-full items-center gap-3.5 px-4 py-2.5 text-start transition-colors hover:bg-accent/50 focus-visible:[outline-offset:-2px]! sm:px-5';
  const dismissProps = {
    type: 'button',
    onClick: () => onDismiss(todo),
    'aria-label': t('dashboard.todo.dismissOne', { title: todo.title }),
  };
  const body = (
    <>
      <IconTile tint={TODO_TINTS[todo.key]} className="relative">
        <Icon />
        {LEVEL_DOTS[todo.level] && (
          <span className={cn('absolute -end-0.5 -top-0.5 size-2.5 rounded-full ring-2 ring-card', LEVEL_DOTS[todo.level])} />
        )}
      </IconTile>
      <span className="min-w-0 flex-1 py-px">
        <span className="block font-semibold leading-snug [overflow-wrap:anywhere]">{todo.title}</span>
        {meta && (
          <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground [overflow-wrap:anywhere]">
            <Facts text={meta} />
          </span>
        )}
      </span>
      {/* Counts sit in their own column, level with the icon, so a long title
          wraps on its own instead of pushing the number onto a line alone */}
      {count != null && <span className="shrink-0 text-[0.9375rem] font-semibold tabular-nums">{count}</span>}
      {target ? (
        <IconArrow className="text-muted-foreground/80 transition-opacity group-hover/todo:opacity-0 group-has-[button:focus-visible]/todo:opacity-0 pointer-coarse:opacity-0 rtl:rotate-180" />
      ) : (
        <IconChevronDown
          className={cn(
            'text-muted-foreground/80 transition-transform duration-200 ease-(--ease-out-soft)',
            open && 'rotate-180'
          )}
        />
      )}
    </>
  );

  // The hairline starts under the title, not under the icon
  const lineCls =
    'group/todo relative before:absolute before:inset-e-4 before:top-0 before:inset-s-18 before:h-px before:bg-border first:before:hidden sm:before:inset-e-5 sm:before:inset-s-19';

  if (target)
    return (
      <li className={cn(lineCls, className)}>
        <PrefLink to={target.to} pref={target.pref} className={rowCls}>
          {body}
        </PrefLink>
        {/* Beside the link, not in it: a button can't sit inside one */}
        <button
          {...dismissProps}
          title={t('dashboard.todo.dismiss')}
          className={cn(
            'focus-ring absolute end-2 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground/80 sm:end-3',
            'pointer-events-none opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100',
            'group-hover/todo:pointer-events-auto group-hover/todo:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100',
            'before:absolute before:left-1/2 before:top-1/2 before:h-11 before:w-11 before:-translate-x-1/2 before:-translate-y-1/2 before:content-[""]'
          )}
        >
          <IconX className="h-4 w-4" />
        </button>
      </li>
    );

  return (
    <li className={cn(lineCls, 'scroll-mt-20', className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => setOpen((v) => !v)}
        className={cn(rowCls, 'cursor-pointer')}
      >
        {body}
      </button>
      <div id={regionId} hidden={!open} className="mx-3 mb-2.5 overflow-hidden rounded-xl bg-field">
        {todo.followup ? (
          <div className="px-3.5 py-1">
            <FollowupList items={todo.followup} initial={5} />
          </div>
        ) : todo.decisions ? (
          <DecisionList decisions={todo.decisions} {...decisionProps} />
        ) : (
          <ul className="divide-y divide-border">
            {todo.items.map((item) => (
              <li key={item.key}>
                <PrefLink
                  to={item.to}
                  pref={item.pref}
                  className="focus-ring flex min-h-12 items-center gap-3 px-3.5 py-2.5 text-sm transition-colors hover:bg-secondary focus-visible:[outline-offset:-2px]!"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium [overflow-wrap:anywhere]">
                      <bdi>{item.label}</bdi>
                      {item.section && (
                        <span className="font-normal text-muted-foreground">
                          <Sep />
                          {item.section}
                        </span>
                      )}
                    </span>
                    {item.meta && (
                      <span className="block text-muted-foreground">
                        <Facts text={item.meta} />
                      </span>
                    )}
                  </span>
                  <IconArrow className="text-muted-foreground rtl:rotate-180" />
                </PrefLink>
              </li>
            ))}
          </ul>
        )}
        <div className="border-t border-border px-3.5">
          <button
            {...dismissProps}
            onClick={(e) => {
              // The list closes up where the row began, not at the end of what it had opened
              const row = e.currentTarget.closest('li');
              if (row.getBoundingClientRect().top < 0) row.scrollIntoView({ block: 'start', behavior: 'instant' });
              onDismiss(todo);
            }}
            className="focus-ring flex min-h-11 items-center gap-1.5 rounded text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <IconX />
            {t('dashboard.todo.dismiss')}
          </button>
        </div>
      </div>
    </li>
  );
}

/* ============================================================
   Follow-up — عناصر absent three activities in a row or more
   ============================================================ */


/* ============================================================
   À venir — the month ahead, day by day
   ============================================================ */

// Within one day: camps and دورات first, then the أنشطة, then meetings
const AGENDA_ORDER = { event: 0, plan: 1, meeting: 2 };
// Rows shown before «Afficher tout»: the next week or so, on most months
const AGENDA_ROWS = 6;

/**
 * What the coming month holds, one group per day: camps, دورات and sorties (starting, or
 * already under way — those open the list, under «En cours»), meetings opened ahead or
 * announced by the last one, and each فرقة's next نشاط on the plan with the state of its
 * بطاقة التحضير. A day's several أنشطة fold into one row that opens on them.
 */
function buildAgenda(d, t, lng) {
  const horizon = d.agenda?.days ?? 30;
  const rows = [];
  const plans = new Map();
  const live = d.branches.filter(isLive);
  for (const b of live) {
    const n = b.plan?.next;
    if (!n || daysBetween(d.today, n.date) > horizon) continue;
    // The بطاقة's state only for who reads them (upcoming_prep is null otherwise)
    const prep = b.upcoming_prep?.find((p) => p.date === n.date) ?? null;
    const state = n.done ? 'done' : !b.upcoming_prep ? null : prep ? 'prep' : 'noPrep';
    if (!plans.has(n.date)) plans.set(n.date, []);
    plans.get(n.date).push({
      key: b.id,
      branch: branchName(b, lng),
      section: sectionOf(b, live, lng, t),
      title: n.title,
      state,
      // The séance once there is one, else its بطاقة, else the فرقة's plan
      to: n.session_id ? `/sessions/${n.session_id}` : prep ? `/prep-cards/${prep.id}` : '/branches',
      pref:
        n.session_id || prep
          ? null
          : [
              ['branches.selected', b.id],
              ['branches.tab', 'plan'],
            ],
    });
  }
  for (const [date, items] of plans) rows.push({ key: `plan-${date}`, type: 'plan', date, items });
  for (const e of d.agenda?.events || [])
    rows.push({ key: `event-${e.event_id}`, type: 'event', date: e.start_date, ongoing: e.start_date < d.today, e });
  for (const m of d.agenda?.meetings || [])
    rows.push({ key: `meeting-${m.meeting_id}${m.announced ? '-next' : ''}`, type: 'meeting', date: m.date, m });
  rows.sort(
    (x, y) => !!y.ongoing - !!x.ongoing || x.date.localeCompare(y.date) || AGENDA_ORDER[x.type] - AGENDA_ORDER[y.type]
  );
  const days = [];
  for (const r of rows) {
    const day = r.ongoing ? 'ongoing' : r.date;
    if (days.at(-1)?.day !== day) days.push({ day, rows: [] });
    days.at(-1).rows.push(r);
  }
  return days;
}

/** The state of a planned نشاط: its séance exists, its بطاقة is written, or not yet. */
function PlanState({ state }) {
  const { t } = useTranslation();
  if (state === 'done') return <Badge variant="secondary">{t('dashboard.agenda.sessionCreated')}</Badge>;
  if (state === 'prep') return <Badge variant="success">{t('dashboard.agenda.prepReady')}</Badge>;
  if (state === 'noPrep') return <Badge variant="warning">{t('dashboard.agenda.noPrep')}</Badge>;
  return null;
}

const agendaRowCls =
  'focus-ring flex min-h-14 w-full items-center gap-3 rounded-lg px-2 py-2 text-start transition-colors hover:bg-accent/50';

function AgendaLine({ title, meta, badge, end }) {
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold leading-snug [overflow-wrap:anywhere]">{title}</span>
        {(meta || badge) && (
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-muted-foreground">
            {meta && (
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <Facts text={meta} />
              </span>
            )}
            {badge}
          </span>
        )}
      </span>
      {end}
    </>
  );
}

const arrowEnd = <IconArrow className="shrink-0 text-muted-foreground/80 rtl:rotate-180" />;

function AgendaRow({ r }) {
  const { t } = useTranslation();
  const f = useFmt();
  const [open, setOpen] = useState(false);
  const regionId = useId();

  if (r.type === 'event') {
    const { e } = r;
    const ready = readinessFacts(t, e);
    const meta = [
      t(`event.kind_${e.kind}`),
      // Weeks away at most: day and month say it, the year is noise
      (r.ongoing || e.end_date !== e.start_date) && t('dashboard.agenda.until', { date: f.short(e.end_date) }),
      e.place && bidi(userText(e.place)),
      e.participants > 0 && t('event.participantCount', { count: e.participants }),
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <li>
        {/* A camp not ready to leave opens on its safety tab, as in «À traiter» */}
        <Link to={`/events/${e.event_id}${ready && !ready.ready ? '?tab=safety' : ''}`} className={agendaRowCls}>
          <AgendaLine
            title={<bdi>{userText(e.title)}</bdi>}
            meta={meta}
            badge={<ReadinessBadge r={e} />}
            end={arrowEnd}
          />
        </Link>
      </li>
    );
  }

  if (r.type === 'meeting') {
    const { m } = r;
    // Announced only: its kind names it, and the meeting that set the date opens it
    const meta = m.announced
      ? t('dashboard.agenda.announced', { date: f.short(m.from_date) })
      : [t(`meeting.kind_${m.kind}`), m.start_time, m.place && bidi(userText(m.place))].filter(Boolean).join(' · ');
    return (
      <li>
        <Link to={`/meetings/${m.meeting_id}`} className={agendaRowCls}>
          <AgendaLine
            title={m.announced ? t(`meeting.kind_${m.kind}`) : <bdi>{userText(m.title)}</bdi>}
            meta={meta}
            end={arrowEnd}
          />
        </Link>
      </li>
    );
  }

  // أنشطة on the plan: one فرقة is a row of its own, several fold into one
  const { items } = r;
  if (items.length === 1) {
    const [x] = items;
    return (
      <li>
        <PrefLink to={x.to} pref={x.pref} className={agendaRowCls}>
          <AgendaLine
            title={<bdi>{userText(x.title)}</bdi>}
            meta={[bidi(x.branch), x.section].filter(Boolean).join(' · ')}
            badge={<PlanState state={x.state} />}
            end={arrowEnd}
          />
        </PrefLink>
      </li>
    );
  }
  const noPrep = items.filter((x) => x.state === 'noPrep').length;
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => setOpen((v) => !v)}
        className={cn(agendaRowCls, 'cursor-pointer')}
      >
        <AgendaLine
          title={t('dashboard.agenda.activities', { count: items.length })}
          meta={items.map((x) => bidi(x.branch) + (x.section ? ` (${x.section})` : '')).join(' · ')}
          badge={noPrep > 0 && <Badge variant="warning">{t('dashboard.agenda.noPrepCount', { count: noPrep })}</Badge>}
          end={
            <IconChevronDown
              className={cn(
                'shrink-0 text-muted-foreground/80 transition-transform duration-200 ease-(--ease-out-soft)',
                open && 'rotate-180'
              )}
            />
          }
        />
      </button>
      <ul id={regionId} hidden={!open} className="mb-1.5 divide-y divide-border overflow-hidden rounded-xl bg-field">
        {items.map((x) => (
          <li key={x.key}>
            <PrefLink
              to={x.to}
              pref={x.pref}
              className="focus-ring flex min-h-12 items-center gap-3 px-3.5 py-2.5 text-sm transition-colors hover:bg-secondary focus-visible:[outline-offset:-2px]!"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-medium [overflow-wrap:anywhere]">
                  <bdi>{userText(x.title)}</bdi>
                </span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
                  <span>
                    <bdi>{x.branch}</bdi>
                    {x.section && <Sep />}
                    {x.section}
                  </span>
                  <PlanState state={x.state} />
                </span>
              </span>
              {arrowEnd}
            </PrefLink>
          </li>
        ))}
      </ul>
    </li>
  );
}

/**
 * The «À venir» card. Each day says when it is from today («Demain», «Dans 3 jours»):
 * the date alone makes the reader count. The first days show, the rest on demand.
 */
function AgendaCard({ days, today }) {
  const { t } = useTranslation();
  const f = useFmt();
  const [all, setAll] = useState(false);
  const total = days.reduce((n, day) => n + day.rows.length, 0);
  // Whole days only: a day cut in half would read as all it holds
  let shown = days;
  if (!all && total > AGENDA_ROWS) {
    shown = [];
    let n = 0;
    for (const day of days) {
      if (n > 0 && n + day.rows.length > AGENDA_ROWS) break;
      shown.push(day);
      n += day.rows.length;
    }
  }
  const hidden = total - shown.reduce((n, day) => n + day.rows.length, 0);

  const dayLabel = (day) => {
    if (day === 'ongoing') return t('event.phase_ongoing');
    const n = daysBetween(today, day);
    if (n === 0) return t('common.today');
    if (n === 1) return t('dashboard.agenda.tomorrow');
    return t('dashboard.agenda.inDays', { count: n });
  };

  return (
    <Block id="dashboard-agenda" title={t('dashboard.agenda.title')} hint={days.length > 0 && t('dashboard.agenda.hint')}>
      {days.length ? (
        <ol className="px-2 pb-2 sm:px-3">
          {shown.map((day) => (
            <li key={day.day} className="flex gap-1.5 border-t border-border py-1.5 first:border-t-0">
              <div className="w-14 shrink-0 pt-2.5 text-center">
                {day.day === 'ongoing' ? (
                  <IconTent className="mx-auto mt-1.5 size-5 text-primary" />
                ) : (
                  <>
                    <span className="block text-xl font-semibold leading-none tracking-tight">{f.dayOfMonth(day.day)}</span>
                    <span className="mt-1 block text-xs leading-tight text-muted-foreground">{f.monthShort(day.day)}</span>
                  </>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="px-2 pt-2 text-xs font-medium text-muted-foreground">
                  {day.day === 'ongoing' ? dayLabel(day.day) : `${f.weekday(day.day)} · ${dayLabel(day.day)}`}
                </h3>
                <ul>
                  {day.rows.map((r) => (
                    <AgendaRow key={r.key} r={r} />
                  ))}
                </ul>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="px-4 pb-4 text-sm text-muted-foreground sm:px-5">{t('dashboard.agenda.empty')}</p>
      )}
      {(hidden > 0 || all) && (
        <div className="border-t border-border px-4 py-1 sm:px-5">
          <button type="button" onClick={() => setAll((v) => !v)} className="focus-ring min-h-11 rounded text-sm font-semibold text-primary hover:underline">
            {all ? t('dashboard.followup.showLess') : t('dashboard.agenda.showMore', { count: hidden })}
          </button>
        </div>
      )}
    </Block>
  );
}

/* ============================================================
   Présence charts
   ============================================================ */

/** A smooth line through the points, flat at each one: it never overshoots a figure. */
const curve = (pts) =>
  pts.reduce((d, [x, y], i) => {
    if (!i) return `M${x} ${y}`;
    const [px, py] = pts[i - 1];
    const m = (px + x) / 2;
    return `${d}C${m} ${py} ${m} ${y} ${x} ${y}`;
  }, '');

/**
 * Présence per activity day, one soft line, the latest day under the sun. Each day is a
 * column of its own over the drawing: focusable (one tab stop, arrow keys move), naming
 * its value, so the list itself is the table view; hover and focus show the same tooltip.
 */
function TrendChart({ points, height = 190 }) {
  const { t } = useTranslation();
  const f = useFmt();
  const fill = useId().replace(/[^\w-]/g, '');
  const last = points.length - 1;
  const [active, setActive] = useState(last);
  const [shown, setShown] = useState(null);
  const refs = useRef([]);

  if (!points.length)
    return <p className="py-8 text-center text-sm text-muted-foreground">{t('dashboard.trend.empty')}</p>;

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

  // The scale fits the figures, in round tens, and says so on its lines
  const rates = points.map((p) => p.rate ?? 0);
  const top = Math.min(100, Math.ceil((Math.max(...rates) + 6) / 10) * 10);
  const low = Math.max(0, Math.min(top - 20, Math.floor((Math.min(...rates) - 6) / 10) * 10));
  const y = (r) => 100 - ((r - low) / (top - low)) * 100;
  const step = top - low > 50 ? 25 : top - low > 30 ? 20 : 10;
  const lines = [];
  for (let v = Math.ceil(low / step) * step; v <= top; v += step) if (v > low) lines.push(v);
  const line = curve(points.map((p, i) => [((i + 0.5) / points.length) * 100, y(rates[i])]));
  const x0 = 50 / points.length;
  // A «05/10» needs ~37px a column; seven or more days on a phone leave ~28px,
  // so a narrow chart labels every other day, counting back from the latest
  const thin = points.length > 6;

  return (
    <div className="@container">
      <div className="relative pt-6" style={{ height: height + 24 }}>
        <div className="relative h-full">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 border-b border-border">
            {lines.map((v) => (
              <div key={v} className="absolute inset-x-0 border-t border-border" style={{ top: `${y(v)}%` }}>
                <span className="absolute -top-2 end-0 bg-card ps-2 text-xs leading-4 tabular-nums text-muted-foreground">{v} %</span>
              </div>
            ))}
          </div>
          {/* Drawn left to right; Arabic reads the weeks from the right, so it is mirrored */}
          <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-y-0 start-0 h-full w-[calc(100%-2.75rem)] overflow-visible rtl:-scale-x-100">
            <defs>
              <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--primary)" stopOpacity="0.2" />
                <stop offset="1" stopColor="var(--primary)" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={`${line}L${100 - x0} 100L${x0} 100Z`} fill={`url(#${fill})`} />
            <path d={line} fill="none" stroke="var(--primary)" strokeWidth="2.5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          <ul aria-label={t('dashboard.trend.title')} onKeyDown={onKeyDown} className="absolute inset-y-0 start-0 flex w-[calc(100%-2.75rem)]">
            {points.map((p, i) => {
              const latest = i === last;
              const open = shown === i;
              const edge = i === 0 ? 'start-0' : latest ? 'end-0' : 'left-1/2 -translate-x-1/2';
              return (
                <li
                  key={p.date}
                  ref={(el) => (refs.current[i] = el)}
                  tabIndex={i === active ? 0 : -1}
                  aria-label={t('dashboard.trend.bar', { date: f.date(p.date), rate: p.rate, present: p.present, marked: p.marked })}
                  onPointerEnter={() => setShown(i)}
                  onPointerLeave={() => setShown((s) => (s === i ? null : s))}
                  onFocus={() => {
                    setActive(i);
                    setShown(i);
                  }}
                  onBlur={() => setShown((s) => (s === i ? null : s))}
                  className="focus-ring relative h-full min-w-0 flex-1 rounded-md"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute left-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card transition-opacity duration-150',
                      latest ? 'size-3.5 bg-sun shadow-[0_0_0_7px_color-mix(in_oklab,var(--sun)_24%,transparent)]' : 'bg-primary',
                      !latest && !open && 'opacity-0'
                    )}
                    style={{ top: `${y(rates[i])}%` }}
                  />
                  {latest && !open && (
                    <span
                      aria-hidden="true"
                      className="absolute left-1/2 -translate-x-1/2 text-sm font-semibold whitespace-nowrap tabular-nums"
                      style={{ bottom: `calc(${100 - y(rates[i])}% + 0.875rem)` }}
                    >
                      {p.rate} %
                    </span>
                  )}
                  {open && (
                    // Short lines that never wrap: at 1× zoom, max-content rounding
                    // used to drop the «10» of «الحضور: 9 من 10» onto a line alone
                    <span
                      aria-hidden="true"
                      className={cn(
                        'pointer-events-none absolute z-10 w-max rounded-xl bg-popover px-3 py-2 text-xs whitespace-nowrap text-popover-foreground shadow-lg ring-1 ring-border',
                        edge
                      )}
                      style={y(rates[i]) > 45 ? { bottom: `calc(${100 - y(rates[i])}% + 0.875rem)` } : { top: `calc(${y(rates[i])}% + 0.875rem)` }}
                    >
                      <span className="block text-sm font-semibold tabular-nums">{p.rate} %</span>
                      <span className="block text-muted-foreground">
                        {p.week ? t('dashboard.trend.week', { date: f.date(p.week) }) : f.dayCap(p.date)}
                      </span>
                      <span className="block text-muted-foreground">{t('dashboard.trend.tip', { present: p.present, marked: p.marked })}</span>
                      {p.sessions > 1 && (
                        <span className="block text-muted-foreground">{t('dashboard.trend.sessions', { count: p.sessions })}</span>
                      )}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      <div aria-hidden="true" className="mt-2 flex w-[calc(100%-2.75rem)]">
        {/* Centred and never cut: a label a hair wider than its column spills
            evenly either side instead of ending in «05/…» */}
        {points.map((p, i) => (
          <span
            key={p.date}
            className={cn(
              'flex min-w-0 flex-1 justify-center whitespace-nowrap text-xs tabular-nums text-muted-foreground',
              thin && (last - i) % 2 === 1 && '@max-[20.5rem]:invisible'
            )}
          >
            {f.short(p.date)}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Ratio bar beside a number that already states it — decoration, hidden from AT. */
function Meter({ value, className }) {
  const pct = Math.max(0, Math.min(100, value || 0));
  return (
    <span aria-hidden="true" className={cn('block h-2 overflow-hidden rounded-full bg-foreground/10', className)}>
      <span className="animate-grow-x block h-full origin-left rounded-full bg-primary rtl:origin-right" style={{ width: `${pct}%` }} />
    </span>
  );
}

/* ============================================================
   Page parts
   ============================================================ */

function RecentList({ items }) {
  const { t, i18n } = useTranslation();
  const f = useFmt();
  return (
    <ul className="divide-y divide-border">
      {items.map((x) => {
        const where =
          x.kind === 'leaders'
            ? t('session.kindLeaders')
            : x.kind === 'group'
              ? t('session.kindGroup')
              : [
                  x.kind === 'visit' && t('session.kindVisit'),
                  bidi(branchName(x, i18n.language)) + (x.branch_count > 1 ? ` ${bidi(`+${x.branch_count - 1}`)}` : ''),
                ]
                  .filter(Boolean)
                  .join(' · ');
        const counted = x.kind === 'activity' || x.kind === 'leaders';
        return (
          <li key={x.id}>
            <Link
              to={`/sessions/${x.id}`}
              className="focus-ring -mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-accent/50"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-medium [overflow-wrap:anywhere]">{x.title}</span>
                <span className="block text-xs text-muted-foreground">
                  <Facts text={`${f.date(x.date)} · ${where}`} />
                </span>
              </span>
              {/* The figures keep their own column at the row's end: dropped under
                  the title on some rows only, they read as a ragged list */}
              <span className="flex shrink-0 flex-col items-end gap-1.5 sm:flex-row sm:items-center">
                {x.unconfirmed ? (
                  <Badge variant="warning">{t('session.unconfirmed')}</Badge>
                ) : (
                  x.unmarked_count > 0 && (
                    <Badge variant="warning">{t('dashboard.recent.unmarked', { count: x.unmarked_count })}</Badge>
                  )
                )}
                <span className="whitespace-nowrap text-sm tabular-nums text-muted-foreground">
                  {counted
                    ? t('dashboard.recent.result', { present: x.present_count, marked: x.present_count + x.absent_count })
                    : t('dashboard.recent.present', { count: x.present_count })}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * One part of the page: a stretch of the white sheet on a phone, a card of its own from
 * 1024px. `action` sits at the end of its title; so does `hint`, or under it for want of room.
 */
function Block({ id, title, hint, action, className, children }) {
  return (
    <section
      aria-labelledby={id}
      className={cn('border-t border-border pt-4 pb-3 first:border-t-0 lg:overflow-hidden lg:rounded-2xl lg:border-t-0 lg:bg-card lg:pt-0.5 lg:pb-0 lg:shadow-sm', className)}
    >
      <header className={cn('flex min-h-12 items-center gap-x-3 px-4 sm:px-5', hint && 'lg:flex-wrap lg:justify-between lg:py-3')}>
        <h2 id={id} className="min-w-0 text-xl font-semibold leading-snug tracking-[-0.018em] lg:text-[1.0625rem] lg:tracking-[-0.012em]">
          {title}
        </h2>
        {hint && <p className="hidden text-[0.8125rem] text-muted-foreground lg:block">{hint}</p>}
        {action && <div className={cn('flex shrink-0 items-center gap-2.5', !hint && 'ms-auto')}>{action}</div>}
      </header>
      {children}
    </section>
  );
}

/** One key figure. In a strip on a wide screen, two by two on a phone. */
function Kpi({ label, value, context, to }) {
  const body = (
    <>
      <span className="block self-end text-[0.8125rem] text-muted-foreground sm:text-sm">{label}</span>
      <span className="mt-0.5 block text-[1.625rem] font-semibold leading-tight tracking-[-0.025em] whitespace-nowrap">{value}</span>
      {context && <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">{context}</span>}
    </>
  );
  // Three rows shared across the strip: where a label takes two lines, every figure waits for it
  const cls =
    'grid h-full content-start rounded-xl bg-field px-4 py-3.5 lg:row-span-3 lg:grid-rows-subgrid lg:rounded-2xl lg:bg-transparent lg:px-5 lg:py-4';
  return to ? (
    <Link to={to} className={cn(cls, 'focus-ring transition-colors hover:bg-secondary lg:hover:bg-accent/60')}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** One label and its value on a line, in a فرقة's card. */
function Line({ label, children }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="truncate text-muted-foreground">{label}</dt>
      <dd className="shrink-0 font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

/** A فرقة's last weeks as small bars, the latest in the lagoon teal — read out in words. */
function MiniTrend({ b }) {
  const points = (b.trend || []).slice(-8);
  if (points.length < 2) return <div className="mt-3 h-9" />;
  const top = Math.max(50, ...points.map((p) => p.rate ?? 0));
  return (
    <div role="img" aria-label={points.map((p) => rateText(p.rate)).join(', ')} className="mt-3 flex h-9 items-end gap-1">
      {points.map((p, i) => (
        <span
          key={p.date ?? i}
          className={cn('flex-1 rounded-[3px]', i === points.length - 1 ? 'bg-primary' : 'bg-primary/22')}
          style={{ height: `${Math.max(8, ((p.rate ?? 0) / top) * 100)}%` }}
        />
      ))}
    </div>
  );
}

/** One dot a فرقة: full when its next day is ready. The words beside them say the same. */
function ReadyDots({ states, className }) {
  return (
    <span aria-hidden="true" className={cn('flex gap-1.5', className)}>
      {states.map((x) => (
        <span key={x.b.id} className={cn('size-2.25 rounded-full', x.state === 'ready' ? 'bg-primary' : 'ring-[1.75px] ring-inset ring-input')} />
      ))}
    </span>
  );
}

/** What a فرقة still owes its next نشاط, with the way to it — for who may do it. Amber once the day has come. */
function DayState({ x, lng, f }) {
  const { t } = useTranslation();
  const { can } = usePerms();
  if (x.state === 'ready')
    return (
      <span className="flex items-center justify-end gap-1.5 text-sm font-semibold text-accent-foreground">
        <IconCheck strokeWidth={2.25} />
        {t('dashboard.day.ready')}
      </span>
    );
  const late = x.late && 'text-warning';
  const cls = cn(
    'focus-ring inline-flex h-9 items-center whitespace-nowrap rounded-lg bg-field px-3.5 text-[0.8125rem] font-semibold transition-colors hover:bg-secondary',
    late
  );
  const name = [branchName(x.b, lng), x.section].filter(Boolean).join(' · ');
  if (x.state === 'noPrep')
    return can('prep.manage') ? (
      <Link
        to={`/prep-cards?${new URLSearchParams({ new: '1', branch: String(x.b.id), date: x.b.plan.next.date, title: x.b.plan.next.title })}`}
        aria-label={`${t('dashboard.day.writePrep')} — ${name}, ${f.day(x.b.plan.next.date)}`}
        className={cls}
      >
        {t('dashboard.day.writePrep')}
      </Link>
    ) : (
      <span className={cn('text-[0.8125rem] font-semibold text-muted-foreground', late)}>{t('dashboard.agenda.noPrep')}</span>
    );
  // For who may not choose it, the row has said it: «Rien au plan»
  return can('branches.plan') ? (
    <PrefLink
      to={`/branches?b=${x.b.id}`}
      pref={['branches.tab', 'plan']}
      aria-label={`${t('dashboard.day.choose')} — ${name}`}
      className={cls}
    >
      {t('dashboard.day.choose')}
    </PrefLink>
  ) : null;
}

/**
 * The landscape at the top of the home, with what a phone keeps there: the emblem, the bell
 * and the account. `children`: the day it announces.
 */
function Landscape({ report, children }) {
  const { t } = useTranslation();
  const { section } = useSection();
  return (
    // A phone held sideways has 360px of height: the picture leaves room for the list
    <header className="relative h-[calc(26rem+env(safe-area-inset-top,0px))] overflow-hidden max-lg:[@media(max-height:480px)]:h-[calc(14.5rem+env(safe-area-inset-top,0px))] lg:h-86 lg:rounded-[1.625rem]">
      {/* Cropped from its right: the title stays on the sky, clear of the sun and of the peak */}
      <Scene className="absolute inset-0 size-full sm:object-[30%_100%] sm:rtl:-scale-x-100 lg:object-[0%_62%]" />
      <div className="relative flex h-full flex-col px-4 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] sm:px-5 lg:px-8 lg:pt-5">
        <div className="flex h-11 items-center gap-2 lg:justify-end">
          <img src="/logo-mark.png" alt="" width={36} height={36} className="size-9 lg:hidden" />
          <span className="min-w-0 flex-1 lg:hidden">
            <span className="block truncate font-semibold leading-tight">{t('app.name')}</span>
            {section && <span className="block truncate text-xs font-medium opacity-80">{t(`section.name${section}`)}</span>}
          </span>
          <span className="flex items-center gap-1.5 lg:hidden">
            <PresenceButton navItems={NAV_ITEMS} className="bg-white/55 text-foreground hover:bg-white/80 dark:bg-white/12 dark:hover:bg-white/20" />
            <NotificationsBell variant="ghost" className="size-11 rounded-full bg-white/55 hover:bg-white/80 dark:bg-white/12 dark:hover:bg-white/20" iconClassName="size-5" />
            <AccountButton />
          </span>
          <span className="hidden lg:block">
            <PeriodReportButton month={report} />
          </span>
        </div>
        {/* The page's name, for the browser tab and for who cannot see the picture */}
        <h1 className="sr-only">{t('dashboard.title')}</h1>
        {children}
      </div>
    </header>
  );
}

/** The day being fetched: the lines it will take, light on the picture. */
function DayWait() {
  return (
    <div aria-hidden="true" className="[--skeleton:rgb(255_255_255/0.45)] dark:[--skeleton:rgb(255_255_255/0.12)]">
      <Skeleton className="mt-6 h-3.5 w-52 lg:mt-2" />
      <Skeleton className="mt-3 h-8 w-72 max-w-full rounded-lg lg:h-10 lg:w-96" />
      <Skeleton className="mt-3.5 h-4 w-24" />
    </div>
  );
}

/** What the sheet under the picture will hold: the figures of a wide screen, then the rows to do. */
function SheetWait() {
  const rows = (n, className) => (
    <ul className={cn('px-4 pb-4 sm:px-5', className)}>
      {Array.from({ length: n }, (_, i) => (
        <li key={i} className="flex items-center gap-3.5 py-3">
          <Skeleton className="size-11 shrink-0 rounded-xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-1/2" />
            <Skeleton className="h-3 w-3/4" />
          </div>
        </li>
      ))}
    </ul>
  );
  return (
    <div aria-hidden="true">
      <div className="relative z-10 -mt-11.5 mb-4.5 hidden rounded-2xl bg-card p-1 shadow-sm lg:grid lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-2.5 px-5 py-5">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-6 w-20" />
            <Skeleton className="h-3 w-36 max-w-full" />
          </div>
        ))}
      </div>
      <div className="xl:grid xl:grid-cols-[minmax(0,1.62fr)_minmax(0,1fr)] xl:items-start xl:gap-4.5">
        <div className="hidden space-y-1 rounded-2xl bg-card px-5 py-5 shadow-sm xl:block">
          <Skeleton className="mb-4 h-5 w-64" />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex h-13 items-center justify-between">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-8 w-28 rounded-lg" />
            </div>
          ))}
        </div>
        <div className="lg:rounded-2xl lg:bg-card lg:shadow-sm">
          <div className="px-4 pt-6 pb-2 sm:px-5 lg:pt-5">
            <Skeleton className="h-5 w-36" />
          </div>
          {rows(4)}
        </div>
      </div>
    </div>
  );
}

// The sheet under the picture, the same element before and after the figures land
const SHEET =
  'relative -mt-11 -mb-[calc(var(--bottomnav-h)+1.5rem)] rounded-t-3xl bg-card pt-2 pb-[calc(var(--bottomnav-h)+2rem)] lg:mx-7 lg:mt-0 lg:mb-0 lg:rounded-none lg:bg-transparent lg:p-0';

/**
 * Accueil. The emblem's landscape carries the next day of نشاط; the sheet under it says
 * what that day still needs, then what asks for an action, then the figures. On a phone it
 * is one white sheet to read down; on a wide screen the same parts are cards, in two
 * columns once there is room.
 * Each part is only there when the account may open the page it summarises — the server
 * leaves the rest out.
 */
export default function Dashboard() {
  const { t, i18n } = useTranslation();
  const f = useFmt();
  const { user } = useAuth();
  const { can } = usePerms();
  const { section } = useSection();
  // The phone's status bar continues the picture's sky
  const { setChromeTint } = useTheme();
  useEffect(() => {
    setChromeTint('--scene-top');
    return () => setChromeTint(null);
  }, [setChromeTint]);
  const res = useFetch('/dashboard');
  const d = res.data;
  const [sp] = useSearchParams();
  const reportMonth = sp.get('report');
  // تكاليف ticked off (or opened again) on this visit: id → status
  const [decided, setDecided] = useState({});
  const [decisionBusy, setDecisionBusy] = useState(null);
  const todos = useMemo(
    () => (d ? buildTodos(d, t, f, i18n.language, decided) : []),
    [d, t, f, i18n.language, decided]
  );
  const agenda = useMemo(() => (d ? buildAgenda(d, t, i18n.language) : []), [d, t, i18n.language]);
  // Kept on the server, so they follow the account to every device: kinds turned
  // off for good, and to-dos masked until they change (key → what they held)
  const todoPrefs = useFetch('/me/settings/dashboard.todo');
  const hiddenKinds = todoPrefs.data?.hidden ?? [];
  const masked = todoPrefs.data?.masked ?? {};
  const [customizing, setCustomizing] = useState(false);
  const toast = useToast();
  // Shown at once, saved behind; a failed save puts the previous choice back
  const saveTodoPrefs = (patch) => {
    const prev = todoPrefs.data;
    const next = { hidden: hiddenKinds, masked, ...patch };
    todoPrefs.setData(next);
    api.put('/me/settings/dashboard.todo', next).catch(() => {
      todoPrefs.setData(prev);
      toast.error(t('dashboard.todo.saveFailed'));
    });
    return next;
  };
  const kept = todos.filter((todo) => !hiddenKinds.includes(todo.key));
  const shownTodos = kept.filter((todo) => masked[todo.key] !== todoSig(todo));
  const maskedCount = kept.length - shownTodos.length;
  const setHiddenKinds = (hidden) => saveTodoPrefs({ hidden });
  const setMasked = (m) => saveTodoPrefs({ masked: m });
  const dismissTodo = (todo) => {
    // Only what is still on the list is kept: a to-do gone and back is new again
    setMasked({
      ...Object.fromEntries(todos.filter((x) => masked[x.key] === todoSig(x)).map((x) => [x.key, masked[x.key]])),
      [todo.key]: todoSig(todo),
    });
    toast.info(t('dashboard.todo.dismissed'));
  };
  const toggleKind = (key) =>
    setHiddenKinds(hiddenKinds.includes(key) ? hiddenKinds.filter((k) => k !== key) : [...hiddenKinds, key]);
  // A تكليف ticked here is ticked at once; a refusal puts it back and says why
  const toggleDecision = async (x) => {
    const next = x.status === 'done' ? 'open' : 'done';
    setDecided((s) => ({ ...s, [x.id]: next }));
    setDecisionBusy(x.id);
    try {
      await api.put(`/meetings/${x.meeting_id}/decisions/${x.id}/status`, { status: next });
    } catch (err) {
      setDecided((s) => ({ ...s, [x.id]: x.status }));
      toast.error(displayError(err));
    } finally {
      setDecisionBusy(null);
    }
  };
  const decisionProps = {
    today: d?.today,
    // Without meetings.followup the only تكاليف listed are his own (my_decisions): he ticks them
    canFollow: can('meetings.followup') || !!user?.leader_id,
    busy: decisionBusy,
    onToggle: toggleDecision,
  };

  // I1 : le rappel du 1er du mois ouvre ici, sur le mois écoulé (?report=YYYY-MM). Le bouton
  // est à deux places selon l'écran ; un seul des deux ouvre, sinon deux fenêtres se bloquent
  const report = /^\d{4}-\d{2}$/.test(reportMonth || '') ? reportMonth : null;

  // Settings too: otherwise masked to-dos flash in, then vanish. The same picture stays in
  // place when they land (same element, same spot): only the words come in.
  if (res.loading || todoPrefs.loading)
    return (
      <div className="-mx-(--gutter) lg:mx-0" aria-busy="true" aria-live="polite">
        <Landscape report={report}>
          <DayWait />
        </Landscape>
        <div data-page-sheet="" className={SHEET}>
          <SheetWait />
        </div>
      </div>
    );
  if (res.error)
    return (
      <div className="space-y-6 max-lg:pt-6">
        {/* The title stays: the home screen still says where it is */}
        <PageHeader title={t('dashboard.title')} />
        <ErrorState message={t('error.loadFailed')} onRetry={res.reload} retryLabel={t('error.retry')} />
      </div>
    );

  const lng = i18n.language;
  const live = d.branches.filter(isLive);
  const empty = d.branches.filter((b) => !isLive(b));
  const month = f.month(d.today.slice(0, 7));

  const delta =
    d.month?.rate != null && d.month.prev_rate != null
      ? t('dashboard.vsPrev', {
          // Isolated, so an Arabic line keeps the sign before the digits: «−2», not «2−»
          delta: bidi(`${d.month.rate - d.month.prev_rate >= 0 ? '+' : '−'}${Math.abs(d.month.rate - d.month.prev_rate)}`),
          month: f.month(d.month.prev_month),
        })
      : null;

  const kpis = [
    d.members != null && {
      key: 'members',
      label: t('dashboard.members'),
      value: d.members,
      // Les inscriptions du mois d'abord : c'est ce qu'on vient voir ici
      context: (d.new_members != null || d.leaders != null) && (
        <>
          {d.new_members != null && t('dashboard.newMembers', { count: d.new_members, month })}
          {d.new_members != null && d.leaders != null && <Sep />}
          {d.leaders != null && unbroken(t('dashboard.leadersExtra', { count: d.leaders }))}
        </>
      ),
      to: '/members',
    },
    // Early in a month nothing is marked yet: lead with the month just closed
    // instead of a dash over «0 sur 0», and say why
    d.month &&
      (d.month.rate == null && d.month.prev_rate != null
        ? {
            key: 'rate',
            label: t('dashboard.monthRate', { month: f.month(d.month.prev_month) }),
            value: rateText(d.month.prev_rate),
            context: t('dashboard.monthRateNone', { month }),
          }
        : {
            key: 'rate',
            label: t('dashboard.monthRate', { month }),
            value: rateText(d.month.rate),
            context:
              delta ||
              (d.month.marked
                ? t('dashboard.monthRateContext', { present: d.month.present, marked: d.month.marked })
                : t('dashboard.monthRateNone', { month })),
          }),
    d.month && {
      key: 'activities',
      label: t('dashboard.monthActivities', { month }),
      value: d.month.activities,
      context: t('dashboard.seasonActivities', { count: d.month.season_activities }),
      to: '/sessions',
    },
    // Money is its own permission: without it the fourth figure is the promotions queue
    d.month?.collected != null
      ? {
          key: 'collected',
          label: t('dashboard.collected', { month }),
          value: fmtAmount(d.month.collected),
          context: t('dashboard.collectedContext'),
        }
      : d.promotions && {
          key: 'promotions',
          label: t('dashboard.pendingPromotions'),
          value: d.promotions.count,
          to: '/promotions',
        },
  ].filter(Boolean);

  const lastCell = (b) =>
    b.last_activity ? (
      <>
        <Link
          to={`/sessions/${b.last_activity.id}`}
          // The pseudo-element takes the 17px line to a thumb's height, as on «Voir tout»
          className='focus-ring relative rounded font-medium tabular-nums before:absolute before:-inset-x-1 before:-inset-y-3 before:content-[""] hover:text-primary hover:underline'
        >
          {f.date(b.last_activity.date)}
        </Link>
        <span className="block text-xs text-muted-foreground">
          {f.ago(daysBetween(b.last_activity.date, d.today))}
        </span>
      </>
    ) : (
      <span className="text-muted-foreground">{t('dashboard.branches.noActivity')}</span>
    );
  const planCell = (b) =>
    b.plan.due ? (
      <span className="block min-w-16">
        <span className="block text-xs tabular-nums">
          {t('dashboard.branches.planDone', { done: b.plan.due_done, due: b.plan.due })}
        </span>
        <Meter value={(b.plan.due_done / b.plan.due) * 100} className="mt-1 h-1.5" />
      </span>
    ) : (
      <span className="text-muted-foreground">—</span>
    );
  // The count opens those very عناصر, in their فرقة's list, ready to call down the rows.
  // A centred 44px square for the hit area: a one-digit count is narrower than a thumb
  const followCell = (b) =>
    b.followup_count > 0 ? (
      <Link
        to={`/members?branch=${b.id}&follow=1`}
        aria-label={t('dashboard.branches.followupOpen', { count: b.followup_count, branch: branchName(b, lng) })}
        className='focus-ring relative rounded font-medium tabular-nums text-destructive underline-offset-2 before:absolute before:left-1/2 before:top-1/2 before:h-11 before:w-11 before:-translate-x-1/2 before:-translate-y-1/2 before:content-[""] hover:underline'
      >
        {b.followup_count}
      </Link>
    ) : (
      <span className="tabular-nums text-muted-foreground">0</span>
    );
  // And the head count, its فرقة's roster
  const membersCell = (b) =>
    b.member_count ? (
      <Link
        to={`/members?branch=${b.id}`}
        aria-label={t('dashboard.branches.membersOpen', { count: b.member_count, branch: branchName(b, lng) })}
        className='focus-ring relative rounded tabular-nums underline-offset-2 before:absolute before:left-1/2 before:top-1/2 before:h-11 before:w-11 before:-translate-x-1/2 before:-translate-y-1/2 before:content-[""] hover:text-primary hover:underline'
      >
        {b.member_count}
      </Link>
    ) : (
      <span className="tabular-nums">{b.member_count ?? '—'}</span>
    );
  const namesake = (b) => sectionOf(b, live, lng, t);
  const hasSessions = !!d.month;
  const planned = live.filter((b) => b.plan);
  const hasPlan = planned.length > 0;
  const hasFollowup = d.followup != null;
  // Shown as soon as the account reads one of what it gathers, even with nothing ahead:
  // «Rien de prévu» is an answer too
  const hasAgenda = !!(d.agenda?.events || d.agenda?.meetings || hasPlan);

  // The next day of نشاط, and what each فرقة has ready for it: a subject on the plan, then
  // its بطاقة — left out of account for who may not read the بطاقات (upcoming_prep null)
  const dayOf = (b) => b.next_day || d.next_day;
  const states = planned.map((b) => {
    const n = b.plan.next;
    const state =
      !n || n.date > dayOf(b)
        ? 'noPlan'
        : n.done || !b.upcoming_prep || b.upcoming_prep.some((p) => p.date === n.date)
          ? 'ready'
          : 'noPrep';
    return { b, state, subject: state === 'noPlan' ? null : n.title, section: namesake(b), late: dayOf(b) <= d.today };
  });
  const ready = states.filter((x) => x.state === 'ready').length;
  const until = d.next_day ? daysBetween(d.today, d.next_day) : null;
  const readyLine = t('dashboard.day.readyCount', { ready, total: states.length });
  // «Rien au plan» and «Fiche à rédiger» have their own table beside the list on a wide
  // screen — unless both were turned off in «Personnaliser»
  const hasTable = hasPlan && !(hiddenKinds.includes('plan') && hiddenKinds.includes('prep'));
  const inTable = (todo) => hasTable && (todo.key === 'plan' || todo.key === 'prep');
  const nowTodos = shownTodos.filter((x) => x.level !== 'watch');
  const laterTodos = shownTodos.filter((x) => x.level === 'watch');
  const todoRows = (list) => {
    // The first one a wide screen shows has no hairline above it there
    const first = list.find((todo) => !inTable(todo));
    return (
      <ul>
        {list.map((todo) => (
          <TodoRow
            key={todo.key}
            todo={todo}
            onDismiss={dismissTodo}
            decisionProps={decisionProps}
            className={inTable(todo) ? 'lg:hidden' : todo === first && 'lg:before:hidden'}
          />
        ))}
      </ul>
    );
  };

  return (
    <div className="-mx-(--gutter) lg:mx-0">
      {/* ---------- The landscape, and the day it announces ---------- */}
      <Landscape report={report}>
        <p className="mt-5 text-sm font-medium opacity-80 lg:mt-1">
          {f.dayCap(d.today)}
          <Sep />
          {t('dashboard.season', { year: d.year })}
        </p>
        {d.next_day && (
          <>
            {/* Smaller on a narrow phone: one line, and what follows stays on the sky */}
            <p className="mt-1 text-[2.125rem] font-semibold leading-[1.14] tracking-[-0.03em] text-balance max-[380px]:text-[1.875rem] max-[340px]:text-[1.625rem] lg:text-[2.75rem] rtl:tracking-normal">
              {f.dayCap(d.next_day)}
            </p>
            <p className="mt-2 text-[0.9375rem] font-medium opacity-85 first-letter:uppercase lg:text-base">
              {until === 0 ? t('common.today') : until === 1 ? t('dashboard.agenda.tomorrow') : t('dashboard.agenda.inDays', { count: until })}
              {/* The list under the picture says it, unless it was turned off */}
              {states.length > 1 && !hasTable && <span className="max-lg:hidden"><Sep />{readyLine}</span>}
            </p>
          </>
        )}
      </Landscape>

      {/* ---------- The sheet ---------- */}
      <div data-page-sheet="" className={SHEET}>
        {kpis.length > 0 && (
          <section
            aria-label={t('dashboard.figures')}
            className="relative z-10 -mt-11.5 mb-4.5 hidden rounded-2xl bg-card p-1 shadow-sm lg:grid lg:auto-cols-fr lg:grid-flow-col lg:grid-rows-[auto_auto_1fr] [&>*+*]:relative [&>*+*]:before:absolute [&>*+*]:before:inset-y-5 [&>*+*]:before:start-0 [&>*+*]:before:w-px [&>*+*]:before:bg-border"
          >
            {kpis.map(({ key, ...k }) => (
              <div key={key} className="row-span-3 grid grid-rows-subgrid">
                <Kpi {...k} />
              </div>
            ))}
          </section>
        )}

        <div className="space-y-3 px-4 pt-3 empty:hidden sm:px-5 lg:mb-4.5 lg:px-0 lg:pt-0">
          {!user?.impersonated_by && <PushPrompt />}
          {/* Le قائد voit tout de suite ce qu'il a payé et ce qu'il doit encore */}
          {user?.leader_id && <LeaderDuesCard endpoint="/me/dues" compact />}
        </div>

        <div
          className={cn(
            // Two columns from 1280px: any narrower, words break in half
            'flex flex-col lg:gap-4.5',
            // An account that reads neither the séances nor the plan has one column, and all of it
            (hasTable || hasSessions || live.length > 0) && 'xl:grid xl:grid-cols-[minmax(0,1.62fr)_minmax(0,1fr)] xl:items-start'
          )}
        >
          <div className="contents xl:block xl:space-y-4.5 xl:empty:hidden">
            {hasTable && (
              <div className="@container hidden lg:block">
                <Block
                  id="dashboard-day"
                  title={t('dashboard.day.title', { day: f.weekday(d.next_day) })}
                  action={
                    states.length > 1 && (
                      <>
                        {states.length <= 12 && <ReadyDots states={states} className={states.length > 6 && '@max-[41rem]:hidden'} />}
                        <span className="text-[0.8125rem] text-muted-foreground">{readyLine}</span>
                      </>
                    )
                  }
                >
                  <table className="w-full">
                    <thead className="sr-only">
                      <tr>
                        <th scope="col">{t('dashboard.branches.branch')}</th>
                        <th scope="col">{t('dashboard.day.subject')}</th>
                        <th scope="col">{t('dashboard.day.state')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {states.map((x) => (
                        <tr key={x.b.id} className="border-t border-border transition-colors first:border-t-0 hover:bg-accent/40">
                          <th scope="row" className="h-13 py-1.5 ps-5 pe-3 text-start text-base font-semibold whitespace-nowrap">
                            <Link to={`/branches?b=${x.b.id}`} className="focus-ring rounded hover:text-primary">
                              <bdi>{branchName(x.b, lng)}</bdi>
                            </Link>
                            {x.section && <span className="block text-[0.8125rem] font-normal text-muted-foreground">{x.section}</span>}
                          </th>
                          <td className="w-full max-w-0 px-3 py-1">
                            {x.subject ? (
                              <span className="block [overflow-wrap:anywhere]">
                                <bdi>{userText(x.subject)}</bdi>
                              </span>
                            ) : (
                              <span className="text-muted-foreground">{t('dashboard.day.nothing')}</span>
                            )}
                            {(x.b.leader_name || dayOf(x.b) !== d.next_day) && (
                              <span className="block text-[0.8125rem] text-muted-foreground">
                                {/* It meets on another day than the one the block announces */}
                                {dayOf(x.b) !== d.next_day && <bdi>{f.dayCap(dayOf(x.b))}</bdi>}
                                {x.b.leader_name && dayOf(x.b) !== d.next_day && <Sep />}
                                {x.b.leader_name && <bdi>{x.b.leader_name}</bdi>}
                              </span>
                            )}
                          </td>
                          <td className="ps-3 pe-5 text-end whitespace-nowrap">
                            <DayState x={x} lng={lng} f={f} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Block>
              </div>
            )}

            {hasSessions && (
              <div className="max-xl:order-4 max-lg:border-t max-lg:border-border">
                <Block id="dashboard-trend" title={t('dashboard.trend.title')} hint={t('dashboard.trend.hint')}>
                  <div className="px-4 pb-4 sm:px-5 lg:pb-5">
                    <TrendChart points={d.trend} />
                  </div>
                </Block>
              </div>
            )}

            {live.length > 0 && (
              <div className="max-xl:order-5 max-lg:border-t max-lg:border-border">
                <Block id="dashboard-branches" title={t('dashboard.branches.title')}>
                  {/* From 1024px: one row a فرقة, columns to compare down */}
                  <Table className="hidden lg:block [&_tr>:last-child]:pe-5">
                    <thead>
                      <tr className="border-y border-border bg-field/70 [&>th]:h-auto [&>th]:py-2.5 [&>th]:leading-4 [&>th]:whitespace-normal">
                        <Th className="ps-5">{t('dashboard.branches.branch')}</Th>
                        <Th className="text-end">{t('dashboard.branches.members')}</Th>
                        {hasSessions && <Th className="text-end">{t('dashboard.branches.seasonRate')}</Th>}
                        {hasSessions && <Th>{t('dashboard.branches.lastActivity')}</Th>}
                        {hasFollowup && <Th className="text-end">{t('dashboard.branches.followup')}</Th>}
                        {hasPlan && <Th>{t('dashboard.branches.plan')}</Th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {live.map((b) => (
                        <tr key={b.id} className="transition-colors hover:bg-accent/40">
                          <Td className="ps-5">
                            <Link to={`/branches?b=${b.id}`} className="focus-ring rounded font-semibold hover:text-primary">
                              <bdi>{branchName(b, lng)}</bdi>
                            </Link>
                            {namesake(b) && <span className="block text-xs text-muted-foreground">{namesake(b)}</span>}
                          </Td>
                          <Td className="text-end tabular-nums">{membersCell(b)}</Td>
                          {hasSessions && <Td className="text-end font-semibold tabular-nums">{rateText(b.season?.rate)}</Td>}
                          {hasSessions && <Td>{lastCell(b)}</Td>}
                          {hasFollowup && <Td className="text-end">{followCell(b)}</Td>}
                          {hasPlan && <Td>{b.plan ? planCell(b) : '—'}</Td>}
                        </tr>
                      ))}
                    </tbody>
                  </Table>

                  {/* On a phone, one card a فرقة, side by side under the finger */}
                  <ul className="no-scrollbar flex snap-x scroll-px-4 gap-2.5 overflow-x-auto px-4 pt-1 pb-3 sm:scroll-px-5 sm:px-5 lg:hidden">
                    {live.map((b) => (
                      <li key={b.id} className="w-43 shrink-0 snap-start rounded-2xl p-4 text-[0.8125rem] ring-1 ring-inset ring-border">
                        {/* The same height on every card, so their bars stay level */}
                        <div className={cn(live.some(namesake) && 'min-h-16')}>
                          <Link
                            to={`/branches?b=${b.id}`}
                            className='focus-ring relative block truncate rounded text-lg font-semibold leading-snug before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[""]'
                          >
                            <bdi>{branchName(b, lng)}</bdi>
                          </Link>
                          {namesake(b) && <p className="text-muted-foreground">{namesake(b)}</p>}
                          <p className="text-muted-foreground">
                            {t('dashboard.branches.members')} : {membersCell(b)}
                          </p>
                        </div>
                        {hasSessions && <MiniTrend b={b} />}
                        <dl className="mt-3 space-y-1.5">
                          {hasSessions && (
                            <Line label={t('dashboard.branches.seasonShort')}>{rateText(b.season?.rate)}</Line>
                          )}
                          {hasFollowup && <Line label={t('dashboard.branches.followup')}>{followCell(b)}</Line>}
                          {b.plan?.due ? (
                            <Line label={t('dashboard.branches.plan')}>
                              {t('dashboard.branches.planDone', { done: b.plan.due_done, due: b.plan.due })}
                            </Line>
                          ) : null}
                          {hasSessions && b.last_activity && (
                            <Line label={t('dashboard.branches.lastShort')}>
                              <Link to={`/sessions/${b.last_activity.id}`} className='focus-ring relative rounded before:absolute before:-inset-x-2 before:-inset-y-4 before:content-[""]'>
                                {f.short(b.last_activity.date)}
                              </Link>
                            </Line>
                          )}
                        </dl>
                      </li>
                    ))}
                  </ul>

                  {empty.length > 0 && (
                    <p className="px-4 pb-2 text-[0.8125rem] text-muted-foreground sm:px-5 lg:border-t lg:border-border lg:py-3">
                      {t('dashboard.branches.empty', {
                        names: empty
                          .map((b) => {
                            const own = sectionOf(b, d.branches, lng, t);
                            return bidi(branchName(b, lng)) + (own ? ` (${own})` : '');
                          })
                          .join(lng === 'ar' ? '، ' : ', '),
                      })}
                    </p>
                  )}
                </Block>
              </div>
            )}
          </div>

          <aside className="contents xl:block xl:space-y-4.5">
            <Block
              id="dashboard-todo"
              className="max-xl:order-1"
              // On a phone the list opens the sheet: it says what it leads to
              title={
                hasPlan && d.next_day ? (
                  <>
                    <span className="lg:hidden">{t('dashboard.day.before', { day: f.weekday(d.next_day) })}</span>
                    <span className="hidden lg:inline">{t('dashboard.todo.title')}</span>
                  </>
                ) : (
                  t('dashboard.todo.title')
                )
              }
              action={
                <>
                  {states.length > 1 && (
                    <span className="flex items-center gap-2.5 lg:hidden">
                      {states.length <= 6 && <ReadyDots states={states} />}
                      <span className="text-[0.8125rem] text-muted-foreground">{t('dashboard.day.readyShort', { ready, total: states.length })}</span>
                    </span>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="-me-3.5 text-muted-foreground sm:-me-2"
                    onClick={() => setCustomizing(true)}
                    aria-label={t('dashboard.todo.customize')}
                    title={t('dashboard.todo.customize')}
                  >
                    <IconSettings />
                  </Button>
                </>
              }
            >
              {shownTodos.length > 0 ? (
                <>
                  {todoRows(nowTodos)}
                  {laterTodos.length > 0 && (
                    <>
                      <h3 className={cn('px-4 pt-3 pb-0.5 text-[0.8125rem] font-medium text-muted-foreground sm:px-5', !nowTodos.length && 'sr-only')}>
                        {t('dashboard.todo.later')}
                      </h3>
                      {todoRows(laterTodos)}
                    </>
                  )}
                  {shownTodos.every(inTable) && (
                    <p className="hidden items-start gap-2 px-5 pb-4 text-sm lg:flex">
                      <IconCheck className="mt-0.5 text-success" />
                      <span>{t('dashboard.todo.nothingElse')}</span>
                    </p>
                  )}
                </>
              ) : (
                <p className="flex items-start gap-2 px-4 pb-4 text-sm sm:px-5">
                  <IconCheck className="mt-0.5 text-success" />
                  <span>{t('dashboard.todo.allClear')}</span>
                </p>
              )}
              {maskedCount > 0 && (
                <div className="border-t border-border px-4 py-1 text-sm text-muted-foreground sm:px-5">
                  {t('dashboard.todo.maskedCount', { count: maskedCount })}
                  <Sep />
                  <button type="button" onClick={() => setMasked({})} className="focus-ring min-h-11 rounded font-semibold text-primary hover:underline">
                    {t('dashboard.todo.showMasked')}
                  </button>
                </div>
              )}
            </Block>

            {/* The figures, on a phone: after what asks for something */}
            {kpis.length > 0 && (
              <section aria-label={t('dashboard.figures')} className="grid grid-cols-2 gap-2 px-4 pt-1 pb-5 max-xl:order-2 sm:grid-cols-4 sm:px-5 lg:hidden">
                {kpis.map(({ key, ...k }) => (
                  <Kpi key={key} {...k} />
                ))}
              </section>
            )}

            {hasAgenda && (
              <div className="max-xl:order-3 max-lg:border-t max-lg:border-border">
                <AgendaCard days={agenda} today={d.today} />
              </div>
            )}

            {d.recent.length > 0 && (
              <div className="max-xl:order-6 max-lg:border-t max-lg:border-border">
                <Block
                  id="dashboard-recent"
                  title={t('dashboard.recentSessions')}
                  action={
                    <Link
                      to="/sessions"
                      className='focus-ring relative rounded text-sm font-semibold text-primary before:absolute before:-inset-x-2 before:-inset-y-3 before:content-[""] hover:underline'
                    >
                      {t('dashboard.seeAll')}
                    </Link>
                  }
                >
                  <div className="px-4 pb-2 sm:px-5">
                    <RecentList items={d.recent} />
                  </div>
                </Block>
              </div>
            )}

            <div className="px-4 pt-2 max-xl:order-7 sm:px-5 lg:hidden">
              <PeriodReportButton />
            </div>
          </aside>
        </div>
      </div>

      <Dialog
        open={customizing}
        onClose={() => setCustomizing(false)}
        title={t('dashboard.todo.customize')}
        description={t('dashboard.todo.customizeHint')}
        size="sm"
        autoFocus={false}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            {hiddenKinds.length > 0 && (
              <Button variant="ghost" onClick={() => setHiddenKinds([])} className="me-auto">
                {t('dashboard.todo.showAll')}
              </Button>
            )}
            <Button onClick={() => setCustomizing(false)}>{t('common.close')}</Button>
          </div>
        }
      >
        <ul className="divide-y divide-border">
          {TODO_TYPES.map(([key, label]) => (
            <li key={key}>
              <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2 text-[0.9375rem]">
                <input type="checkbox" checked={!hiddenKinds.includes(key)} onChange={() => toggleKind(key)} />
                <span className="flex-1">{t(label)}</span>
                {todos.some((x) => x.key === key) && (
                  <span className="text-xs text-muted-foreground">{t('dashboard.todo.currentlyThere')}</span>
                )}
              </label>
            </li>
          ))}
        </ul>
      </Dialog>
    </div>
  );
}
