import { displayError } from '../lib/errors';
import ExportPdfButton from '../components/ExportPdfButton';
import PeriodReportButton from '../components/PeriodReport';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, leaderFits } from '../api';
import { usePerms } from '../auth';
import { useFetch, useLocalStorage, useUrlField, useUrlFilters } from '../hooks';
import { isFeminine, useSection } from '../section';
import SectionField from '../components/SectionField';
import { ACTIVITY_TYPES, activityTypeKey, branchName, fmtDate, fmtTime, memberName, todayISO } from '../utils';
import { personMatches } from '../lib/nameSearch';
import { toDate, toISO } from '../lib/date';
import { signed } from '../lib/events';
import { resultTone } from '../lib/treasury';
import { fmtScore, scoreTone } from '../lib/evaluations';
import { isCountedSession } from '../lib/attendance';
import AmountInput from '../components/AmountInput';
import Combobox from '../components/Combobox';
import DatePicker from '../components/DatePicker';
import DateRangePicker from '../components/DateRangePicker';
import FilterChips from '../components/FilterChips';
import FilterSelect from '../components/FilterSelect';
import TimePicker from '../components/TimePicker';
import SearchInput from '../components/SearchInput';
import SearchSelect from '../components/SearchSelect';
import {
  Badge,
  Button,
  Card,
  cn,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Label,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  useToast,
  IconAlert,
  IconCalendar,
  IconCheck,
  IconCoins,
  IconFilter,
  IconPlus,
  IconShield,
  IconSort,
  IconStar,
  IconSwap,
  IconX,
} from '../components/ui';
import { BranchRequirementGrid } from '../components/MatalibCatalog';

// The journal's filters, as the URL and the API both name them
const FILTER_KEYS = ['q', 'branch', 'group', 'from', 'to', 'leader', 'activity_type', 'kind', 'todo'];
// «À régulariser»: all three gaps (1), or one of them
const TODO_KINDS = ['attendance', 'eval', 'finances'];
const TODO_BADGE = { attendance: 'session.unconfirmed', eval: 'session.todoEval', finances: 'session.todoFinances' };

const EMPTY = {
  kind: 'activity',
  // بند الخطة السنوية الذي ينفّذه النشاط — '' يعني نشاط خارج الخطة
  plan_item_id: '',
  title: '',
  date: todayISO(),
  start_time: '',
  place: '',
  activity_type: '',
  // الفرق التي يشملها النشاط: نفس الحصّة قد تُعطى لفرقتين معًا. الأولى هي الرئيسية،
  // و هي صاحبة الخطة و المطالب المعروضة.
  branch_ids: [],
  // مجموعات الفرق المشاركة. فارغة = كل فرقة تشارك كاملةً، و هو الحال حين لا مجموعات
  // أصلًا. فرقةٌ اختيرت لها مجموعة أو أكثر لا يشارك منها إلا عناصرها.
  group_ids: [],
  leader_id: '',
  // بطاقة التحضير التي كُتبت لهذا النشاط — تُربط به عند الحفظ
  prep_card_id: '',
  helper_ids: [],
  member_ids: [],
  fee: '',
  matalib: [],
  // نشاط عام للفوج: { [branch_id]: عدد الحضور } as typed, plus عدد القادة
  branch_counts: {},
  leaders_count: '',
  // نشاط قادة: ضيوف من خارج البرنامج، بأسمائهم فقط
  guest_names: [],
  // القسم، حين يُرى القسمان معًا — '' = لم يُختر بعد (الفتيان). فرق النشاط تغلبه متى اختيرت.
  section: '',
  // زيارة الأهل : ce qui s'est passé, s'il est écrit dès l'enregistrement
  report: '',
};

/** فرق النشاط — واحدة أو أكثر — أو نوعه حين يكون نشاطًا فوجيًا بلا فرقة */
function ScopeBadge({ s, lang, t, branchList = [], bothSections = false }) {
  if (s.branch_id) {
    // النشاط المشترك يعرض كل فرقه: القائد يعرف من حضر الحصّة معه
    const ids = s.branch_ids?.length ? s.branch_ids : [s.branch_id];
    const named = ids.map((id) => branchList.find((b) => b.id === id)).filter(Boolean);
    // النشاط المحصور بمجموعات: أسماؤها تُذكر بعد الفرقة، فحصّتان لفرقة واحدة في
    // اليوم نفسه يُميَّز بينهما من القائمة مباشرة
    const groups = (s.group_ids || [])
      .map((gid) => branchList.flatMap((b) => b.groups || []).find((g) => g.id === gid))
      .filter(Boolean);
    return (
      <>
        {named.length <= 1 ? (
          <Badge>{branchName(named[0] || s, lang)}</Badge>
        ) : (
          named.map((b) => <Badge key={b.id}>{branchName(b, lang)}</Badge>)
        )}
        {groups.map((g) => (
          <Badge key={g.id} variant="outline">
            {g.name}
          </Badge>
        ))}
      </>
    );
  }
  // نشاط قادة يبقى للفوج، و فرقه المدعوّة تُذكر بعده. Its kind is already the tag
  // beside the title — repeated here it read as the same badge twice on one row.
  const invited = (s.branch_ids || []).map((id) => branchList.find((b) => b.id === id)).filter(Boolean);
  return (
    <>
      {/* No فرقة to tell them apart: with both أقسام listed, the نشاط names its own */}
      {bothSections && <Badge variant={isFeminine(s.section) ? 'info' : 'outline'}>{t(`section.${s.section}`)}</Badge>}
      {invited.map((b) => (
        <Badge key={b.id} variant="outline">
          {branchName(b, lang)}
        </Badge>
      ))}
    </>
  );
}

// ar-LB gives the Levantine month names (أيلول، تشرين...) the فوج actually uses;
// Latin digits keep days and years aligned with the rest of the app
const intlLocale = (lng) => (lng === 'ar' ? 'ar-LB-u-nu-latn' : 'fr-FR');
const fmtMonth = (key, lng) =>
  new Intl.DateTimeFormat(intlLocale(lng), { month: 'long', year: 'numeric' }).format(toDate(`${key}-01`));
const fmtWeekday = (iso, lng) =>
  new Intl.DateTimeFormat(intlLocale(lng), { weekday: 'short' }).format(toDate(iso));
const fmtMonthShort = (iso, lng) =>
  new Intl.DateTimeFormat(intlLocale(lng), { month: 'short' }).format(toDate(iso));

/** Present / absent / excused as marked; a نشاط with nobody marked yet has no rate. */
function tally(s) {
  const marked = (s.present_count || 0) + (s.absent_count || 0) + (s.excused_count || 0);
  return { marked, rate: marked ? Math.round((100 * (s.present_count || 0)) / marked) : null };
}

/**
 * Every عنصر starts out غائب when the نشاط is created: a séance that does not count
 * (not validated, and nobody marked present or excused — or not yet past) has simply
 * not been taken yet — it is not a 0%. Same rule as every rate on the server.
 */
const untaken = (s) => !isCountedSession(s);

/** Rate across a month: every marked عنصر weighs the same, so a big نشاط counts for more. */
function monthRate(rows) {
  let present = 0;
  let marked = 0;
  for (const s of rows) {
    // زيارة is 100% by nature and نشاط عام للفوج has counts, not a roll call
    if (s.kind === 'visit' || s.kind === 'group' || untaken(s)) continue;
    present += s.present_count || 0;
    marked += tally(s).marked;
  }
  return marked ? Math.round((100 * present) / marked) : null;
}

/** The attendance column: one bar + the counts it is made of, never colour alone. */
function AttendanceMeter({ s, t }) {
  // A نشاط عام للفوج is recorded by counts, so there is no present/absent to show
  if (s.kind === 'group')
    return (
      <p className="text-sm">
        <span className="font-semibold tabular-nums">{s.branch_counts_total ?? 0}</span>{' '}
        <span className="text-muted-foreground">{t('session.present')}</span>
        {/* A counted noun, not the «القادة» list title: «5 قادة», never «5 القادة» */}
        {s.leaders_count !== null && s.leaders_count !== undefined && (
          <span className="text-muted-foreground">
            {' · '}
            <span className="tabular-nums">{t('member.rosterLeaders', { count: s.leaders_count })}</span>
          </span>
        )}
      </p>
    );
  if (s.kind === 'visit')
    return <p className="text-sm text-muted-foreground">{t('session.visitedCount', { count: s.present_count || 0 })}</p>;

  const { marked, rate } = tally(s);
  if (!marked || untaken(s))
    return (
      <div className="space-y-1.5">
        <p className={cn('text-xs', s.unconfirmed ? 'font-medium text-warning' : 'text-muted-foreground')}>
          {t(s.unconfirmed ? 'session.unconfirmed' : 'session.notMarked')}
        </p>
        <div className="h-1.5 rounded-full border border-dashed border-border" />
      </div>
    );
  const pct = (n) => `${(100 * (n || 0)) / marked}%`;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        {/* Wraps rather than cutting «1 excusé» off on a 320px screen — between two
            counts, never inside «1 غائب بعذر» */}
        <p className="min-w-0 text-xs text-muted-foreground">
          <span className="whitespace-nowrap">
            <span className="tabular-nums">{s.present_count}</span> {t('session.present')}
          </span>
          {' · '}
          <span className="whitespace-nowrap">
            <span className="tabular-nums">{s.absent_count}</span> {t('session.absent')}
          </span>
          {s.excused_count > 0 && (
            <>
              {' · '}
              <span className="whitespace-nowrap">
                <span className="tabular-nums">{s.excused_count}</span> {t('session.excused')}
              </span>
            </>
          )}
        </p>
        <span className="text-sm font-semibold tabular-nums" aria-label={`${t('session.rateLabel')} ${rate}%`}>
          {rate}%
        </span>
      </div>
      <div className="flex h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <span className="bg-success" style={{ width: pct(s.present_count) }} />
        <span className="bg-warning" style={{ width: pct(s.excused_count) }} />
        <span className="bg-destructive/70" style={{ width: pct(s.absent_count) }} />
      </div>
    </div>
  );
}

