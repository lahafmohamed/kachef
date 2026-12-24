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
import { fmtMonth, resultTone } from '../lib/treasury';
import { fmtScore } from '../lib/evaluations';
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
  Button,
  ChipRow,
  ChoiceChip,
  cn,
  DayMark,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  FilterButton,
  HeaderAction,
  IconCalendar,
  IconCheck,
  IconPlus,
  IconShield,
  IconSort,
  IconStar,
  IconX,
  Input,
  ITEM_LINE,
  Label,
  MetaParts,
  PageHeader,
  PageSheet,
  Select,
  Sep,
  SheetTabs,
  Skeleton,
  Textarea,
  useToast,
} from '../components/ui';
import { BranchRequirementGrid } from '../components/MatalibCatalog';
import { RateValue } from '../components/MemberParts';

// The journal's filters, as the URL and the API both name them
const FILTER_KEYS = ['q', 'branch', 'group', 'from', 'to', 'leader', 'activity_type', 'kind', 'todo'];
// «À régulariser»: all three gaps (1), or one of them — in the order they are said
const TODO_KINDS = ['attendance', 'eval', 'finances'];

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

/**
 * What places a نشاط, on one quiet line under its title. The فرقة comes first and in ink:
 * it is what tells two rows of the same day apart. Then its طلائع, hour, place, قائد and
 * type, and what hangs on it — plan, مطالب, ضيوف — as plain words.
 */
function whereParts(s, { lang, t, branchList, bothSections }) {
  const ink = (text) => <span className="font-medium text-foreground">{text}</span>;
  const named = (s.branch_ids || []).map((id) => branchList.find((b) => b.id === id)).filter(Boolean);
  const kind = { visit: 'session.kindVisit', leaders: 'session.kindLeaders', group: 'session.kindGroup' }[s.kind];
  const who = s.branch_id
    ? [
        // النشاط المشترك يعرض كل فرقه: القائد يعرف من حضر الحصّة معه
        ...(named.length > 1 ? named : [named[0] || s]).map((b) => ink(branchName(b, lang))),
        // النشاط المحصور بمجموعات: أسماؤها تُذكر بعد الفرقة، فحصّتان لفرقة واحدة في
        // اليوم نفسه يُميَّز بينهما من القائمة مباشرة
        ...(s.group_ids || []).map((gid) => branchList.flatMap((b) => b.groups || []).find((g) => g.id === gid)?.name),
      ]
    : [
        kind && ink(t(kind)),
        // No فرقة to tell them apart: with both أقسام listed, the نشاط names its own
        bothSections && t(`section.${s.section}`),
        // نشاط قادة يبقى للفوج، و فرقه المدعوّة تُذكر بعده
        ...named.map((b) => branchName(b, lang)),
      ];
  const nature = activityTypeKey(s.activity_type);
  return [
    ...who,
    fmtTime(s.start_time),
    s.place?.trim(),
    s.leader,
    nature && t(nature),
    // A زيارة is titled «زيارة منزلية» unless someone wrote otherwise
    s.branch_id && kind && s.title !== t(kind) && t(kind),
    s.plan_item_id && t('session.fromPlan'),
    s.matalib.length > 0 && t('session.matalibCount', { count: s.matalib.length }),
    s.guest_count > 0 && t('session.guestCount', { count: s.guest_count }),
  ];
}

/**
 * What is still to do on it («À régulariser»), said in one line. For a قائد who led the
 * نشاط and has not rated it yet, «À évaluer» — the server hides the others' average from
 * him until he has.
 */
function leftToDo(s, t) {
  const pending = !!s.eval?.pending;
  const kinds = TODO_KINDS.filter(
    (k) => (s.todo?.includes(k) && !(k === 'eval' && pending)) || (k === 'attendance' && s.unconfirmed)
  );
  return [pending && t('eval.toDo'), kinds.length > 0 && t(`session.left.${kinds.join('_')}`)].filter(Boolean).join(' · ');
}