/**
 * Won or lost, before the نشاط is opened: cotisations and dons less its dépenses, the
 * word first — the colour only repeats it. Nothing while no money moved in it, and
 * nothing for who may not see amounts (the server sends no `money` then).
 */
function MoneyLine({ s, t }) {
  const m = s.money;
  if (!m || !(m.collected || m.donations || m.expenses)) return null;
  const tone = resultTone(m.result);
  return (
    <p className="mt-2 flex items-baseline justify-between gap-2 text-xs">
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <IconCoins className="h-3.5 w-3.5 self-center" />
        {t(tone.key)}
      </span>
      <span dir="ltr" className={cn('text-sm font-semibold tabular-nums', tone.className)}>
        {signed(m.result)}
      </span>
    </p>
  );
}

/**
 * The قادة's mark, under the money line: «Évaluation (3) 4,3/5». For a قائد who led the
 * نشاط and has not rated it yet, «À évaluer» instead — the server hides the others'
 * average from him until he has.
 */
function EvalLine({ s, t, lng }) {
  const e = s.eval;
  if (!e) return null;
  if (e.pending)
    return (
      <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-primary">
        <IconStar className="h-3.5 w-3.5" />
        {t('eval.toDo')}
      </p>
    );
  if (!e.count || e.average === null) return null;
  return (
    <p className="mt-2 flex items-baseline justify-between gap-2 text-xs">
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <IconStar className="h-3.5 w-3.5 self-center" />
        {t('eval.listLabel', { count: e.count })}
      </span>
      <span dir="ltr" className={cn('text-sm font-semibold tabular-nums', scoreTone(e.average).text)}>
        {fmtScore(e.average, lng)}
        <span className="text-xs font-normal text-muted-foreground">/5</span>
      </span>
    </p>
  );
}

const KIND_TAG = {
  visit: { key: 'session.kindVisit', variant: 'warning' },
  leaders: { key: 'session.kindLeaders', variant: 'info' },
  group: { key: 'session.kindGroup', variant: 'info' },
};

/**
 * One line of the journal. The date block shows only on the first نشاط of a day,
 * so two حصص on the same Saturday read as one day with two entries.
 */
function SessionRow({ s, showDate, ranked, lang, t, branchList, bothSections }) {
  const tag = KIND_TAG[s.kind];
  const meta = [
    fmtTime(s.start_time),
    s.place?.trim(),
    s.leader,
    activityTypeKey(s.activity_type) && t(activityTypeKey(s.activity_type)),
  ].filter(Boolean);
  // A نشاط قادة or عام للفوج may have nothing to put on the badge line — no فرقة,
  // no invited one, a single قسم on screen: then the line is left out, not kept empty
  const scoped =
    !!s.branch_id || bothSections || (s.branch_ids || []).some((id) => branchList.some((b) => b.id === id));
  // What is still to do on it («À régulariser»); the présence one is said by the meter
  const todo = (s.todo || []).filter((k) => k !== 'attendance');
  const hasBadges = scoped || !!s.plan_item_id || s.guest_count > 0 || s.matalib.length > 0 || todo.length > 0;
  return (
    <li>
      <Link
        to={`/sessions/${s.id}`}
        className="focus-ring group grid grid-cols-[2.75rem_minmax(0,1fr)] gap-x-4 gap-y-3 px-4 py-4 transition-colors hover:bg-accent/40 sm:grid-cols-[3.25rem_minmax(0,1fr)_15rem] sm:items-center sm:px-5"
      >
        <div className={cn('self-start text-center', !showDate && 'invisible')}>
          <span className="sr-only">{fmtDate(s.date)}</span>
          <span aria-hidden="true" className="block text-2xl font-semibold leading-none tabular-nums">
            {Number(s.date.slice(8, 10))}
          </span>
          <span aria-hidden="true" className="mt-1 block text-xs text-muted-foreground">
            {ranked ? fmtMonthShort(s.date, lang) : fmtWeekday(s.date, lang)}
          </span>
        </div>

        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold group-hover:text-primary">{s.title}</span>
            {tag && <Badge variant={tag.variant}>{t(tag.key)}</Badge>}
          </div>
          {/* Two lines on a phone: cut to one, the قائد and the type were always the
              part that fell off. A short fact stays whole, so the line breaks between
              two — «أحمد / ياسين» read as two people — and each keeps its own
              direction: an Arabic place beside an Arabic name swapped places, and
              their dots, on the French screen. The dot holds on to the fact before it,
              like a comma (no-break space), so a wrapped line never opens on a lone «·». */}
          {meta.length > 0 && (
            <p className="text-sm text-muted-foreground max-sm:line-clamp-2 sm:truncate" title={meta.join(' · ')}>
              {meta.map((m, i) => (
                <Fragment key={i}>
                  {i > 0 && '\u00a0· '}
                  <bdi className={m.length <= 24 ? 'whitespace-nowrap' : undefined}>{m}</bdi>
                </Fragment>
              ))}
            </p>
          )}
          {hasBadges && (
            <div className="flex flex-wrap items-center gap-1.5">
              <ScopeBadge s={s} lang={lang} t={t} branchList={branchList} bothSections={bothSections} />
              {s.plan_item_id && <Badge variant="success">{t('session.fromPlan')}</Badge>}
              {todo.map((k) => (
                <Badge key={k} variant="warning">
                  {t(TODO_BADGE[k])}
                </Badge>
              ))}
              {s.guest_count > 0 && (
                <Badge variant="outline">{t('session.guestCount', { count: s.guest_count })}</Badge>
              )}
              {/* Counted, so the noun agrees: «مطلبان», «مطلب واحد», never «2 مطالب» */}
              {s.matalib.length > 0 && (
                <Badge variant="outline">{t('session.matalibCount', { count: s.matalib.length })}</Badge>
              )}
            </div>
          )}
        </div>

        <div className="col-start-2 sm:col-start-3">
          <AttendanceMeter s={s} t={t} />
          <MoneyLine s={s} t={t} />
          <EvalLine s={s} t={t} lng={lang} />
        </div>
      </Link>
    </li>
  );
}

function SessionList({ rows, ranked, lang, t, branchList }) {
  const { section } = useSection();
  return (
    <Card className="overflow-hidden">
      <ul className="divide-y divide-border">
        {rows.map((s, i) => (
          <SessionRow
            key={s.id}
            s={s}
            // A ranked list jumps between dates, so every row keeps its own
            showDate={ranked || i === 0 || rows[i - 1].date !== s.date}
            ranked={ranked}
            lang={lang}
            t={t}
            branchList={branchList}
            bothSections={!section}
          />
        ))}
      </ul>
    </Card>
  );
}

export default function Sessions() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const toast = useToast();
  const { has } = usePerms();
  const editable = has('sessions.create');

  // The filters live in the URL: «back» from a نشاط lands on the same journal, and
  // a link (the dashboard, a فرقة) can open it already filtered. Named as the API
  // names them, so the request and the PDF export take the address as is.
  const [sp, patch] = useUrlFilters();
  const param = (k) => sp.get(k) || '';
  const [q, setQ] = useUrlField(sp, patch, 'q');
  const branch = param('branch');
  // طليعة: only offered once a فرقة divided into طلائع is picked
  const groupFilter = param('group');
  const from = param('from');
  const to = param('to');
  const leaderFilter = param('leader');
  const activityType = param('activity_type');
  const kindFilter = param('kind');
  const todoFilter = param('todo');
  // Sorting is a preference, not a filter: it survives from one visit to the next
  const [sort, setSort] = useLocalStorage('sessions.sort', 'date_desc');
  const [showFilters, setShowFilters] = useState(false);

  const params = new URLSearchParams();
  for (const k of FILTER_KEYS) if (param(k)) params.set(k, param(k));
  if (sort && sort !== 'date_desc') params.set('sort', sort);

  const sessions = useFetch(`/sessions?${params}`);
  const branches = useFetch('/branches');
  // Names + تشكيلة roles only: /leaders needs leaders.read, which a séance writer may lack
  const leaders = useFetch('/leader-options');
  // Visit picker needs the roster; without members.read the fetch would 403
  const members = useFetch('/members', { skip: !has('members.read') });
  // How many séances «À régulariser» — the button says it before it is pressed
  const todoAll = useFetch('/sessions?todo=1');
  const todoCount = todoAll.data?.length || 0;

  const activeFilters = [branch, groupFilter, from, to, leaderFilter, activityType, kindFilter, todoFilter].filter(
    Boolean
  ).length;
  const filtering = activeFilters > 0 || !!q;
  // A new search or filter keeps the list on screen, dimmed, until the answer comes
  // back — swapping in skeletons on every keystroke made the page jump. Skeletons
  // are for the first load only.
  const refreshing = sessions.loading && !!sessions.data;
  // What hides behind الفلاتر — the badge on the button counts only these
  const moreFilters =
    [leaderFilter, activityType, kindFilter].filter(Boolean).length + (sort !== 'date_desc' ? 1 : 0);

  function clearFilters() {
    setQ('');
    patch(Object.fromEntries(FILTER_KEYS.map((k) => [k, ''])));
  }

  const [creating, setCreating] = useState(false);
  const [memberQuery, setMemberQuery] = useState('');
  // النموذج على ثلاث خطوات: الأساسي ثم التفاصيل ثم المشاركون
  const [step, setStep] = useState(0);
  const [helperQuery, setHelperQuery] = useState('');
  const [guestInput, setGuestInput] = useState('');
  const [saving, setSaving] = useState(false);
  // Dated the day the page opens: EMPTY's date was fixed when the app loaded, and an
  // installed app stays open for days
  const [form, setForm] = useState(() => ({ ...EMPTY, date: todayISO() }));
  const [error, setError] = useState(null);

  // القادم من صفحة بطاقة تحضير: النموذج يُملأ منها و يُفتح فورًا، و تُربط عند الحفظ.
  // The state is cleared straight away so a refresh doesn't reopen the dialog.
  const location = useLocation();
  // Every open starts back at step one, whatever step a cancelled run died on
  useEffect(() => {
    if (creating) setStep(0);
  }, [creating]);
  useEffect(() => {
    // «Dupliquer» from a séance's page: same فرق, طلائع, قادة, hour, place, type and fee
    // — never its title, مطالب, plan بند or fiche, which belong to that one day
    const src = location.state?.copyOf;
    if (src) {
      navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
      // A week later by default — still ahead of today when the source is older
      const d = toDate(src.date);
      do {
        d.setDate(d.getDate() + 7);
      } while (toISO(d) < todayISO());
      const kind = src.kind || 'activity';
      const branchIds = (src.branch_ids || []).map(Number);
      setForm({
        ...EMPTY,
        kind,
        title: kind === 'visit' ? t('session.familyVisit') : '',
        date: toISO(d),
        section: src.section || '',
        branch_ids: kind === 'group' ? [] : branchIds,
        group_ids: kind === 'activity' ? (src.groups || []).map((g) => g.id) : [],
        leader_id: src.leader_id ? String(src.leader_id) : '',
        helper_ids: (src.animators || [])
          .filter((a) => a.role === 'helper' && a.leader_id !== src.leader_id)
          .map((a) => a.leader_id),
        start_time: src.start_time || '',
        place: src.place || '',
        activity_type: src.activity_type || '',
        fee: src.fee === null || src.fee === undefined ? '' : String(src.fee),
      });
      setCreating(true);
      // The فرقة's next بند still without a نشاط, if its plan has one: its date, and its
      // name proposed as the title (linked — «unlink» stays one tap away)
      const primary = branchIds[0];
      if (kind === 'activity' && primary) {
        api
          .get(`/branches/${primary}/plan/options`)
          .then(({ items = [] }) => {
            const next = items
              .filter((i) => i.date >= todayISO())
              .sort((a, b) => a.date.localeCompare(b.date))[0];
            if (!next) return;
            setForm((f) =>
              // Only while the قائد has not taken the form elsewhere meanwhile
              f.branch_ids[0] === primary && !f.title && !f.plan_item_id
                ? { ...f, date: next.date, title: next.title, plan_item_id: String(next.id) }
                : f
            );
          })
          .catch(() => {});
      }
      return;
    }
    const card = location.state?.prepCard;
    if (!card) return;
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
    setForm({
      ...EMPTY,
      kind: 'activity',
      title: card.title,
      date: card.date,
      start_time: card.start_time || '',
      place: card.place || '',
      branch_ids: [Number(card.branch_id)],
      leader_id: card.leader_id ? String(card.leader_id) : '',
      matalib: card.matalib || [],
      prep_card_id: String(card.id),
    });
    setCreating(true);
  }, [location, navigate, t]);

  // بنود خطة الفرقة التي لم تُنفَّذ بعد — loaded only while the dialog is open on a
  // نشاط فرقة, so picking one is a one-tap way to fill the title and the date.
  // الفرقة الرئيسية: أولى الفرق المختارة. هي صاحبة الخطة و المطالب المعروضة —
  // بندٌ واحد من خطة واحدة يكفي، فالحصّة المشتركة تُنجز خطة الفرقة التي بُرمجت فيها.
  const primaryBranchId = form.branch_ids[0] ?? '';
  const planScope = creating && form.kind === 'activity' && primaryBranchId ? primaryBranchId : null;
  const planOptions = useFetch(planScope ? `/branches/${planScope}/plan/options` : null, {
    skip: !planScope,
  });
  const planItems = planOptions.data?.items || [];

  // بطاقات تحضير الفرقة الرئيسية غير المربوطة بعد — للربط الاختياري عند الإنشاء
  const prepCards = useFetch(planScope ? `/prep-cards?branch=${planScope}` : null, {
    skip: !planScope,
  });
  const prepCardOptions = (prepCards.data || [])
    .filter((c) => !c.session_id || String(c.id) === String(form.prep_card_id))
    .map((c) => ({ value: c.id, label: `${c.title} — ${fmtDate(c.date)}` }));

  const branchList = branches.data || [];
  const leaderList = leaders.data || [];
  const list = sessions.data || [];
  // قسم النشاط: القسم المعروض، و إلا فقسم فرقته الأولى، و إلا فما اختير في الخطوة
  // الأولى. فرقه و قادته من هذا القسم وحده — الخادم يرفض الخلط على أي حال.
  const { section: onScreen } = useSection();
  const firstBranchSection = branchList.find((b) => b.id === Number(form.branch_ids[0]))?.section;
  const formSection = onScreen || firstBranchSection || form.section || 'M';
  const sectionBranches = branchList.filter((b) => b.section === formSection);
  const sectionLeaders = leaderList.filter((l) => leaderFits(l, formSection));
  const selectedBranch = branchList.find((b) => b.id === Number(primaryBranchId));
  // طلائع of the فرقة the journal is filtered on — the طليعة filter exists only then
  const filterGroups = branchList.find((b) => String(b.id) === branch)?.groups || [];

  function toggleMatalib(n) {
    setForm((f) => ({
      ...f,
      matalib: f.matalib.includes(n) ? f.matalib.filter((x) => x !== n) : [...f.matalib, n],
    }));
  }

  // قادة الفرقة في التشكيلة الأخيرة: القائد الرئيسي (أوّل توصيف للفرقة نفسها، لا لطليعة)
  // ثم بقية قادتها. يملأ المنشّط و القادة المساعدين افتراضيًا، و يبقى كلاهما قابلًا للتغيير.
  function branchLeaders(branchId) {
    const slots = sectionLeaders
      .filter((l) => l.status === 'active')
      .flatMap((l) =>
        (l.roles || [])
          .filter((r) => r.role_type === 'branch' && r.branch_id === branchId)
          .map((r) => ({ id: l.id, main: !r.group_id, order: r.sort_order ?? 0 }))
      )
      .sort((a, b) => b.main - a.main || a.order - b.order);
    return { main: slots.find((s) => s.main)?.id ?? null, all: [...new Set(slots.map((s) => s.id))] };
  }

  // إضافة فرقة أو إزالتها — الحفظ وحده يشترط فرقة واحدة على الأقل.
  // تغيّر الفرقة الرئيسية يُسقط المطالب و بند الخطة: كلاهما يخصّ فرقة بعينها.
  function toggleBranch(branchId) {
    const id = Number(branchId);
    setForm((f) => {
      const has = f.branch_ids.includes(id);
      const next = has ? f.branch_ids.filter((x) => x !== id) : [...f.branch_ids, id];
      const primaryChanged = next[0] !== f.branch_ids[0];
      // نشاط القادة: الفرق مدعوّة فقط، فلا تُملأ قادتها
      let leaderPatch = {};
      if (f.kind !== 'leaders') {
        // قادة فرقة دخلت يُضافون، و قادة فرقة خرجت يُنزعون ما لم يكونوا من فرقة باقية
        const kept = new Set(next.flatMap((b) => branchLeaders(b).all));
        const toggled = branchLeaders(id).all;
        let helpers = has
          ? f.helper_ids.filter((h) => !toggled.includes(h) || kept.has(h))
          : [...new Set([...f.helper_ids, ...toggled])];
        let leader = f.leader_id;
        if (primaryChanged) {
          const main = next.length ? branchLeaders(next[0]).main : null;
          if (main) leader = String(main);
          else if (!next.length) leader = '';
        }
        helpers = helpers.filter((h) => h !== Number(leader));
        leaderPatch = { leader_id: leader, helper_ids: helpers };
      }
      // مجموعات فرقة خرجت من النشاط لم تعد تشارك فيه
      const liveGroups = new Set(
        branchList.filter((x) => next.includes(x.id)).flatMap((x) => (x.groups || []).map((g) => g.id))
      );
      // A فرقة meets at the same hour and place week after week: an empty hour or place
      // takes its latest نشاط's from the journal on screen — still editable
      let wherePatch = {};
      if (primaryChanged && next.length && f.kind === 'activity' && (!f.start_time || !f.place)) {
        const last = list
          .filter((s) => s.kind === 'activity' && s.branch_id === next[0] && (s.start_time || s.place))
          .reduce((a, s) => (!a || s.date > a.date ? s : a), null);
        if (last)
          wherePatch = {
            start_time: f.start_time || last.start_time || '',
            place: f.place || last.place || '',
          };
      }
      return {
        ...f,
        ...wherePatch,
        branch_ids: next,
        group_ids: f.group_ids.filter((g) => liveGroups.has(g)),
        // عناصر فرقة خرجت من النشاط لم يعد يمكن زيارتهم فيه
        member_ids: f.member_ids.filter((m) =>
          (members.data || []).some((x) => x.id === m && next.includes(x.branch_id))
        ),
        ...leaderPatch,
        ...(primaryChanged ? { matalib: [], plan_item_id: '', prep_card_id: '' } : {}),
      };
    });
  }

  // A قائد who sees one فرقة only finds it already ticked — with its قادة, hour and place —
  // once per opening, so unticking it is not undone behind his back
  const autoPicked = useRef(false);
  useEffect(() => {
    if (!creating) {
      autoPicked.current = false;
      return;
    }
    if (autoPicked.current || !branches.data || !leaders.data) return;
    autoPicked.current = true;
    if (form.kind === 'activity' && form.branch_ids.length === 0 && sectionBranches.length === 1)
      toggleBranch(sectionBranches[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creating, branches.data, leaders.data]);

  // Taking the بند announced by the plan: its name goes into the title and the نشاط
  // is linked to it. The date stays the one the قائد picked — a نشاط held a day late
  // is still that نشاط, and the plan should tick all the same.
  function pickPlanItem(id) {
    const item = planItems.find((i) => String(i.id) === String(id));
    if (!item) return;
    setForm((f) => ({ ...f, title: item.title, plan_item_id: String(item.id) }));
  }

  // Switching type resets what no longer applies: مطالب and عناصر belong to a فرقة نشاط only,
  // and the per-فرقة counts to a نشاط عام للفوج.
  function pickKind(kind) {
    setForm((f) => ({
      ...f,
      kind,
      title: kind === 'visit' ? t('session.familyVisit') : f.title === t('session.familyVisit') ? '' : f.title,
      // Only a نشاط فرقة executes a بند of the plan — و هو وحده الذي يُحصر بمجموعات
      plan_item_id: kind === 'activity' ? f.plan_item_id : '',
      prep_card_id: kind === 'activity' ? f.prep_card_id : '',
      group_ids: kind === 'activity' ? f.group_ids : [],
      matalib: [],
      member_ids: [],
      fee: kind === 'visit' || kind === 'group' ? '' : f.fee,
      branch_counts: kind === 'group' ? f.branch_counts : {},
      leaders_count: kind === 'group' ? f.leaders_count : '',
      // فرق نشاط القادة مدعوّة لا صاحبة النشاط: الاختيار لا يعبر بين المعنيين
      branch_ids: (kind === 'leaders') === (f.kind === 'leaders') ? f.branch_ids : [],
      guest_names: kind === 'leaders' ? f.guest_names : [],
    }));
  }

  // الضيف يُكتب اسمه كما هو؛ الاسم المكرّر لا يُضاف مرّتين
  function addGuest() {
    const name = guestInput.trim().replace(/\s+/g, ' ');
    if (!name) return;
    setForm((f) => (f.guest_names.includes(name) ? f : { ...f, guest_names: [...f.guest_names, name] }));
    setGuestInput('');
  }

  function removeGuest(name) {
    setForm((f) => ({ ...f, guest_names: f.guest_names.filter((g) => g !== name) }));
  }

  // إضافة مجموعة أو إزالتها. نزع آخر مجموعة من فرقة يعيدها إلى المشاركة كاملةً،
  // و هو المعنى نفسه في الخادم: فرقة بلا مجموعة مختارة تشارك بكل عناصرها.
  function toggleGroup(groupId) {
    setForm((f) => ({
      ...f,
      group_ids: f.group_ids.includes(groupId)
        ? f.group_ids.filter((x) => x !== groupId)
        : [...f.group_ids, groupId],
    }));
  }

  function setBranchCount(branchId, value) {
    setForm((f) => ({ ...f, branch_counts: { ...f.branch_counts, [branchId]: value } }));
  }

  // Another قسم: everything picked from the old one goes — its فرق, their عناصر,
  // طلائع, plan and card, and its قادة
  function pickSection(s) {
    if (s === formSection) return;
    setForm((f) => ({
      ...f,
      section: s,
      branch_ids: [],
      group_ids: [],
      member_ids: [],
      plan_item_id: '',
      prep_card_id: '',
      matalib: [],
      branch_counts: {},
      leader_id: '',
      helper_ids: [],
    }));
  }

  function toggleVisited(id) {
    setForm((f) => ({
      ...f,
      member_ids: f.member_ids.includes(id)
        ? f.member_ids.filter((x) => x !== id)
        : [...f.member_ids, id],
    }));
  }

  function toggleHelper(id) {
    setForm((f) => ({
      ...f,
      helper_ids: f.helper_ids.includes(id)
        ? f.helper_ids.filter((x) => x !== id)
        : [...f.helper_ids, id],
    }));
  }

  // اختيار الكل only touches the rows currently on screen, so a search narrows what
  // the button ticks instead of silently selecting names nobody can see.
  function toggleAll(field, ids, allPicked) {
    setForm((f) => ({
      ...f,
      [field]: allPicked
        ? f[field].filter((x) => !ids.includes(x))
        : [...new Set([...f[field], ...ids])],
    }));
  }

  async function create(e) {
    e.preventDefault();
    // Enter on an early step advances instead of submitting
    if (step < 2) {
      nextStep();
      return;
    }
    setError(null);
    // لا فرقة مختارة: نشاط الفرقة و الزيارة بلا فرقة لا معنى لهما
    if (!['leaders', 'group'].includes(form.kind) && form.branch_ids.length === 0) {
      setError(t('session.branchRequired'));
      return;
    }
    setSaving(true);
    try {
      const s = await api.post('/sessions', {
        ...form,
        // نشاط القادة يرسل فرقه المدعوّة — قد لا تكون أيّ فرقة
        branch_ids: form.kind === 'group' ? [] : form.branch_ids.map(Number),
        // اسمٌ كُتب و لم يُضَف بعد يُحفظ معهم، فلا يضيع بنقرة «حفظ» مباشرة
        guest_names:
          form.kind === 'leaders'
            ? [...new Set([...form.guest_names, guestInput.trim().replace(/\s+/g, ' ')].filter(Boolean))]
            : [],
        group_ids: form.kind === 'activity' ? form.group_ids.map(Number) : [],
        leader_id: form.leader_id === '' ? null : Number(form.leader_id),
        helper_ids: form.helper_ids.filter((h) => h !== Number(form.leader_id)),
        member_ids: form.kind === 'visit' ? form.member_ids : [],
        report: form.kind === 'visit' ? form.report.trim() || null : null,
        fee: form.fee === '' ? null : Number(form.fee),
        matalib: form.kind === 'visit' ? [] : form.matalib,
        plan_item_id: form.kind === 'activity' && form.plan_item_id ? Number(form.plan_item_id) : null,
        prep_card_id: form.kind === 'activity' && form.prep_card_id ? Number(form.prep_card_id) : null,
        activity_type: form.activity_type || null,
        start_time: form.start_time || null,
        place: form.place || null,
        // Read by the server only when the نشاط has no فرقة to take it from
        section: formSection,
        // Only فرق the قائد actually typed a number for are recorded
        branch_counts:
          form.kind === 'group'
            ? Object.entries(form.branch_counts)
                .filter(([, v]) => v !== '' && v !== null)
                .map(([branchId, v]) => ({ branch_id: Number(branchId), count: Number(v) }))
            : [],
        leaders_count: form.kind === 'group' && form.leaders_count !== '' ? Number(form.leaders_count) : null,
      });
      setCreating(false);
      setForm({ ...EMPTY, date: todayISO() });
      setGuestInput('');
      toast.success(t('session.created'));
      navigate(`/sessions/${s.id}`);
    } catch (err) {
      setError(err.message === 'mixed_sections' ? t('section.mixed') : displayError(err));
    } finally {
      setSaving(false);
    }
  }

  // الفرق المختارة التي قُسِّمت إلى مجموعات — وحدها تعرض حقل المجموعات
  const groupedBranches = branchList.filter(
    (b) => form.branch_ids.includes(b.id) && (b.groups || []).length > 0
  );
  const availableHelpers = sectionLeaders.filter(
    (l) => l.status === 'active' && l.id !== Number(form.leader_id)
  );
  const isVisit = form.kind === 'visit';
  // كل خطوة تتحقق من حقولها الإلزامية قبل التقدّم — فالخطأ يظهر حيث يُصلح
  function nextStep() {
    setError(null);
    if (step === 0 && (!form.title.trim() || !form.date)) {
      setError(t('common.fillRequired'));
      return;
    }
    if (step === 1) {
      if (!form.leader_id || (form.kind === 'group' && !form.activity_type)) {
        setError(t('common.fillRequired'));
        return;
      }
      if (!['leaders', 'group'].includes(form.kind) && form.branch_ids.length === 0) {
        setError(t('session.branchRequired'));
        return;
      }
    }
    setStep((s) => Math.min(2, s + 1));
  }
  // نشاط قادة: no فرقة, no عناصر, no مطالب — only the قادة who take part
  const isLeadersOnly = form.kind === 'leaders';
  // نشاط عام للفوج: no فرقة either, présence recorded as a count per فرقة
  const isGroup = form.kind === 'group';

  // الخطة السنوية تخصّ نشاط الفرقة وحده
  const usesPlan = !isVisit && !isLeadersOnly && !isGroup;
  // ما هو مبرمج في اليوم المختار بالذات — يُعرض للقائد فور اختياره التاريخ
  const plannedThisDay = planItems.find((i) => i.date === form.date) || null;
  const linkedItem = planItems.find((i) => String(i.id) === String(form.plan_item_id)) || null;
  // اقتراحات العنوان: بنود الخطة غير المنجزة، و ما يوافق اليوم المختار في الأعلى
  const planSuggestions = planItems
    .map((i) => ({
      key: String(i.id),
      id: i.id,
      value: i.title,
      label: i.title,
      hint: fmtDate(i.date),
      badge: i.date === form.date ? t('session.planToday') : null,
    }))
    .sort((a, b) => (a.badge ? 0 : 1) - (b.badge ? 0 : 1));
  // Both pickers stay usable with 40+ names: filter on the full name, and never
  // hide an already-ticked row — otherwise a search makes selections look lost.
  const matches = (person, query) => personMatches(query, person);

  // A زيارة is recorded inside a فرقة, so only its active عناصر can be visited
  const visitableMembers = (members.data || []).filter(
    (m) =>
      m.status === 'active' &&
      form.branch_ids.includes(m.branch_id) &&
      (!memberQuery || form.member_ids.includes(m.id) || matches(m, memberQuery))
  );
  // Les cochés passent en tête, figés au choix des فرق : cocher ou décocher une ligne
  // ne la fait pas sauter sous le doigt.
  const pinnedKey = `${creating}|${form.kind}|${form.branch_ids.join(',')}|${form.leader_id}`;
  const pinnedHelpers = useMemo(
    () => new Set(form.helper_ids),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pinnedKey]
  );
  const shownHelpers = availableHelpers
    .filter((l) => !helperQuery || form.helper_ids.includes(l.id) || matches(l, helperQuery))
    .sort((a, b) => pinnedHelpers.has(b.id) - pinnedHelpers.has(a.id));
  const allMembersPicked =
    visitableMembers.length > 0 && visitableMembers.every((m) => form.member_ids.includes(m.id));
  const allHelpersPicked =
    shownHelpers.length > 0 && shownHelpers.every((l) => form.helper_ids.includes(l.id));

  const natureOptions = ACTIVITY_TYPES.map((a) => ({ value: a.value, label: t(a.key) }));
  const kindOptions = [
    { value: 'activity', label: t('session.kindActivity') },
    { value: 'visit', label: t('session.kindVisit') },
    { value: 'leaders', label: t('session.kindLeaders') },
    { value: 'group', label: t('session.kindGroup') },
  ];
  const labelOf = (options, v) => options.find((o) => String(o.value) === String(v))?.label;
  // Every active filter as a removable chip — the value is what the قائد picked
  const chips = [
    branch && {
      key: 'branch',
      value: branchName(branchList.find((b) => String(b.id) === String(branch)) || {}, i18n.language),
      clear: () => patch({ branch: '', group: '' }),
    },
    groupFilter && {
      key: 'group',
      value: branchList.flatMap((b) => b.groups || []).find((g) => String(g.id) === groupFilter)?.name,
      isolate: true,
      clear: () => patch({ group: '' }),
    },
    (from || to) && {
      key: 'period',
      value:
        from && to
          ? `${fmtDate(from)} – ${fmtDate(to)}`
          : from
            ? `${t('session.dateFrom')} ${fmtDate(from)}`
            : `${t('session.dateTo')} ${fmtDate(to)}`,
      clear: () => patch({ from: '', to: '' }),
    },
    leaderFilter && {
      key: 'leader',
      value: memberName(leaderList.find((l) => String(l.id) === String(leaderFilter)) || {}),
      clear: () => patch({ leader: '' }),
    },
    activityType && { key: 'nature', value: labelOf(natureOptions, activityType), clear: () => patch({ activity_type: '' }) },
    kindFilter && { key: 'kind', value: labelOf(kindOptions, kindFilter), clear: () => patch({ kind: '' }) },
    todoFilter && {
      key: 'todo',
      value: TODO_KINDS.includes(todoFilter) ? `${t('session.todo')} · ${t(TODO_BADGE[todoFilter])}` : t('session.todo'),
      clear: () => patch({ todo: '' }),
    },
  ].filter(Boolean);

  // Month headers only make sense in date order; a ranking by attendance is one flat list
  const ranked = sort !== 'date_desc' && sort !== 'date_asc';
  // Today's نشاطات first, for the قائد standing in the hall: newest first puts next
  // week's above them, oldest first puts them at the bottom. Not when the list is
  // filtered or ranked, nor when they already open it
  const today = todayISO();
  const todayRows = !filtering && !ranked ? list.filter((s) => s.date === today) : [];
  const pinToday = todayRows.length > 0 && list[0]?.date !== today;
  const months = [];
  for (const s of list) {
    const key = s.date.slice(0, 7);
    if (months.at(-1)?.key !== key) months.push({ key, rows: [] });
    months.at(-1).rows.push(s);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('session.title')}
        // No count before the first answer: «aucune séance trouvée» flashed while loading
        description={
          filtering && sessions.data ? t('session.resultCount', { count: list.length }) : t('session.subtitle')
        }
      >
        {(() => {
          const q = new URLSearchParams(params);
          q.delete('branch');
          return <ExportPdfButton kind="sessions-list" id={params.get('branch') || 0} query={q.toString()} compact />;
        })()}
        <PeriodReportButton compact />
        {editable && (
          <Button variant="brand" onClick={() => setCreating(true)}>
            <IconPlus />
            {t('session.newSession')}
          </Button>
        )}
      </PageHeader>

      {/* Toolbar: search + the two filters used every week stay in view; the rest
          folds behind الفلاتر. On phones everything but the search folds. */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1 basis-0 sm:basis-64">
            {/* Short enough to fit a 360px phone whole; names what the search matches
                (titre, lieu, قائد or مساعد) */}
            <SearchInput value={q} onChange={setQ} placeholder={t('session.listSearch')} />
          </div>
          <div className={cn('order-last w-full sm:order-none sm:w-auto', showFilters ? 'block' : 'hidden sm:block')}>
            <FilterSelect
              value={branch}
              // A طليعة belongs to its فرقة: changing the فرقة drops it
              onChange={(v) => patch({ branch: v, group: '' })}
              allLabel={t('member.allBranches')}
              ariaLabel={t('member.branch')}
              className="w-full sm:w-auto sm:min-w-44"
              icon={<IconShield className="opacity-60" />}
              options={branchList.map((b) => ({
                value: b.id,
                label: branchName(b, i18n.language),
              }))}
            />
          </div>
          {/* A فرقة split into طلائع runs some حصص for one طليعة only: this narrows the
              journal to what that طليعة took part in, whole-فرقة أنشطة included */}
          {filterGroups.length > 0 && (
            <div className={cn('order-last w-full sm:order-none sm:w-auto', showFilters ? 'block' : 'hidden sm:block')}>
              <FilterSelect
                value={groupFilter}
                onChange={(v) => patch({ group: v })}
                allLabel={t('session.allGroups')}
                ariaLabel={t('session.filterByGroup')}
                className="w-full sm:w-auto sm:min-w-40"
                options={filterGroups.map((g) => ({ value: g.id, label: g.name }))}
              />
            </div>
          )}
          <div className={cn('order-last w-full sm:order-none sm:w-auto', showFilters ? 'block' : 'hidden sm:block')}>
            <DateRangePicker
              value={{ from, to }}
              onChange={({ from: f, to: tt }) => patch({ from: f, to: tt })}
            />
          </div>
          {/* «À régulariser»: past séances whose présence is not confirmed, whose
              evaluation or finances are missing — shown only when there is some */}
          {(todoCount > 0 || todoFilter) && (
            <Button
              variant={todoFilter ? 'secondary' : 'outline'}
              // Phones: a row of its own, so the search keeps the first one with الفلاتر
              className="shrink-0 px-3 max-sm:order-1 max-sm:w-full"
              aria-pressed={!!todoFilter}
              onClick={() => patch({ todo: todoFilter ? '' : '1' })}
            >
              <IconAlert />
              {t('session.todo')}
              {todoCount > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-warning px-1 text-[0.6875rem] font-bold tabular-nums text-warning-foreground">
                  {todoCount}
                </span>
              )}
            </Button>
          )}
          {/* As on the عناصر list: the word goes below 400px so the search keeps the
              room for its hint; the count stays, and is part of the button's name */}
          <Button
            variant={showFilters ? 'secondary' : 'outline'}
            className="min-w-11 shrink-0 px-3"
            aria-expanded={showFilters}
            aria-controls="session-more-filters"
            aria-label={moreFilters > 0 ? `${t('session.filters')} (${moreFilters})` : t('session.filters')}
            onClick={() => setShowFilters((v) => !v)}
          >
            <IconFilter />
            <span className="hidden min-[400px]:inline">{t('session.filters')}</span>
            {moreFilters > 0 && (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[0.6875rem] font-bold tabular-nums text-primary-foreground">
                {moreFilters}
              </span>
            )}
          </Button>
        </div>

        {showFilters && (
          <div id="session-more-filters" className="animate-reveal flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            {/* Searchable: the قادة list runs to 40+ names, and this is the "what did
                he actually run this year" question — it matches مساعدين too. */}
            <SearchSelect
              value={leaderFilter}
              onChange={(e) => patch({ leader: e.target.value })}
              options={leaderList.map((l) => ({ value: l.id, label: memberName(l) }))}
              clearLabel={t('session.allAnimators')}
              placeholder={t('session.allAnimators')}
              searchPlaceholder={t('session.searchLeader')}
              emptyLabel={t('member.noListValue')}
              ariaLabel={t('session.leader')}
              className="sm:w-auto sm:min-w-48"
            />
            <FilterSelect
              value={activityType}
              onChange={(v) => patch({ activity_type: v })}
              allLabel={t('session.allNatures')}
              ariaLabel={t('session.nature')}
              className="sm:w-auto sm:min-w-44"
              options={natureOptions}
            />
            <FilterSelect
              value={kindFilter}
              onChange={(v) => patch({ kind: v })}
              allLabel={t('session.allKinds')}
              ariaLabel={t('session.kind')}
              className="sm:w-auto sm:min-w-40"
              options={kindOptions}
            />
            {/* "Which نشاط did they skip" is a ranking, not a filter — the counts are
                already on every row, so it is one ORDER BY away. */}
            <FilterSelect
              value={sort}
              onChange={setSort}
              ariaLabel={t('member.sortBy')}
              className="sm:w-auto sm:min-w-52"
              icon={<IconSort className="opacity-60" />}
              options={[
                { value: 'date_desc', label: t('session.sortDateDesc') },
                { value: 'date_asc', label: t('session.sortDateAsc') },
                { value: 'absent_desc', label: t('session.sortAbsentDesc') },
                { value: 'present_desc', label: t('session.sortPresentDesc') },
                { value: 'rate_asc', label: t('session.sortRateAsc') },
                { value: 'rate_desc', label: t('session.sortRateDesc') },
              ]}
            />
          </div>
        )}

        {/* What is narrowing the list, each removable on its own */}
        <FilterChips chips={chips} onClearAll={clearFilters} />
      </div>

      {sessions.error ? (
        <ErrorState message={t('error.loadFailed')} onRetry={sessions.reload} retryLabel={t('error.retry')} />
      ) : !sessions.data ? (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-5 w-40" />
          <Card className="divide-y divide-border">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="flex gap-4 p-4">
                <Skeleton className="h-10 w-10 shrink-0" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-1/3" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
            ))}
          </Card>
        </div>
      ) : list.length === 0 ? (
        <Card>
          <EmptyState
            icon={<IconCalendar className="h-6 w-6" />}
            title={t(filtering ? 'common.noResults' : 'session.noSessions')}
            action={
              filtering ? (
                <Button variant="outline" onClick={clearFilters}>
                  {t('common.clearFilters')}
                </Button>
              ) : editable ? (
                <Button variant="brand" onClick={() => setCreating(true)}>
                  <IconPlus />
                  {t('session.newSession')}
                </Button>
              ) : null
            }
          >
            {t(filtering ? 'common.noResultsHint' : 'session.noSessionsHint')}
          </EmptyState>
        </Card>
      ) : ranked ? (
        <div aria-busy={refreshing || undefined} className={cn('transition-opacity', refreshing && 'opacity-60')}>
          <SessionList rows={list} ranked lang={i18n.language} t={t} branchList={branchList} />
        </div>
      ) : (
        <div aria-busy={refreshing || undefined} className={cn('space-y-6 transition-opacity', refreshing && 'opacity-60')}>
          {pinToday && (
            <section aria-labelledby="sessions-today" className="space-y-2">
              <h2 id="sessions-today" className="py-2 text-base font-semibold">
                {t('common.today')}
              </h2>
              <SessionList rows={todayRows} lang={i18n.language} t={t} branchList={branchList} />
            </section>
          )}
          {months.map(({ key, rows }) => {
            const rate = monthRate(rows);
            return (
              <section key={key} aria-labelledby={`month-${key}`} className="space-y-2">
                {/* Sticks under the phone top bar (4rem + notch), at the top on desktop */}
                <div className="sticky top-[calc(4rem+env(safe-area-inset-top,0px))] z-10 -mx-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 bg-background px-1 py-2 lg:top-0">
                  <h2 id={`month-${key}`} className="text-base font-semibold">
                    {fmtMonth(key, i18n.language)}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {t('session.monthCount', { count: rows.length })}
                    {rate !== null && (
                      <>
                        {' · '}
                        {t('session.monthRate')} <span dir="ltr" className="font-medium tabular-nums text-foreground">{rate}%</span>
                      </>
                    )}
                  </p>
                </div>
                <SessionList rows={rows} lang={i18n.language} t={t} branchList={branchList} />
              </section>
            );
          })}
        </div>
      )}

      <Dialog
        open={creating}
        onClose={() => setCreating(false)}
        title={t(
          isVisit
            ? 'session.newVisit'
            : isLeadersOnly
              ? 'session.newLeadersSession'
              : isGroup
                ? 'session.newGroupSession'
                : 'session.newSession'
        )}
        // Pinned under the scrolling steps, as in the edit dialog: on a phone the
        // participant lists ran past the screen and «حفظ» had to be scrolled to. The
        // error sits with the buttons, so it shows wherever the step is scrolled.
        footer={
          branches.error || leaders.error ? undefined : (
            <div className="space-y-2">
              {error && (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {error}
                </p>
              )}
              <div className="flex items-center justify-between gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    if (step === 0) setCreating(false);
                    else {
                      setError(null);
                      setStep(step - 1);
                    }
                  }}
                >
                  {t(step === 0 ? 'common.cancel' : 'common.back')}
                </Button>
                {/* Distinct keys: React would otherwise reuse the «التالي» button and
                    flip it to type=submit mid-click, so the browser submits the form
                    on step two and the مطالب step is never seen */}
                {step < 2 ? (
                  <Button key="next" type="button" onClick={nextStep}>
                    {t('common.next')}
                  </Button>
                ) : (
                  <Button key="save" type="submit" form="session-create-form" loading={saving}>
                    {t('common.save')}
                  </Button>
                )}
              </div>
            </div>
          )
        }
      >
        {branches.error || leaders.error ? (
          <ErrorState
            message={t('error.loadFailed')}
            onRetry={() => {
              if (branches.error) branches.reload();
              if (leaders.error) leaders.reload();
            }}
            retryLabel={t('error.retry')}
          />
        ) : (
        <form id="session-create-form" onSubmit={create} className="space-y-4">
          {(() => {
          const kindField = (
          <div className="space-y-1.5">
            <Label htmlFor="s_kind">{t('session.kind')}</Label>
            {/* A select, not segments: four kinds no longer fit side by side on a phone */}
            <Select id="s_kind" value={form.kind} onChange={(e) => pickKind(e.target.value)}>
              <option value="activity">{t('session.kindActivity')}</option>
              <option value="visit">{t('session.kindVisit')}</option>
              <option value="leaders">{t('session.kindLeaders')}</option>
              <option value="group">{t('session.kindGroup')}</option>
            </Select>
            {isGroup && <p className="text-xs text-muted-foreground">{t('session.groupHint')}</p>}
          </div>
          );

          const titleField = (
          <div className="space-y-1.5">
            <Label htmlFor="s_title">{t(isGroup ? 'session.occasion' : 'session.sessionTitle')}</Label>
            {/* عنوان النشاط يقترح بنود الخطة السنوية غير المنجزة، و المبرمج في نفس اليوم
                يأتي أولًا. الكتابة حرّة دائمًا: نشاط خارج الخطة يُكتب كما هو. */}
            <Combobox
              id="s_title"
              required
              placeholder={t('session.sessionTitleHint')}
              value={form.title}
              options={usesPlan ? planSuggestions : []}
              onPick={(o) => setForm((f) => ({ ...f, title: o.value, plan_item_id: String(o.id) }))}
              // Typing by hand means "not that plan item any more" — the link only
              // survives while the title is the one that was picked.
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value, plan_item_id: '' }))}
            />
          </div>
          );

          // ما تقوله الخطة عن هذا اليوم: يُعرض بمجرد اختيار التاريخ، و ينتقل إلى العنوان بنقرة
          const planLinked = usesPlan && linkedItem && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-success-line bg-success-soft px-3 py-2 text-xs">
              <IconCheck className="h-3.5 w-3.5 shrink-0 text-success" />
              <span className="min-w-0 flex-1">
                {t('session.linkedToPlan', { date: fmtDate(linkedItem.date) })}
              </span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setForm((f) => ({ ...f, plan_item_id: '' }))}
              >
                {t('session.unlinkPlan')}
              </Button>
            </div>
          );
          // Still shown next to the green chip when the قائد moved the date onto a day
          // carrying another بند — switching to it stays one tap away.
          const planDay = usesPlan && plannedThisDay && plannedThisDay.id !== linkedItem?.id && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/25 bg-primary-soft px-3 py-2 text-xs">
              <IconCalendar className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1">
                <span className="text-muted-foreground">{t('session.plannedThisDay')}</span>{' '}
                <span className="font-medium">{plannedThisDay.title}</span>
              </span>
              <Button size="sm" variant="outline" onClick={() => pickPlanItem(plannedThisDay.id)}>
                {t('session.usePlanned')}
              </Button>
            </div>
          );

          const dateField = (
            <div className="space-y-1.5">
              <Label htmlFor="s_date">{t('common.date')}</Label>
              <DatePicker
                id="s_date"
                required
                clearable={false}
                value={form.date}
                onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
              />
            </div>
          );
          const timeField = (
            <div className="space-y-1.5">
              <Label htmlFor="s_time">{t('session.time')}</Label>
              <TimePicker
                id="s_time"
                value={form.start_time}
                onChange={(e) => setForm((f) => ({ ...f, start_time: e.target.value }))}
              />
            </div>
          );
          const placeField = (
            <div className="space-y-1.5">
              <Label htmlFor="s_place">{t('session.place')}</Label>
              <Input
                id="s_place"
                autoComplete="off"
                value={form.place}
                onChange={(e) => setForm((f) => ({ ...f, place: e.target.value }))}
              />
            </div>
          );
          const natureField = !isVisit && (
              <div className="space-y-1.5">
                <Label htmlFor="s_nature">{t('session.nature')}</Label>
                <Select
                  id="s_nature"
                  required={isGroup}
                  value={form.activity_type}
                  onChange={(e) => setForm((f) => ({ ...f, activity_type: e.target.value }))}
                >
                  <option value="">—</option>
                  {ACTIVITY_TYPES.map((a) => (
                    <option key={a.value} value={a.value}>
                      {t(a.key)}
                    </option>
                  ))}
                </Select>
              </div>
          );
          const feeField = !isVisit && !isGroup && (
              <div className="space-y-1.5">
                <Label htmlFor="s_fee">{t('session.fee')}</Label>
                <AmountInput
                  id="s_fee"
                  placeholder="—"
                  value={form.fee}
                  onChange={(e) => setForm((f) => ({ ...f, fee: e.target.value }))}
                />
                {/* المبلغ هنا هو المتوقَّع من كل عنصر: تفتح به خانة الاشتراك في
                    لائحة الحضور، فلا يُكتب رقمًا رقمًا لمن دفعه كاملًا */}
                <p className="text-xs text-muted-foreground">{t('session.feeHint')}</p>
              </div>
          );
          // نشاط القادة: الفرق اختيارية، مدعوّة لا صاحبة النشاط — لا رئيسية بينها
          const branchesLabel = t(isLeadersOnly ? 'session.invitedBranches' : 'session.branches');
          const branchesField = !isGroup && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label>{branchesLabel}</Label>
                {/* حصّة واحدة قد تجمع فرقتين: تُختار كل فرقة معنيّة، و تبقى واحدة
                    على الأقل. الأولى المختارة هي الرئيسية (الخطة و المطالب). */}
                <div className="flex flex-wrap gap-2" role="group" aria-label={branchesLabel}>
                  {sectionBranches.map((b) => {
                    const on = form.branch_ids.includes(b.id);
                    const primary = form.branch_ids[0] === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleBranch(b.id)}
                        className={cn(
                          'focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-[color,background-color,border-color,scale] active:scale-[0.97] sm:min-h-9',
                          on
                            ? 'border-primary bg-primary-soft font-medium text-primary'
                            : 'border-input bg-card text-muted-foreground hover:bg-accent'
                        )}
                      >
                        <IconSwap
                          on={on}
                          onIcon={<IconCheck className="h-3.5 w-3.5" />}
                          className="h-3.5 w-3.5"
                          collapse
                        />
                        {branchName(b, i18n.language)}
                        {primary && !isLeadersOnly && form.branch_ids.length > 1 && (
                          <span className="text-xs uppercase opacity-70">
                            {t('session.branchPrimary')}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {isLeadersOnly ? (
                  <p className="text-xs text-muted-foreground">{t('session.invitedBranchesHint')}</p>
                ) : (
                  form.branch_ids.length > 1 && (
                    <p className="text-xs text-muted-foreground">{t('session.branchesHint')}</p>
                  )
                )}
              </div>
          );
          // المجموعات: تظهر فقط للفرق المقسَّمة، و لنشاط الفرقة وحده. لا اختيار
          // = الفرقة كاملةً، فالفرقة غير المقسَّمة لا ترى هذا الحقل أصلًا.
          const groupsField = form.kind === 'activity' && groupedBranches.length > 0 && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label>{t('session.groups')}</Label>
                <div className="space-y-2">
                  {groupedBranches.map((b) => (
                    <div key={b.id} className="flex flex-wrap items-center gap-2">
                      {groupedBranches.length > 1 && (
                        <span className="text-xs text-muted-foreground">
                          {branchName(b, i18n.language)}
                        </span>
                      )}
                      <div
                        className="flex flex-wrap gap-2"
                        role="group"
                        aria-label={`${t('session.groups')} — ${branchName(b, i18n.language)}`}
                      >
                        {b.groups.map((g) => {
                          const on = form.group_ids.includes(g.id);
                          return (
                            <button
                              key={g.id}
                              type="button"
                              aria-pressed={on}
                              onClick={() => toggleGroup(g.id)}
                              className={cn(
                                'focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-[color,background-color,border-color,scale] active:scale-[0.97] sm:min-h-9',
                                on
                                  ? 'border-primary bg-primary-soft font-medium text-primary'
                                  : 'border-input bg-card text-muted-foreground hover:bg-accent'
                              )}
                            >
                              <IconSwap
                                on={on}
                                onIcon={<IconCheck className="h-3.5 w-3.5" />}
                                className="h-3.5 w-3.5"
                                collapse
                              />
                              {g.name}
                              <span className="text-xs opacity-70">{g.member_count}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">{t('session.groupsHint')}</p>
              </div>
          );
          const leaderField = (
            <div className="space-y-1.5">
              <Label htmlFor="s_leader">
                {t(isVisit || isLeadersOnly ? 'session.visitMainLeader' : 'session.leader')}
              </Label>
              <SearchSelect
                id="s_leader"
                required
                value={form.leader_id}
                onChange={(e) => setForm((f) => ({ ...f, leader_id: e.target.value }))}
                options={sectionLeaders
                  .filter((l) => l.status === 'active' || l.id === Number(form.leader_id))
                  .map((l) => ({ value: l.id, label: memberName(l) }))}
                placeholder={t('leader.selectLeader')}
                searchPlaceholder={t('session.searchLeader')}
                emptyLabel={t('member.noListValue')}
                ariaLabel={t(isVisit || isLeadersOnly ? 'session.visitMainLeader' : 'session.leader')}
              />
            </div>
          );
          // بطاقة التحضير: تُعرض بطاقات الفرقة الرئيسية غير المربوطة، و الربط اختياري
          const prepField = form.kind === 'activity' && prepCardOptions.length > 0 && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="s_prep">{t('prep.cardLabel')}</Label>
                <SearchSelect
                  id="s_prep"
                  value={form.prep_card_id}
                  onChange={(e) => setForm((f) => ({ ...f, prep_card_id: e.target.value }))}
                  options={prepCardOptions}
                  clearLabel={t('prep.noCard')}
                  placeholder={t('prep.noCard')}
                  searchPlaceholder={t('prep.searchPlaceholder')}
                  emptyLabel={t('common.noResults')}
                  ariaLabel={t('prep.cardLabel')}
                />
                <p className="text-xs text-muted-foreground">{t('session.prepCardHint')}</p>
              </div>
          );

          // زيارة الأهل: pick the عناصر whose families were visited — each one gets the
          // visit recorded in their file the moment the نشاط is saved
          const visitPicker = isVisit && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <Label>
                  {t('session.visitedMembers')}
                  <span className="ms-2 font-normal tabular-nums text-muted-foreground">
                    {t('session.selectedCount', { count: form.member_ids.length })}
                  </span>
                </Label>
                {visitableMembers.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="-my-1 px-2 text-primary"
                    aria-pressed={allMembersPicked}
                    onClick={() =>
                      toggleAll(
                        'member_ids',
                        visitableMembers.map((m) => m.id),
                        allMembersPicked
                      )
                    }
                  >
                    {t(allMembersPicked ? 'common.clearSelection' : 'common.selectAll')}
                  </Button>
                )}
              </div>
              <SearchInput
                value={memberQuery}
                onChange={setMemberQuery}
                autoFocusHotkey={false}
                placeholder={t('session.searchMember')}
              />
              {visitableMembers.length === 0 ? (
                <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  {t(memberQuery ? 'common.noResults' : 'member.noMembers')}
                </p>
              ) : (
                <div className="max-h-52 overflow-y-auto rounded-lg border border-border p-1.5">
                  {visitableMembers.map((m) => (
                    <label
                      key={m.id}
                      className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-sm hover:bg-accent/60 sm:min-h-9"
                    >
                      <input
                        type="checkbox"
                        checked={form.member_ids.includes(m.id)}
                        onChange={() => toggleVisited(m.id)}
                      />
                      {memberName(m)}
                    </label>
                  ))}
                </div>
              )}
            </div>
          );

          // نشاط عام للفوج: عدد الحضور لكل فرقة بالتفصيل + عدد حضور القادة
          const groupCounts = isGroup && (
            <div className="space-y-1.5">
              <Label>{t('session.branchCounts')}</Label>
              <div className="space-y-2 rounded-xl border border-border p-3">
                {sectionBranches.map((b) => (
                  <div key={b.id} className="flex items-center justify-between gap-3">
                    <Label htmlFor={`s_count_${b.id}`} className="flex-1">
                      {branchName(b, i18n.language)}
                    </Label>
                    <Input
                      id={`s_count_${b.id}`}
                      type="number"
                      inputMode="numeric"
                      min="0"
                      placeholder="0"
                      className="w-24"
                      value={form.branch_counts[b.id] ?? ''}
                      onChange={(e) => setBranchCount(b.id, e.target.value)}
                    />
                  </div>
                ))}
                <div className="flex items-center justify-between gap-3 border-t border-border pt-2">
                  <Label htmlFor="s_leaders_count" className="flex-1">
                    {t('session.leadersCount')}
                  </Label>
                  <Input
                    id="s_leaders_count"
                    type="number"
                    inputMode="numeric"
                    min="0"
                    placeholder="0"
                    className="w-24"
                    value={form.leaders_count}
                    onChange={(e) => setForm((f) => ({ ...f, leaders_count: e.target.value }))}
                  />
                </div>
              </div>
            </div>
          );

          const helpersPicker = !isGroup && (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <Label>
                {t(isVisit || isLeadersOnly ? 'session.visitParticipants' : 'session.helpers')}
                <span className="ms-2 font-normal tabular-nums text-muted-foreground">
                  {t('session.selectedCount', { count: form.helper_ids.length })}
                </span>
              </Label>
              {shownHelpers.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="-my-1 px-2 text-primary"
                  aria-pressed={allHelpersPicked}
                  onClick={() =>
                    toggleAll(
                      'helper_ids',
                      shownHelpers.map((l) => l.id),
                      allHelpersPicked
                    )
                  }
                >
                  {t(allHelpersPicked ? 'common.clearSelection' : 'common.selectAll')}
                </Button>
              )}
            </div>
            {availableHelpers.length > 0 && (
              <SearchInput
                value={helperQuery}
                onChange={setHelperQuery}
                autoFocusHotkey={false}
                placeholder={t('session.searchLeader')}
              />
            )}
            {shownHelpers.length === 0 ? (
              <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                {t(availableHelpers.length === 0 ? 'session.noHelpersAvailable' : 'common.noResults')}
              </p>
            ) : (
              <div className="max-h-52 overflow-y-auto rounded-lg border border-border p-1.5">
                {shownHelpers.map((l) => (
                  <label
                    key={l.id}
                    className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-sm hover:bg-accent/60 sm:min-h-9"
                  >
                    <input
                      type="checkbox"
                      checked={form.helper_ids.includes(l.id)}
                      onChange={() => toggleHelper(l.id)}
                    />
                    {memberName(l)}
                  </label>
                ))}
              </div>
            )}
          </div>
          );

          // ضيوف نشاط القادة: من ليس في البرنامج يُكتب اسمه فقط — Enter يضيفه دون إرسال النموذج
          const guestsField = isLeadersOnly && (
            <div className="space-y-1.5">
              <Label htmlFor="s_guest">
                {t('session.guests')}
                {form.guest_names.length > 0 && (
                  <span className="ms-2 font-normal tabular-nums text-muted-foreground">
                    {form.guest_names.length}
                  </span>
                )}
              </Label>
              <div className="flex gap-2">
                <Input
                  id="s_guest"
                  autoComplete="off"
                  maxLength={120}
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
                <Button variant="outline" onClick={addGuest} disabled={!guestInput.trim()}>
                  <IconPlus />
                  {t('session.addGuest')}
                </Button>
              </div>
              {form.guest_names.length > 0 ? (
                <ul className="flex flex-wrap gap-2">
                  {form.guest_names.map((name) => (
                    <li
                      key={name}
                      className="inline-flex min-h-9 items-center gap-1 rounded-full border border-border bg-card ps-3 text-sm"
                    >
                      {name}
                      {/* The icon size keeps its 44px on a phone, as every other target */}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="rounded-full text-muted-foreground"
                        onClick={() => removeGuest(name)}
                        aria-label={`${t('common.delete')} — ${name}`}
                      >
                        <IconX className="h-3.5 w-3.5" />
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">{t('session.guestsHint')}</p>
              )}
            </div>
          );

          const matalibField = !isVisit && !isLeadersOnly && !isGroup && selectedBranch?.total_requirements > 0 && (
            <div className="space-y-1.5">
              <Label>
                {t('session.requirements')}
                <span className="ms-2 font-normal tabular-nums text-muted-foreground">
                  {t('session.selectedCount', { count: form.matalib.length })}
                </span>
              </Label>
              <BranchRequirementGrid
                branchId={selectedBranch.id}
                wrapClassName="max-h-56 overflow-y-auto rounded-lg border border-border p-2"
                total={selectedBranch.total_requirements}
                selected={form.matalib}
                onToggle={toggleMatalib}
                label={t('session.requirements')}
              />
            </div>
          );

          const steps = [
              t('session.stepEssentials'),
              t('session.stepDetails'),
              t('session.stepParticipants'),
            ];
            return (
              <>
                <ol className="flex items-center gap-2 text-xs">
                  {steps.map((s, i) => (
                    <li
                      key={s}
                      aria-current={i === step ? 'step' : undefined}
                      className={cn('flex items-center gap-1.5', i < steps.length - 1 && 'flex-1')}
                    >
                      <span
                        className={cn(
                          'flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-semibold tabular-nums',
                          i <= step
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted text-muted-foreground'
                        )}
                      >
                        {i + 1}
                      </span>
                      <span className={i === step ? 'font-medium' : 'text-muted-foreground'}>
                        {s}
                      </span>
                      {i < steps.length - 1 && <span className="h-px min-w-3 flex-1 bg-border" />}
                    </li>
                  ))}
                </ol>
                {step === 0 && (
                  <div className="space-y-4">
                    {/* Both أقسام on screen: the first thing to settle, since it decides
                        which فرق and قادة the next steps offer */}
                    {!onScreen && <SectionField value={formSection} onChange={pickSection} />}
                    {kindField}
                    {titleField}
                    {planLinked}
                    {planDay}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      {dateField}
                      {timeField}
                    </div>
                  </div>
                )}
                {step === 1 && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      {placeField}
                      {natureField}
                      {feeField}
                      {leaderField}
                    </div>
                    {branchesField}
                    {groupsField}
                    {prepField}
                  </div>
                )}
                {step === 2 && (
                  <div className="space-y-4">
                    {visitPicker}
                    {groupCounts}
                    {helpersPicker}
                    {guestsField}
                    {/* What happened, while it is fresh: each family's own details are
                        written on the visit's page once it is saved */}
                    {isVisit && (
                      <Field label={t('visit.report')} hint={t('visit.reportCreateHint')}>
                        {(p) => (
                          <Textarea
                            {...p}
                            dir="auto"
                            rows={4}
                            maxLength={4000}
                            value={form.report}
                            placeholder={t('visit.reportPlaceholder')}
                            onChange={(e) => setForm((f) => ({ ...f, report: e.target.value }))}
                          />
                        )}
                      </Field>
                    )}
                    {matalibField}
                  </div>
                )}
              </>
            );
          })()}
        </form>
        )}
      </Dialog>
    </div>
  );
}