/** How many came, in words. The noun follows the قسم: «3 absentes» in the girls' one. */
function counts(s, t) {
  const n = (key, count) => t(isFeminine(s.section) ? [`${key}F`, key] : key, { count });
  // A نشاط عام للفوج is recorded by counts, so there is no present/absent to show
  if (s.kind === 'group')
    return [
      n('meeting.presentCount', s.branch_counts_total ?? 0),
      s.leaders_count != null && t('member.rosterLeaders', { count: s.leaders_count }),
    ];
  if (s.kind === 'visit') return [t('session.visitedCount', { count: s.present_count || 0 })];
  return [
    n('meeting.presentCount', s.present_count),
    n('meeting.absentCount', s.absent_count),
    s.excused_count > 0 && n('session.excusedCount', s.excused_count),
  ];
}

/**
 * The end of a row: how full it was — a thin bar in one colour, excused in amber, the
 * absent left as empty track — then the counts, so nothing rests on colour alone. The
 * قادة's mark and the money it made or lost close the line, small (the server sends no
 * `money` to who may not see amounts).
 */
function RowFigures({ s, t, lng }) {
  const { marked, rate } = tally(s);
  const called = s.kind !== 'group' && s.kind !== 'visit';
  const taken = !called || (marked > 0 && !untaken(s));
  const [first, ...rest] = taken ? counts(s, t).filter(Boolean) : [];
  const m = s.money;
  const tone = m && (m.collected || m.donations || m.expenses) ? resultTone(m.result) : null;
  const mark = !s.eval?.pending && s.eval?.count > 0 ? s.eval.average : null;
  return (
    <div className="col-start-2 min-w-0 space-y-1.5 text-[0.8125rem] leading-snug text-muted-foreground sm:col-start-3">
      {called && taken && (
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="flex h-1.5 min-w-0 flex-1 gap-0.5 overflow-hidden rounded-full bg-foreground/10">
            <span className="rounded-e-full bg-primary" style={{ width: `${(100 * s.present_count) / marked}%` }} />
            {s.excused_count > 0 && (
              <span className="rounded-full bg-warning" style={{ width: `${(100 * s.excused_count) / marked}%` }} />
            )}
          </span>
          <span className="sr-only">{t('session.rateLabel')}</span>
          <span dir="ltr" className="shrink-0 text-sm leading-none font-semibold tabular-nums text-foreground">
            {rate}%
          </span>
        </div>
      )}
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 tabular-nums">
        <p>
          {taken ? (
            <>
              <span className="font-medium text-foreground">{first}</span>
              {rest.map((c) => (
                <Fragment key={c}>
                  {t('member.listSep')}
                  <span className="whitespace-nowrap">{c}</span>
                </Fragment>
              ))}
            </>
          ) : (
            // On a phone the amber line above may just have said it
            <span className={cn((s.unconfirmed || s.todo?.includes('attendance')) && 'max-sm:hidden')}>
              {t('session.notMarked')}
            </span>
          )}
        </p>
        {(mark != null || tone) && (
          <p className="ms-auto flex items-baseline gap-3 font-medium">
            {mark != null && (
              <span title={t('eval.listLabel', { count: s.eval.count })} className="text-foreground">
                <IconStar className="me-1 inline size-3.5 -translate-y-px text-muted-foreground" />
                <span className="sr-only">{t('eval.listLabel', { count: s.eval.count })}</span>
                <span dir="ltr">
                  {fmtScore(mark, lng)}
                  <span className="font-normal text-muted-foreground">/5</span>
                </span>
              </span>
            )}
            {tone && (
              <span title={t(tone.key)} className={tone.className}>
                <span className="sr-only">{t(tone.key)}</span>
                <span dir="ltr">{signed(m.result)}</span>
              </span>
            )}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * One line of the journal: which day, what, how many came, and what is left to do. The
 * day shows only on the first نشاط of a day (`repeat`), so two حصص on the same Saturday
 * read as one day with two entries.
 */
function SessionRow({ s, repeat, ranked, lang, t, branchList, bothSections }) {
  const left = leftToDo(s, t);
  return (
    <li className={ITEM_LINE}>
      <Link
        to={`/sessions/${s.id}`}
        className="focus-ring grid grid-cols-[2.75rem_minmax(0,1fr)] gap-x-3 gap-y-2 px-4 py-3 transition-colors hover:bg-accent/40 sm:grid-cols-[2.75rem_minmax(0,1fr)_17rem] sm:items-center sm:gap-x-4 sm:px-5"
      >
        <DayMark iso={s.date} sub={ranked ? 'month' : 'weekday'} repeat={repeat} className="self-start pt-0.5" />
        <div className="min-w-0">
          <p className="text-[1.0625rem] leading-snug font-medium sm:text-[0.9375rem]">
            <bdi>{s.title}</bdi>
          </p>
          <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
            <MetaParts parts={whereParts(s, { lang, t, branchList, bothSections })} />
          </p>
          {left && <p className="mt-1 text-[0.8125rem] leading-snug font-semibold text-warning">{left}</p>}
        </div>
        <RowFigures s={s} t={t} lng={lang} />
      </Link>
    </li>
  );
}

function SessionList({ rows, ranked, lang, t, branchList }) {
  const { section } = useSection();
  return (
    <ul className="[--line-start:4.5rem] sm:[--line-start:5rem]">
      {rows.map((s, i) => (
        <SessionRow
          key={s.id}
          s={s}
          // A ranked list jumps between dates, so every row keeps its own
          repeat={!ranked && i > 0 && rows[i - 1].date === s.date}
          ranked={ranked}
          lang={lang}
          t={t}
          branchList={branchList}
          bothSections={!section}
        />
      ))}
    </ul>
  );
}

/** A month of the journal, or today: its name stays in view while its rows go by. */
function Period({ id, title, note, children }) {
  return (
    <section aria-labelledby={id}>
      <div className="sticky top-0 z-10 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 bg-card px-4 pt-5 pb-1.5 sm:px-5">
        <h2 id={id} className="text-sm font-semibold">
          {title}
        </h2>
        {note && <p className="text-[0.8125rem] tabular-nums text-muted-foreground">{note}</p>}
      </div>
      {children}
    </section>
  );
}

/**
 * People to tick in the form, searched in place: the عناصر a زيارة went to, the قادة who
 * help. The names picked stay listed whatever is typed, so «all» only touches those on screen.
 */
function PickList({ label, people, picked, onToggle, allPicked, onAll, query, onQuery, placeholder, empty }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-1.5" role="group" aria-label={label}>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <Label>
          {label}
          <span className="ms-2 font-normal tabular-nums text-muted-foreground">
            {t('session.selectedCount', { count: picked.length })}
          </span>
        </Label>
        {people.length > 0 && (
          <Button variant="ghost" size="sm" className="-me-2 px-2 text-primary" aria-pressed={allPicked} onClick={onAll}>
            {t(allPicked ? 'common.clearSelection' : 'common.selectAll')}
          </Button>
        )}
      </div>
      <div className="divide-y divide-border rounded-xl bg-field">
        {onQuery && (
          <SearchInput
            value={query}
            onChange={onQuery}
            autoFocusHotkey={false}
            placeholder={placeholder}
            className="[&_input]:h-11 [&_input]:bg-transparent [&_input]:shadow-none [&_input]:inset-ring-0"
          />
        )}
        {people.length === 0 ? (
          <p className="px-4 py-3 text-[0.8125rem] text-muted-foreground">{empty}</p>
        ) : (
          <div className="max-h-52 overflow-y-auto p-1.5">
            {people.map((p) => (
              <label
                key={p.id}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-[0.9375rem] transition-colors hover:bg-card sm:min-h-9 sm:text-sm"
              >
                <input type="checkbox" checked={picked.includes(p.id)} onChange={() => onToggle(p.id)} />
                <bdi>{memberName(p)}</bdi>
              </label>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function JournalSkeleton() {
  return (
    <div aria-hidden="true" className="px-4 pt-6 sm:px-5">
      <Skeleton className="mb-2 h-3.5 w-28" />
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex items-center gap-4 py-4">
          <Skeleton className="size-10 shrink-0 rounded-lg" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
          <Skeleton className="h-3 w-20" />
        </div>
      ))}
    </div>
  );
}

/** «8 séances · Présence moyenne 48%»: the whole list (`toned`, as on the other lists), or a month. */
function Tally({ count, rate, toned, t }) {
  return (
    <>
      {t('session.monthCount', { count })}
      {rate !== null && (
        <>
          <Sep />
          <span className="whitespace-nowrap">
            {t('session.monthRate')}{' '}
            <RateValue rate={rate} className={toned ? undefined : 'font-medium text-foreground'} />
          </span>
        </>
      )}
    </>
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
  const [filtersOpen, setFiltersOpen] = useState(false);

  const params = new URLSearchParams();
  for (const k of FILTER_KEYS) if (param(k)) params.set(k, param(k));
  if (sort && sort !== 'date_desc') params.set('sort', sort);

  const sessions = useFetch(`/sessions?${params}`);
  const branches = useFetch('/branches');
  // Names + تشكيلة roles only: /leaders needs leaders.read, which a séance writer may lack
  const leaders = useFetch('/leader-options');
  // Visit picker needs the roster; without members.read the fetch would 403
  const members = useFetch('/members', { skip: !has('members.read') });
  // How many séances «À régulariser»: the tab is offered only when there is some, even
  // while another filter narrows the list
  const todoAll = useFetch('/sessions?todo=1');
  const todoCount = todoAll.data?.length || 0;

  const filtering = !!q || FILTER_KEYS.some((k) => param(k));
  // A new search or filter keeps the list on screen, dimmed, until the answer comes
  // back — swapping in skeletons on every keystroke made the page jump. Skeletons
  // are for the first load only.
  const refreshing = sessions.loading && !!sessions.data;
  // What the sheet of filters holds — the badge on its button counts these
  const filterCount =
    [from || to, leaderFilter, activityType, kindFilter].filter(Boolean).length + (sort !== 'date_desc' ? 1 : 0);

  // The two tabs count the list itself. Their figures are taken when a full list lands,
  // and kept while «À régulariser» is on
  const [tabCounts, setTabCounts] = useState({});
  const tabKey = FILTER_KEYS.filter((k) => k !== 'todo').map(param).join('|');
  useEffect(() => {
    if (!sessions.data || todoFilter) return;
    setTabCounts({ key: tabKey, all: sessions.data.length, todo: sessions.data.filter((s) => s.todo?.length).length });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a list lands
  }, [sessions.data]);
  const known =
    tabCounts.key === tabKey
      ? tabCounts
      : { todo: todoFilter === '1' ? sessions.data?.length : tabKey.replace(/\|/g, '') ? undefined : todoAll.data?.length };

  function clearFilters() {
    setQ('');
    patch(Object.fromEntries(FILTER_KEYS.map((k) => [k, ''])));
  }
  // The chips and the sheet: one gap of «À régulariser» goes back to all three
  const clearSheet = () => {
    patch({
      from: '',
      to: '',
      leader: '',
      activity_type: '',
      kind: '',
      ...(TODO_KINDS.includes(todoFilter) && { todo: '1' }),
    });
    setSort('date_desc');
  };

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
  // طلائع of the فرقة the journal is filtered on, or of the only one this account sees —
  // the طليعة filter exists only then
  const filterGroups =
    (branchList.length === 1 ? branchList[0] : branchList.find((b) => String(b.id) === branch))?.groups || [];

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
  // "Which نشاط did they skip" is a ranking, not a filter — the counts are already on
  // every row, so it is one ORDER BY away
  const sortOptions = [
    { value: 'date_desc', label: t('session.sortDateDesc') },
    { value: 'date_asc', label: t('session.sortDateAsc') },
    { value: 'absent_desc', label: t('session.sortAbsentDesc') },
    { value: 'present_desc', label: t('session.sortPresentDesc') },
    { value: 'rate_asc', label: t('session.sortRateAsc') },
    { value: 'rate_desc', label: t('session.sortRateDesc') },
  ];

  // What the sheet of filters narrows, as removable chips — the value is what the قائد
  // picked. The فرقة, the طليعة and «À régulariser» already show on their own row
  const chips = [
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
    // From a link of the dashboard: one gap only
    TODO_KINDS.includes(todoFilter) && {
      key: 'todo',
      value: t(`session.left.${todoFilter}`),
      clear: () => patch({ todo: '1' }),
    },
    // Kept from one visit to the next: said, or the list looks shuffled the day after
    sort !== 'date_desc' && {
      key: 'sort',
      label: t('member.sortBy'),
      value: labelOf(sortOptions, sort),
      clear: () => setSort('date_desc'),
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

  // The same list as on screen — the فرقة as the sheet's id, the rest as query
  const exportQuery = new URLSearchParams(params);
  exportQuery.delete('branch');

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <PageHeader
        title={t('session.title')}
        description={list.length > 0 ? <Tally count={list.length} rate={monthRate(list)} toned t={t} /> : '\u00a0'}
        beside
      >
        <ExportPdfButton kind="sessions-list" id={branch || 0} query={exportQuery.toString()} compact />
        <PeriodReportButton compact className="max-sm:[&_svg]:size-5 sm:h-10 sm:px-4 sm:text-sm" />
        {editable && (
          <HeaderAction
            variant="default"
            icon={<IconPlus strokeWidth={2.25} />}
            label={t('session.newSession')}
            onClick={() => setCreating(true)}
          />
        )}
      </PageHeader>

      {/* The search, then every other filter in one sheet. A wide screen keeps the two
          used every week — which فرقة, which dates — in view beside them. */}
      <div className="flex items-center gap-2">
        {/* Short enough to fit a 360px phone whole; names what the search matches
            (titre, lieu, قائد or مساعد) */}
        <SearchInput value={q} onChange={setQ} placeholder={t('session.listSearch')} className="min-w-0" />
        <FilterButton count={filterCount} label={t('session.filters')} onClick={() => setFiltersOpen(true)} />
        <FilterSelect
          value={branch}
          // A طليعة belongs to its فرقة: changing the فرقة drops it
          onChange={(v) => patch({ branch: v, group: '' })}
          allLabel={t('member.allBranches')}
          ariaLabel={t('member.branch')}
          className="hidden w-auto min-w-44 rounded-xl sm:flex sm:h-10.5"
          icon={<IconShield className="opacity-60" />}
          options={branchList.map((b) => ({ value: b.id, label: branchName(b, i18n.language) }))}
        />
        <DateRangePicker
          value={{ from, to }}
          onChange={({ from: f, to: tt }) => patch({ from: f, to: tt })}
          className="hidden shrink-0 md:flex [&>button:first-child]:h-10.5 [&>button:first-child]:rounded-xl [&>button:first-child]:shadow-sm"
        />
      </div>

      {branchList.length > 1 && (
        <ChipRow
          className="sm:hidden"
          label={t('member.branch')}
          value={branch}
          onChange={(id) => patch({ branch: id, group: '' })}
          options={[
            { value: '', label: t('session.quickAll') },
            ...branchList.map((b) => ({ value: String(b.id), label: branchName(b, i18n.language) })),
          ]}
        />
      )}
      {/* A فرقة split into طلائع runs some حصص for one طليعة only: this narrows the
          journal to what that طليعة took part in, whole-فرقة أنشطة included */}
      {filterGroups.length > 0 && (
        <ChipRow
          label={t('session.filterByGroup')}
          value={groupFilter}
          onChange={(id) => patch({ group: id })}
          options={[
            { value: '', label: t('session.allGroups') },
            ...filterGroups.map((g) => ({ value: String(g.id), label: g.name })),
          ]}
        />
      )}
      <FilterChips chips={chips} onClearAll={clearSheet} />

      {sessions.error ? (
        <ErrorState message={t('error.loadFailed')} onRetry={sessions.reload} retryLabel={t('error.retry')} />
      ) : (
        // clip, not hidden: the rounded corners still cut the rows, and the names of the
        // months can stick to the top of the screen
        <PageSheet aria-busy={sessions.loading || undefined} className="overflow-clip">
          {/* «À régulariser»: past séances whose présence is not confirmed, whose
              evaluation or payments are missing — only when there is some */}
          {(!todoAll.data || todoCount > 0 || todoFilter) && (
            <SheetTabs
              label={t('member.quick')}
              value={todoFilter ? 'todo' : ''}
              onChange={(v) => patch({ todo: v ? '1' : '' })}
              options={[
                { value: '', label: t('session.quickAll'), count: known.all },
                { value: 'todo', label: t('session.todo'), count: known.todo },
              ]}
            />
          )}
          {!sessions.data ? (
            <JournalSkeleton />
          ) : list.length === 0 ? (
            <EmptyState
              icon={<IconCalendar className="h-6 w-6" />}
              title={t(filtering ? 'common.noResults' : 'session.noSessions')}
              action={
                filtering ? (
                  <Button variant="outline" onClick={clearFilters}>
                    {t('common.clearFilters')}
                  </Button>
                ) : editable ? (
                  // Outline: the header's «Nouvelle séance» stays the one filled action
                  <Button variant="outline" onClick={() => setCreating(true)}>
                    <IconPlus />
                    {t('session.newSession')}
                  </Button>
                ) : null
              }
            >
              {t(filtering ? 'common.noResultsHint' : 'session.noSessionsHint')}
            </EmptyState>
          ) : (
            <div className={cn('transition-opacity', refreshing && 'opacity-60')}>
              {ranked ? (
                <SessionList rows={list} ranked lang={i18n.language} t={t} branchList={branchList} />
              ) : (
                <>
                  {pinToday && (
                    <Period id="sessions-today" title={t('common.today')}>
                      <SessionList rows={todayRows} lang={i18n.language} t={t} branchList={branchList} />
                    </Period>
                  )}
                  {months.map(({ key, rows }) => (
                    <Period
                      key={key}
                      id={`month-${key}`}
                      title={fmtMonth(key, i18n.language)}
                      note={<Tally count={rows.length} rate={monthRate(rows)} t={t} />}
                    >
                      <SessionList rows={rows} lang={i18n.language} t={t} branchList={branchList} />
                    </Period>
                  ))}
                </>
              )}
            </div>
          )}
        </PageSheet>
      )}

      <Dialog
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title={t('session.filters')}
        size="lg"
        autoFocus={false}
        guard={false}
        footer={
          <div className="flex items-center gap-2">
            {filterCount > 0 && (
              <Button variant="ghost" onClick={clearSheet} className="me-auto">
                {t('common.clearFilters')}
              </Button>
            )}
            <Button onClick={() => setFiltersOpen(false)} className="ms-auto max-sm:flex-1">
              {sessions.data ? t('session.showCount', { count: list.length }) : t('common.done')}
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-4.5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>{t('session.dateRange')}</Label>
            <DateRangePicker
              block
              value={{ from, to }}
              onChange={({ from: f, to: tt }) => patch({ from: f, to: tt })}
              // The outline of the fields beside it, not a button's
              className="[&>button:first-child]:border-input [&>button:first-child]:shadow-none"
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t('session.leader')}</Label>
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
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t('session.nature')}</Label>
            <FilterSelect
              value={activityType}
              onChange={(v) => patch({ activity_type: v })}
              allLabel={t('session.allNatures')}
              ariaLabel={t('session.nature')}
              options={natureOptions}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t('session.kind')}</Label>
            <FilterSelect
              value={kindFilter}
              onChange={(v) => patch({ kind: v })}
              allLabel={t('session.allKinds')}
              ariaLabel={t('session.kind')}
              options={kindOptions}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>{t('member.sortBy')}</Label>
            <FilterSelect
              value={sort}
              onChange={setSort}
              ariaLabel={t('member.sortBy')}
              icon={<IconSort className="opacity-60" />}
              options={sortOptions}
            />
          </div>
        </div>
      </Dialog>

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
              <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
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
        <form id="session-create-form" onSubmit={create} className="space-y-6">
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
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl bg-field py-1.5 ps-4 pe-2 text-[0.8125rem]">
              <IconCheck className="size-4 shrink-0 text-success" />
              <span className="min-w-0 flex-1">
                {t('session.linkedToPlan', { date: fmtDate(linkedItem.date) })}
              </span>
              <Button
                size="sm"
                variant="ghost"
                className="text-primary"
                onClick={() => setForm((f) => ({ ...f, plan_item_id: '' }))}
              >
                {t('session.unlinkPlan')}
              </Button>
            </div>
          );
          // Still shown next to the line above when the قائد moved the date onto a day
          // carrying another بند — switching to it stays one tap away.
          const planDay = usesPlan && plannedThisDay && plannedThisDay.id !== linkedItem?.id && (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl bg-field py-1.5 ps-4 pe-2 text-[0.8125rem]">
              <IconCalendar className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="text-muted-foreground">{t('session.plannedThisDay')}</span>{' '}
                <bdi className="font-medium">{plannedThisDay.title}</bdi>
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
              <div className="space-y-1.5">
                <Label>{branchesLabel}</Label>
                {/* حصّة واحدة قد تجمع فرقتين: تُختار كل فرقة معنيّة، و تبقى واحدة
                    على الأقل. الأولى المختارة هي الرئيسية (الخطة و المطالب). */}
                <div className="flex flex-wrap gap-2" role="group" aria-label={branchesLabel}>
                  {sectionBranches.map((b) => {
                    const on = form.branch_ids.includes(b.id);
                    const primary = form.branch_ids[0] === b.id;
                    return (
                      <ChoiceChip key={b.id} on={on} onClick={() => toggleBranch(b.id)}>
                        <bdi>{branchName(b, i18n.language)}</bdi>
                        {primary && !isLeadersOnly && form.branch_ids.length > 1 && (
                          <span className="text-[0.8125rem] font-normal">{t('session.branchPrimary')}</span>
                        )}
                      </ChoiceChip>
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
              <div className="space-y-1.5">
                <Label>{t('session.groups')}</Label>
                <div className="space-y-2">
                  {groupedBranches.map((b) => (
                    <div key={b.id} className="flex flex-wrap items-center gap-2">
                      {groupedBranches.length > 1 && (
                        <span className="text-[0.8125rem] text-muted-foreground">{branchName(b, i18n.language)}</span>
                      )}
                      <div
                        className="flex flex-wrap gap-2"
                        role="group"
                        aria-label={`${t('session.groups')} — ${branchName(b, i18n.language)}`}
                      >
                        {b.groups.map((g) => {
                          const on = form.group_ids.includes(g.id);
                          return (
                            <ChoiceChip key={g.id} on={on} onClick={() => toggleGroup(g.id)}>
                              <bdi>{g.name}</bdi>
                              <span className="text-[0.8125rem] font-normal tabular-nums">{g.member_count}</span>
                            </ChoiceChip>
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
              <div className="space-y-1.5">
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
            <PickList
              label={t('session.visitedMembers')}
              people={visitableMembers}
              picked={form.member_ids}
              onToggle={toggleVisited}
              allPicked={allMembersPicked}
              onAll={() =>
                toggleAll(
                  'member_ids',
                  visitableMembers.map((m) => m.id),
                  allMembersPicked
                )
              }
              query={memberQuery}
              onQuery={setMemberQuery}
              placeholder={t('session.searchMember')}
              empty={t(memberQuery ? 'common.noResults' : 'member.noMembers')}
            />
          );

          // نشاط عام للفوج: عدد الحضور لكل فرقة بالتفصيل + عدد حضور القادة
          const groupCounts = isGroup && (
            <div className="space-y-1.5">
              <Label>{t('session.branchCounts')}</Label>
              <div className="divide-y divide-border rounded-xl bg-field px-4">
                {sectionBranches.map((b) => (
                  <div key={b.id} className="flex items-center justify-between gap-3 py-2">
                    <Label htmlFor={`s_count_${b.id}`} className="flex-1">
                      {branchName(b, i18n.language)}
                    </Label>
                    <Input
                      id={`s_count_${b.id}`}
                      type="number"
                      inputMode="numeric"
                      min="0"
                      placeholder="0"
                      className="w-24 text-center font-medium tabular-nums"
                      value={form.branch_counts[b.id] ?? ''}
                      onChange={(e) => setBranchCount(b.id, e.target.value)}
                    />
                  </div>
                ))}
                <div className="flex items-center justify-between gap-3 py-2">
                  <Label htmlFor="s_leaders_count" className="flex-1">
                    {t('session.leadersCount')}
                  </Label>
                  <Input
                    id="s_leaders_count"
                    type="number"
                    inputMode="numeric"
                    min="0"
                    placeholder="0"
                    className="w-24 text-center font-medium tabular-nums"
                    value={form.leaders_count}
                    onChange={(e) => setForm((f) => ({ ...f, leaders_count: e.target.value }))}
                  />
                </div>
              </div>
            </div>
          );

          const helpersPicker = !isGroup && (
            <PickList
              label={t(isVisit || isLeadersOnly ? 'session.visitParticipants' : 'session.helpers')}
              people={shownHelpers}
              picked={form.helper_ids}
              onToggle={toggleHelper}
              allPicked={allHelpersPicked}
              onAll={() =>
                toggleAll(
                  'helper_ids',
                  shownHelpers.map((l) => l.id),
                  allHelpersPicked
                )
              }
              query={helperQuery}
              onQuery={availableHelpers.length > 0 ? setHelperQuery : null}
              placeholder={t('session.searchLeader')}
              empty={t(availableHelpers.length === 0 ? 'session.noHelpersAvailable' : 'common.noResults')}
            />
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
                    <li key={name} className="inline-flex items-center rounded-xl bg-field ps-4 text-sm font-medium">
                      <bdi>{name}</bdi>
                      {/* The icon size keeps its 44px on a phone, as every other target */}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground"
                        onClick={() => removeGuest(name)}
                        aria-label={`${t('common.delete')} — ${name}`}
                      >
                        <IconX />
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
                // The room around the grid is for the focus ring of its outer cells
                wrapClassName="-m-1 max-h-56 overflow-y-auto p-1"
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
                <ol className="grid grid-cols-3 gap-2">
                  {steps.map((s, i) => (
                    <li key={s} aria-current={i === step ? 'step' : undefined} className="space-y-2">
                      <span
                        aria-hidden="true"
                        className={cn('block h-1 rounded-full transition-colors duration-200', i <= step ? 'bg-sun' : 'bg-foreground/10')}
                      />
                      <span className={cn('block text-[0.8125rem]', i === step ? 'font-semibold' : 'text-muted-foreground')}>{s}</span>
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
                    <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
                      {dateField}
                      {timeField}
                    </div>
                  </div>
                )}
                {step === 1 && (
                  <div className="space-y-4">
                    {/* The فرقة first: picking it fills the place and the قائد below */}
                    {branchesField}
                    {groupsField}
                    <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
                      {placeField}
                      {natureField}
                      {feeField}
                      {leaderField}
                    </div>
                    {prepField}
                  </div>
                )}
                {step === 2 && (
                  <div className="space-y-5">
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
