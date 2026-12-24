import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useNavigationType } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { usePerms } from '../auth';
import { useDebounced, useFetch, useLocalStorage, useUrlField, useUrlFilters } from '../hooks';
import { avatarName, birthdayWhen, branchName, fmtAmount, fmtDate, fmtPhone, memberName } from '../utils';
import { personMatches, personScore } from '../lib/nameSearch';
import DateRangePicker from '../components/DateRangePicker';
import ExportPdfButton from '../components/ExportPdfButton';
import FilterChips from '../components/FilterChips';
import FilterSelect from '../components/FilterSelect';
import MemberFormDialog from '../components/MemberForm';
import MemberBulkBar, { PickBox } from '../components/MemberBulkBar';
import {
  AttendanceStrip,
  RateValue,
  UnderlineTabs,
  CodeTag,
  callLabel,
  contactsOf,
  telHref,
  whoLabel,
} from '../components/MemberParts';
import SearchInput from '../components/SearchInput';
import SearchSelect from '../components/SearchSelect';
import {
  Avatar,
  Badge,
  Button,
  ChipRow,
  Dialog,
  EmptyState,
  ErrorState,
  FilterButton,
  HeaderAction,
  Input,
  Label,
  MetaParts,
  PageHeader,
  PageSheet,
  ROW_LINE,
  SegmentedControl,
  Sep,
  SheetTabs,
  Skeleton,
  Th,
  cn,
  IconAlert,
  IconCake,
  IconListChecks,
  IconSquareCheck,
  IconPencil,
  IconPhone,
  IconPin,
  IconPlus,
  IconSchool,
  IconSort,
  IconUsers,
} from '../components/ui';
import { RoleBadges } from '../components/GroupResponsibilities';
import { LastContactLine, useAbsenceThreshold } from '../components/Followup';

// Filters the server applies, named as the API names them: the page URL and the
// request share one vocabulary, and the PDF export takes the same query as is.
const SERVER_FILTERS = [
  'school',
  'residence',
  'residence_lebanon',
  'blood',
  'age_min',
  'age_max',
  'parent_phone',
  'joined_from',
  'joined_to',
  // ما ينقص الملفّ: 'any' (ما يعدّه الملفّ «بيانات ناقصة») أو حقل بعينه
  'missing',
  // '1' = للمتابعة: ثلاث غيابات متتالية أو أكثر
  'follow',
  // 'late' = اشتراك متأخر (G1), pour qui voit les cotisations
  'dues',
];
// Everything the page keeps in its URL — so «back» from a profile lands on the
// same فرقة, طليعة and search instead of the whole فوج.
const URL_KEYS = ['branch', 'group', 'status', 'q', ...SERVER_FILTERS];

// The fields a قائد goes looking for when completing files: the profile's own
// «بيانات ناقصة» list, then فصيلة الدم. Contact fields only for who may read them.
const MISSING_FIELDS = [
  { value: 'birth_date', key: 'member.birthDate' },
  { value: 'father_name', key: 'member.fatherName' },
  { value: 'school', key: 'member.school' },
  { value: 'parent_phone', key: 'member.parentPhone', contact: true },
  { value: 'residence', key: 'member.residence', contact: true },
  { value: 'blood', key: 'member.bloodType' },
  { value: 'photo', key: 'member.missingPhoto' },
  // Not a blank field: an active عنصر younger or older than his فرقة's range
  { value: 'age_range', key: 'member.missingAgeRange' },
];

const SCROLL_KEY = 'members.scroll';
// The visible عناصر (no قادة), in list order: the profile's ‹ n/total › walks them
const NAV_KEY = 'members.nav';

// The leaders endpoint has no age; the list sorts and shows one
const yearsSince = (d) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / 31557600000) : null);

/**
 * One line of the register. The whole row opens the profile; the name is the real
 * link (keyboard, screen readers, open-in-new-tab) and the phone and pencil keep
 * their own clicks. Columns appear with the card's width, not the viewport's.
 * `tell`: on a phone, the line also says the école, the quartier and the code.
 */
function RosterRow({ m, lang, t, whereMode, canModify, onEdit, onOpen, threshold = 3, showContact = false, tell = false, picking = false, picked = false, onPick }) {
  const isChef = m.kind === 'leader';
  const inactive = m.status !== 'active';
  const href = isChef ? `/leaders/${m.id}` : `/members/${m.id}`;
  const name = memberName(m);
  const a = m.attendance;
  const bday = birthdayWhen(m.birth_date);
  const absences = !isChef && !inactive && a?.absences >= threshold ? a.absences : 0;
  const contacts = contactsOf(m);
  const primary = contacts[0];
  const age = m.age != null ? t('common.age', { count: m.age }) : null;
  const branchLabel = isChef ? t('branch.leaders') : branchName(m, lang);
  // What tells two «Ali Ahmad» apart: école and quartier; for a قائد, their roles
  const details = isChef ? (m.roles || []).map((r) => r.title) : [m.school, m.address_abidjan];
  const late = m.dues_late?.late ? t('member.duesLateShort', { count: m.dues_late.months }) : null;
  // فرقة / طليعة: a column on wide cards, folded into the line under the name on phones
  const where = whereMode === 'branch' ? [branchLabel, m.group_name] : whereMode === 'group' ? [m.group_name] : [];

  return (
    <tr
      onClick={(e) => {
        if (e.target.closest('a, button, label') || window.getSelection()?.toString()) return;
        // While picking, the row ticks its box (a قائد's row has none); the name still opens the profile
        if (picking) {
          if (!isChef) onPick(m.id);
          return;
        }
        onOpen(href);
      }}
      className={cn(
        'group cursor-pointer transition-colors',
        picked ? 'bg-accent/70' : 'hover:bg-accent/40'
      )}
    >
      {picking && (
        <td className={cn(ROW_LINE, 'w-11 ps-4 pe-0 max-sm:before:hidden')}>
          {!isChef && <PickBox checked={picked} onChange={() => onPick(m.id)} label={t('promotion.selectOne', { name })} />}
        </td>
      )}
      {/* w-full + max-w-0: the name column takes what the others leave, and a long
          line truncates inside it instead of widening the whole table */}
      <td className={cn(ROW_LINE, 'h-16 w-full max-w-0 py-2 ps-4 pe-2 before:inset-s-17.5 @2xl:h-14.5 @2xl:ps-5 @2xl:before:inset-s-0')}>
        <div className="flex items-center gap-3">
          <Avatar
            photo={m.photo}
            name={avatarName(m)}
            className={cn('size-10.5 @2xl:size-9 @2xl:text-xs', inactive && 'opacity-60 grayscale')}
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {/* dir="auto": a Latin name in the Arabic UI keeps its own order. Its second line
                  still starts on the page's side, under the first */}
              <Link
                to={href}
                dir="auto"
                className={cn(
                  'focus-ring rounded-sm text-left text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] group-hover:text-primary @2xl:text-[0.9375rem] in-[[dir=rtl]]:text-right',
                  inactive && 'text-muted-foreground'
                )}
              >
                {name}
              </Link>
              <CodeTag code={m.code} className="hidden @2xl:inline" />
              {bday && (
                <Badge variant="warning">
                  <IconCake className="h-3 w-3" />
                  {t(`birthday.${bday}`)}
                </Badge>
              )}
              {inactive && <Badge variant="secondary">{t('member.inactive')}</Badge>}
              {/* Cotisation en retard (G1) : un mois passé non réglé — le mois en cours
                  non encore payé, c'est tout le monde en début de mois */}
              {late && (
                <span
                  title={t('arrears.owedTitle', { amount: fmtAmount(m.dues_late.owed) })}
                  className="hidden whitespace-nowrap text-xs font-semibold text-warning @2xl:inline"
                >
                  {late}
                </span>
              )}
              {!isChef && <RoleBadges items={m.responsibilities} />}
            </div>
            {/* Phones: age and طليعة fold in here; wider cards give them columns. What is
                owed takes the place of the code, unless the line has to tell who it is */}
            <div className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground @2xl:hidden">
              <MetaParts parts={[age, ...where, ...(isChef || tell ? details : []), (tell || !late) && m.code]} />
              {late && (
                <span className="font-semibold whitespace-nowrap text-warning">
                  {(age || where.some(Boolean)) && <span className="font-normal text-muted-foreground"><Sep /></span>}
                  {late}
                </span>
              )}
            </div>
            {details.some(Boolean) && (
              <div className="mt-0.5 hidden truncate text-[0.8125rem] text-muted-foreground @2xl:block">
                <MetaParts parts={details} />
              </div>
            )}
            {/* «للمتابعة»: who last called the family, and when the next call is due (A2) */}
            {showContact && !isChef && <LastContactLine contact={m.last_contact} className="mt-0.5 block" />}
          </div>
          {/* Phones: the last activities, as small lights at the end of the line. Inside this
              cell, so that a row without any leaves its text the room */}
          {!isChef && a?.recent?.length > 0 && (
            <span className="flex shrink-0 flex-col items-end gap-1.5 @2xl:hidden">
              <AttendanceStrip recent={a.recent} />
              <span className="inline-flex items-center gap-2 text-xs leading-none">
                {absences > 0 && (
                  <span className="inline-flex items-center gap-1 font-semibold text-destructive">
                    <IconAlert className="size-3" />
                    <span aria-hidden="true" className="tabular-nums">{absences}</span>
                    <span className="sr-only">{t('member.consecutiveAbsences', { count: absences })}</span>
                  </span>
                )}
                {a.rate != null && <RateValue rate={a.rate} />}
              </span>
            </span>
          )}
        </div>
      </td>

      <td className={cn(ROW_LINE, 'hidden whitespace-nowrap px-3 text-sm tabular-nums @2xl:table-cell')}>
        {m.age ?? <span className="text-muted-foreground">—</span>}
      </td>

      {whereMode !== 'none' && (
        <td className={cn(ROW_LINE, 'hidden px-3 text-sm @2xl:table-cell')}>
          {where.filter(Boolean).length ? (
            // An Arabic name on the French page still starts under the column's title
            <div className="min-w-0 text-left leading-tight in-[[dir=rtl]]:text-right">
              <bdi className="block whitespace-nowrap">{where[0] || where[1]}</bdi>
              {whereMode === 'branch' && where[1] && (
                <bdi className="mt-0.5 block whitespace-nowrap text-xs text-muted-foreground">{where[1]}</bdi>
              )}
            </div>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </td>
      )}

      <td className={cn(ROW_LINE, 'hidden px-3 @2xl:table-cell')}>
        {isChef ? null : (
          <div className="flex flex-row-reverse items-center justify-end gap-2.5">
            <span className="inline-flex items-center gap-1">
              {/* Three absences in a row: the trailing rings already show it, the
                  mark makes it findable at a glance — a sentence on every such
                  row turned a فرقة at the start of the year into a wall of red */}
              {absences > 0 && (
                <span title={t('member.consecutiveAbsences', { count: absences })} className="text-destructive">
                  <IconAlert className="h-3.5 w-3.5" />
                  <span className="sr-only">{t('member.consecutiveAbsences', { count: absences })}</span>
                </span>
              )}
              <RateValue rate={a?.rate} className="text-sm" />
            </span>
            <AttendanceStrip recent={a?.recent} />
          </div>
        )}
      </td>

      <td className={cn(ROW_LINE, 'hidden px-3 @4xl:table-cell')}>
        {contacts.length ? (
          // The label column keeps a floor width: a قائد's number has no «الأب / الأم» in
          // front of it, and still lines up with the numbers in the rows around it
          <dl className="grid grid-cols-[minmax(2.75rem,auto)_1fr] items-baseline gap-x-2 gap-y-0.5 whitespace-nowrap">
            {contacts.slice(0, 2).map((c) => (
              <div key={c.who} className="contents">
                <dt className="text-xs text-muted-foreground">{isChef ? '' : whoLabel(t, c.who)}</dt>
                <dd>
                  <a
                    href={telHref(c.numbers[0])}
                    dir="ltr"
                    aria-label={callLabel(t, c.who, name)}
                    className="focus-ring rounded-sm text-sm tabular-nums hover:text-primary hover:underline"
                  >
                    {fmtPhone(c.numbers[0])}
                  </a>
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>

      {/* Tap to call — the first number a قائد would try. Gone once the card is
          wide enough to list the numbers themselves. */}
      <td className={cn(ROW_LINE, 'pe-2 before:inset-e-4 @2xl:pe-1 @2xl:before:inset-e-0 @4xl:hidden')}>
        {primary && (
          <a
            href={telHref(primary.numbers[0])}
            aria-label={callLabel(t, primary.who, name)}
            title={
              isChef
                ? fmtPhone(primary.numbers[0])
                : `${whoLabel(t, primary.who)} · ${fmtPhone(primary.numbers[0])}`
            }
            className="focus-ring flex h-11 w-11 items-center justify-center rounded-lg text-primary transition-colors hover:bg-accent @2xl:h-9 @2xl:w-9"
          >
            <IconPhone />
          </a>
        )}
      </td>

      {canModify && (
        <td className={cn(ROW_LINE, 'hidden pe-3 @2xl:table-cell')}>
          {!isChef && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onEdit(m)}
              aria-label={`${t('common.edit')} — ${name}`}
              title={t('common.edit')}
              className="text-muted-foreground hover:text-accent-foreground"
            >
              <IconPencil />
            </Button>
          )}
        </td>
      )}
    </tr>
  );
}

function RosterSkeleton() {
  return (
    <div aria-hidden="true" className="divide-y divide-border">
      {Array.from({ length: 9 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3">
          <Skeleton className="size-10.5 rounded-full @2xl:size-9" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-1/4" />
          </div>
          <Skeleton className="h-3 w-20" />
        </div>
      ))}
    </div>
  );
}

export default function Members() {
  const { t, i18n } = useTranslation();
  const threshold = useAbsenceThreshold();
  const lang = i18n.language;
  const navigate = useNavigate();
  const navType = useNavigationType();
  // View-only accounts get the list without any add/edit affordance
  const { has } = usePerms();
  const canCreate = has('members.create');
  // Fiches à compléter: the family fills what the file lacks, through a link sent by WhatsApp
  const canForms = has('members.edit') && has('members.contact');
  const canModify = has('members.edit');
  const canContact = has('members.contact');
  // Les chefs s'affichent dans la liste comme une branche à part entière
  const canSeeLeaders = has('leaders.read');
  // Bulk actions (bug 31): the «Sélectionner» toggle is for who may change عناصر
  const canArchive = has('members.delete');
  const canPurge = has('members.purge');
  const canSelect = canModify || canArchive;
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState(() => new Set());

  const [sp, patch] = useUrlFilters();
  const param = (k) => sp.get(k) || '';

  const branch = param('branch'); // '' | فرقة id | 'leaders'
  const group = param('group'); // '' | طليعة id | 'none'
  const status = param('status'); // '' = فعّال | 'inactive' | 'all'
  const [q, setQ] = useUrlField(sp, patch, 'q');
  const [ageMin, setAgeMin] = useUrlField(sp, patch, 'age_min');
  const [ageMax, setAgeMax] = useUrlField(sp, patch, 'age_max');
  const [parentPhone, setParentPhone] = useUrlField(sp, patch, 'parent_phone');
  const f = {
    ...Object.fromEntries(SERVER_FILTERS.map((k) => [k, param(k)])),
    age_min: ageMin,
    age_max: ageMax,
    parent_phone: parentPhone,
  };
  const missingOptions = [
    { value: 'any', label: t('member.missingAny') },
    ...MISSING_FIELDS.filter((o) => !o.contact || canContact).map((o) => ({ value: o.value, label: t(o.key) })),
  ];
  // A link carrying a field this account may not read would filter nothing on the
  // server while its chip claimed otherwise: it is dropped here as well
  if (!missingOptions.some((o) => o.value === f.missing)) f.missing = '';
  if (f.follow !== '1') f.follow = '';
  if (f.dues !== 'late' || !has('members.dues.read')) f.dues = '';
  // Sorting is a preference, not a filter: it survives from one visit to the next
  // (and the dashboard presets it before sending a قائد here)
  const [sort, setSort] = useLocalStorage('members.sort', 'name');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [formFor, setFormFor] = useState(null); // null | 'new' | member

  const apiParams = new URLSearchParams();
  for (const k of SERVER_FILTERS) if (f[k].trim()) apiParams.set(k, f[k].trim());
  if (q.trim()) apiParams.set('q', q.trim());
  if (sort && sort !== 'name') apiParams.set('sort', sort);
  // فرقة, طليعة and status are cut on this side: one request fills every tab count
  const apiQuery = useDebounced(apiParams.toString(), 250);
  const members = useFetch(`/members?${apiQuery}`);
  const leaders = useFetch('/leaders', { skip: !canSeeLeaders });
  const branches = useFetch('/branches');
  // Distinct مدارس / أماكن سكن actually in the base — the filters only offer real values
  const filterValues = useFetch('/members/filters');

  const branchList = branches.data || [];
  const schools = filterValues.data?.schools || [];
  const residences = filterValues.data?.residences || [];
  const residencesLebanon = filterValues.data?.residencesLebanon || [];
  const bloodTypes = filterValues.data?.bloodTypes || [];

  // A stale or foreign id in the URL falls back to «all» rather than an empty page
  const currentBranch =
    branch === 'leaders'
      ? canSeeLeaders
        ? 'leaders'
        : ''
      : branch && branchList.length && !branchList.some((b) => String(b.id) === branch)
        ? ''
        : branch;
  const branchObj = branchList.find((b) => String(b.id) === currentBranch);
  const groups = branchObj?.groups || [];
  const currentGroup = groups.length ? group : '';

  const statusOk = (m) =>
    status === 'all' ? true : status === 'inactive' ? m.status !== 'active' : m.status === 'active';
  const groupOk = (m) =>
    !currentGroup || (currentGroup === 'none' ? m.group_id == null : String(m.group_id) === currentGroup);

  // What the collapsed panel hides — the button has to say it, or a filtered list
  // looks like a bug to whoever opens the page next
  const advancedCount = [
    f.school,
    f.residence,
    f.residence_lebanon,
    f.blood,
    f.age_min || f.age_max,
    f.parent_phone.trim(),
    f.joined_from || f.joined_to,
    f.missing,
    f.follow,
    f.dues,
  ].filter(Boolean).length;
  // «À relancer» and «En retard» are tabs of the sheet: the one that is on is already said there
  const quick = f.follow ? 'follow' : f.dues && has('members.dues.read') ? 'late' : '';
  const filterCount = advancedCount + (status ? 1 : 0) - (quick ? 1 : 0);

  // The last answer that held every عنصر, whatever is on screen now. `answered`: the request
  // the list on screen answers — the address may already ask for another one
  const everyone = useRef(null);
  const answered = useRef({});
  if (members.data !== answered.current.data) answered.current = { data: members.data, query: apiQuery };
  const holdsEveryone = [...new URLSearchParams(answered.current.query).keys()].every((k) => k === 'sort');
  if (members.data && holdsEveryone) everyone.current = members.data;
  // A file added, moved or archived from a narrowed list: that answer no longer counts right
  function rosterChanged() {
    if (!holdsEveryone) everyone.current = null;
  }

  const allMembers = members.data || [];
  const inStatus = allMembers.filter(statusOk);

  // Les chefs rejoignent la liste comme une branche à part : même recherche, même
  // statut. Les filtres avancés décrivent des champs de membre — dès qu'un est
  // actif, les chefs sortent.
  const needle = useDebounced(q, 250).trim().toLowerCase();
  const chefRows =
    canSeeLeaders && !advancedCount
      ? (leaders.data || [])
          .filter(statusOk)
          .filter(
            (l) =>
              !needle ||
              personMatches(needle, l) ||
              (l.phone || '').includes(needle)
          )
          .map((l) => ({ ...l, kind: 'leader', age: yearsSince(l.birth_date) }))
      : [];

  const perBranch = new Map();
  for (const m of inStatus) perBranch.set(String(m.branch_id), (perBranch.get(String(m.branch_id)) || 0) + 1);
  // Ready once every source has answered (or failed): عناصر landing before the
  // فرق would show a فرقة tab empty for a moment — and restore the scroll against
  // that short page
  const loaded =
    !!members.data &&
    !!(branches.data || branches.error) &&
    (!canSeeLeaders || !!(leaders.data || leaders.error));
  const tabs = [
    { id: '', label: t('member.tabAll'), count: loaded ? inStatus.length + chefRows.length : null },
    ...branchList.map((b) => ({
      id: String(b.id),
      label: branchName(b, lang),
      count: loaded ? perBranch.get(String(b.id)) || 0 : null,
      empty: !b.member_count,
    })),
    ...(canSeeLeaders ? [{ id: 'leaders', label: t('branch.leaders'), count: loaded ? chefRows.length : null }] : []),
  ];
  // A فرقة without members waits in the filters' sheet, unless it is the one on screen
  const rowTabs = tabs.filter((x) => !x.empty || x.count > 0 || x.id === currentBranch);

  const inBranch = branchObj ? inStatus.filter((m) => String(m.branch_id) === currentBranch) : [];
  const unassigned = inBranch.filter((m) => m.group_id == null).length;
  const patrols = groups.length
    ? [
        { id: '', label: t('member.tabAll'), count: inBranch.length },
        ...groups.map((g) => ({
          id: String(g.id),
          label: g.name,
          count: inBranch.filter((m) => String(m.group_id) === String(g.id)).length,
        })),
        // «بلا طليعة» is the first thing a قائد looks for while distributing a فرقة
        ...(unassigned || currentGroup === 'none'
          ? [{ id: 'none', label: t('member.noGroup'), count: unassigned }]
          : []),
      ]
    : null;

  let list;
  if (currentBranch === 'leaders') list = chefRows;
  else if (currentBranch) list = inBranch.filter(groupOk);
  else {
    list = [...inStatus, ...chefRows];
    // Le serveur trie les membres ; la fusion ré-trie pour intercaler les chefs —
    // par nom de famille, comme le serveur, sinon l'onglet «Tous» et celui d'une
    // فرقة rangeraient les mêmes personnes dans deux ordres différents
    if (chefRows.length && inStatus.length) {
      const family = (m) => `${m.last_name || ''} ${m.first_name || ''}`;
      if (sort === 'age_desc') list.sort((a, b) => (b.age ?? -1) - (a.age ?? -1));
      else if (sort === 'age_asc') list.sort((a, b) => (a.age ?? 999) - (b.age ?? 999));
      // A search sorted by name comes back by relevance (the exact name first): the
      // same score here, or one matching قائد sent the best match down the alphabet
      else if ((sort === 'name' || !sort) && needle)
        list.sort((a, b) => personScore(needle, b) - personScore(needle, a) || family(a).localeCompare(family(b)));
      else if (sort === 'name' || !sort) list.sort((a, b) => family(a).localeCompare(family(b)));
    }
  }

  // Inactive ones the default view leaves out, in the same فرقة / طليعة
  const hiddenInactive = status
    ? 0
    : allMembers.filter(
        (m) =>
          m.status !== 'active' &&
          (!currentBranch || (currentBranch !== 'leaders' && String(m.branch_id) === currentBranch && groupOk(m)))
      ).length;

  // The roster in one line: how many, how present, how many slipping away
  const kids = list.filter((m) => m.kind !== 'leader');
  const chefCount = list.length - kids.length;
  const presentSum = kids.reduce((s, m) => s + (m.attendance?.present || 0), 0);
  const markedSum = kids.reduce((s, m) => s + (m.attendance?.total || 0), 0);
  const rosterRate = markedSum ? Math.round((100 * presentSum) / markedSum) : null;
  const toFollow = (m) => m.status === 'active' && m.attendance?.absences >= threshold;

  // The profile walks the same عناصر, in the same order, as this list shows
  const kidIds = kids.map((m) => m.id).join(',');
  useEffect(() => {
    if (!loaded) return;
    try {
      sessionStorage.setItem(NAV_KEY, kidIds);
    } catch {
      /* private mode — the profile simply has no ‹ › */
    }
  }, [loaded, kidIds]);

  // A selection belongs to the list it was made in: another فرقة, طليعة, filter or
  // search clears it, so nothing hidden is archived or moved from out of sight
  const listKey = `${apiQuery}|${currentBranch}|${currentGroup}|${status}`;
  useEffect(() => setPicked(new Set()), [listKey]);
  const pickedMembers = selecting ? kids.filter((m) => picked.has(m.id)) : [];
  const allPicked = kids.length > 0 && pickedMembers.length === kids.length;
  function togglePick(id) {
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function stopSelecting() {
    setSelecting(false);
    setPicked(new Set());
  }
  function afterBulk() {
    setPicked(new Set());
    rosterChanged();
    members.reload({ quiet: true });
  }

  const scopeTitle =
    currentBranch === 'leaders'
      ? t('branch.leaders')
      : branchObj
        ? [
            branchName(branchObj, lang),
            currentGroup &&
              (currentGroup === 'none'
                ? t('member.noGroup')
                : groups.find((g) => String(g.id) === currentGroup)?.name),
          ]
            .filter(Boolean)
            .join(' · ')
        : t('member.allBranches');
  // Which «where» column the register needs: فرقة + طليعة across the فوج, the
  // طليعة inside a split فرقة, nothing inside one that is not split
  const whereMode = currentBranch === 'leaders' ? 'none' : !currentBranch ? 'branch' : groups.length ? 'group' : 'none';

  // The typed fields are reset directly too: within their 250ms the URL may not
  // hold what is in the box yet, and clearing an unchanged URL would not reach them
  const clearTyped = (keys) => {
    if (keys.includes('q')) setQ('');
    if (keys.includes('age_min')) setAgeMin('');
    if (keys.includes('age_max')) setAgeMax('');
    if (keys.includes('parent_phone')) setParentPhone('');
    patch(Object.fromEntries(keys.map((k) => [k, ''])));
  };
  const clearAll = () => clearTyped(URL_KEYS.filter((k) => k !== 'branch'));
  const clearAdvanced = () => clearTyped([...SERVER_FILTERS, 'status']);

  // Every active filter as a removable chip — the value is what the قائد picked.
  // `isolate`: a Latin value (O+, a school, a number) keeps its own direction in
  // the Arabic chip; ranges stay in the line's flow so they read low-to-high.
  const range = (a, b) => (a && b ? `${a} – ${b}` : a ? `≥ ${a}` : `≤ ${b}`);
  const chips = [
    status && {
      key: 'status',
      label: t('member.status'),
      value: t(status === 'inactive' ? 'member.inactive' : 'member.statusAll'),
      clear: () => patch({ status: '' }),
    },
    f.dues && quick !== 'late' && {
      key: 'dues',
      label: t('dues.title'),
      value: t('arrears.lateOnly'),
      clear: () => patch({ dues: '' }),
    },
    f.missing && {
      key: 'missing',
      label: t('member.missingFilter'),
      value: missingOptions.find((o) => o.value === f.missing)?.label,
      clear: () => patch({ missing: '' }),
    },
    (f.age_min || f.age_max) && {
      key: 'age',
      label: t('member.ageRange'),
      value: range(f.age_min, f.age_max),
      clear: () => clearTyped(['age_min', 'age_max']),
    },
    f.blood && { key: 'blood', label: t('member.bloodType'), value: f.blood, isolate: true, clear: () => patch({ blood: '' }) },
    f.school && { key: 'school', label: t('member.school'), value: f.school, isolate: true, clear: () => patch({ school: '' }) },
    f.residence && {
      key: 'residence',
      label: t('member.residence'),
      value: f.residence,
      isolate: true,
      clear: () => patch({ residence: '' }),
    },
    f.residence_lebanon && {
      key: 'residence_lebanon',
      label: t('member.addressLebanon'),
      value: f.residence_lebanon,
      isolate: true,
      clear: () => patch({ residence_lebanon: '' }),
    },
    f.parent_phone.trim() && {
      key: 'parent_phone',
      label: t('member.parentPhone'),
      value: f.parent_phone,
      isolate: true,
      clear: () => clearTyped(['parent_phone']),
    },
    (f.joined_from || f.joined_to) && {
      key: 'joined',
      label: t('member.joinDate'),
      value: range(fmtDate(f.joined_from), fmtDate(f.joined_to)),
      clear: () => patch({ joined_from: '', joined_to: '' }),
    },
  ].filter(Boolean);

  // «Back» from a profile returns to the same row, not to the top of 200 names.
  // The position is tracked while scrolling: by the time the list unmounts, the
  // profile has already replaced it and the page may have clamped its height.
  const lastY = useRef(0);
  useEffect(() => {
    const onScroll = () => (lastY.current = window.scrollY);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      try {
        sessionStorage.setItem(SCROLL_KEY, String(lastY.current));
      } catch {
        /* private mode — the list simply opens at the top */
      }
    };
  }, []);
  const restored = useRef(false);
  useLayoutEffect(() => {
    if (restored.current || !loaded) return;
    restored.current = true;
    if (navType !== 'POP') return;
    let y = 0;
    try {
      y = Number(sessionStorage.getItem(SCROLL_KEY)) || 0;
    } catch {
      /* ignore */
    }
    if (y) window.scrollTo({ top: y, behavior: 'instant' });
  }, [loaded, navType]);

  // Export: the same list as on screen — فرقة as the sheet's id, the rest as query
  const exportQuery = new URLSearchParams(apiParams);
  if (status !== 'all') exportQuery.set('status', status === 'inactive' ? 'inactive' : 'active');
  if (currentGroup) exportQuery.set('group', currentGroup);

  function afterSave() {
    setFormFor(null);
    rosterChanged();
    members.reload({ quiet: true });
    // A new مدرسة / مكان سكن must show up in the filters right away
    filterValues.reload({ quiet: true });
  }

  // The three questions asked of this list, in one tap. «À relancer» and «En retard» are cut
  // by the server: their counts come from the last answer that held everyone, and are left
  // out while a search or another filter narrows the list
  let known = {};
  if (loaded && everyone.current && !needle && !q.trim() && advancedCount === (quick ? 1 : 0)) {
    const here = everyone.current.filter((m) => statusOk(m) && (!currentBranch || (String(m.branch_id) === currentBranch && groupOk(m))));
    known = {
      all: here.length + (canSeeLeaders && ['', 'leaders'].includes(currentBranch) ? (leaders.data || []).filter(statusOk).length : 0),
      follow: here.filter(toFollow).length,
      late: here.filter((m) => m.dues_late?.late).length,
    };
  }
  const quickTabs = [
    { value: '', label: t('member.tabAll'), count: known.all },
    { value: 'follow', label: t('member.quickFollow'), count: known.follow, title: t('member.followHint', { count: threshold }) },
    ...(has('members.dues.read') ? [{ value: 'late', label: t('member.quickLate'), count: known.late }] : []),
  ];

  // On a phone the line leaves out the école, the quartier and the code — but not when they
  // are what is looked for, nor on two children of the same name
  const telling = !!needle || ['school', 'residence'].includes(sort) || !!f.school || !!f.residence;
  const nameCount = new Map();
  for (const m of kids) nameCount.set(memberName(m), (nameCount.get(memberName(m)) || 0) + 1);

  const searching = !!(q.trim() || advancedCount || status);
  const refreshing = members.loading && !!members.data;

  const summary =
    loaded && list.length > 0 ? (
      <>
        {[
          kids.length > 0 && t('member.rosterCount', { count: kids.length }),
          chefCount > 0 && t('member.rosterLeaders', { count: chefCount }),
        ]
          .filter(Boolean)
          .join(t('member.listSep'))}
        {rosterRate !== null && (
          <>
            <Sep />
            <span className="whitespace-nowrap">
              {t('member.attendance')} <RateValue rate={rosterRate} />
            </span>
          </>
        )}
      </>
    ) : (
      '\u00a0'
    );

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <PageHeader title={t('member.title')} description={summary} beside>
        {currentBranch === 'leaders' ? (
          <ExportPdfButton kind="leaders-list" id={0} compact />
        ) : (
          <ExportPdfButton kind="members-list" id={branchObj ? branchObj.id : 0} query={exportQuery.toString()} compact />
        )}
        {canForms && (
          <HeaderAction icon={<IconListChecks />} label={t('memberForms.title')} onClick={() => navigate('/members/forms')} />
        )}
        {canCreate && (
          <HeaderAction variant="default" icon={<IconPlus strokeWidth={2.25} />} label={t('member.addMember')} onClick={() => setFormFor('new')} />
        )}
      </PageHeader>

      <div className="flex items-center gap-2">
        <SearchInput value={q} onChange={setQ} placeholder={t('member.searchAny')} className="min-w-0" />
        <FilterButton count={filterCount} label={t('member.moreFilters')} onClick={() => setFiltersOpen(true)} />
        <FilterSelect
          value={sort}
          onChange={setSort}
          ariaLabel={t('member.sortBy')}
          className="hidden w-auto min-w-52 rounded-xl sm:flex sm:h-10.5"
          icon={<IconSort className="opacity-60" />}
          options={[
            { value: 'name', label: t('member.sortName') },
            { value: 'age_desc', label: t('member.sortAgeDesc') },
            { value: 'age_asc', label: t('member.sortAgeAsc') },
            { value: 'attendance', label: t('member.sortAttendance') },
            ...(schools.length ? [{ value: 'school', label: t('member.sortSchool') }] : []),
            ...(residences.length ? [{ value: 'residence', label: t('member.sortResidence') }] : []),
          ]}
        />
      </div>

      {/* The فرق: chips under the thumb on a phone, tabs along the page on a wide screen */}
      <ChipRow
        className="sm:hidden"
        label={t('member.branch')}
        value={currentBranch}
        onChange={(id) => patch({ branch: id, group: '' })}
        options={rowTabs.map(({ id, label, count }) => ({ value: id, label, count }))}
      />
      <UnderlineTabs
        // A dozen of them stand closer together, to hold in the width of the page
        className={cn('max-sm:hidden', rowTabs.length > 8 && 'gap-0 [&>button]:px-2')}
        items={rowTabs}
        value={currentBranch}
        onChange={(id) => patch({ branch: id, group: '' })}
        label={t('member.branch')}
        idPrefix="members-tab"
        panelId="members-panel"
        sticky={false}
      />
      {patrols && (
        <ChipRow
          label={t('member.groups')}
          value={currentGroup}
          onChange={(id) => patch({ group: id })}
          options={patrols.map(({ id, label, count }) => ({ value: id, label, count }))}
        />
      )}
      <FilterChips chips={chips} onClearAll={clearAdvanced} />

      {members.error ? (
        <ErrorState message={t('error.loadFailed')} onRetry={members.reload} retryLabel={t('error.retry')} />
      ) : (
        <PageSheet
          id="members-panel"
          role="tabpanel"
          aria-label={scopeTitle}
          aria-busy={members.loading || undefined}
          // relative: the sr-only labels inside are absolutely positioned, and
          // must be clipped here rather than stretch the page
          className="@container relative overflow-hidden"
        >
          <h2 className="sr-only">{scopeTitle}</h2>
          <SheetTabs
            label={t('member.quick')}
            options={quickTabs}
            value={quick}
            onChange={(v) => patch({ follow: v === 'follow' ? '1' : '', dues: v === 'late' ? 'late' : '' })}
            // «tout»: every عنصر the list shows, never its قادة
            lead={
              selecting &&
              kids.length > 1 && (
                <PickBox
                  checked={allPicked}
                  indeterminate={pickedMembers.length > 0 && !allPicked}
                  onChange={() => setPicked(allPicked ? new Set() : new Set(kids.map((m) => m.id)))}
                  label={t('promotion.selectAll', { count: kids.length })}
                />
              )
            }
          >
            {canSelect && loaded && kids.length > 0 && (
              <Button
                variant={selecting ? 'secondary' : 'ghost'}
                size="sm"
                aria-pressed={selecting}
                onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
                aria-label={selecting ? undefined : t('member.bulkSelect')}
                title={selecting ? undefined : t('member.bulkSelect')}
                className={cn('-me-2 shrink-0 text-muted-foreground', !selecting && 'max-sm:w-11 max-sm:px-0')}
              >
                {selecting ? (
                  t('common.done')
                ) : (
                  <>
                    <IconSquareCheck className="sm:hidden" />
                    <span className="max-sm:sr-only">{t('member.bulkSelect')}</span>
                  </>
                )}
              </Button>
            )}
          </SheetTabs>

          {!loaded ? (
            <RosterSkeleton />
          ) : list.length === 0 ? (
            searching ? (
              <EmptyState
                icon={<IconUsers className="h-6 w-6" />}
                title={t('common.noResults')}
                action={
                  <Button variant="outline" onClick={clearAll}>
                    {t('common.clearFilters')}
                  </Button>
                }
              >
                {t('common.noResultsHint')}
              </EmptyState>
            ) : (
              <EmptyState
                icon={<IconUsers className="h-6 w-6" />}
                title={branchObj ? t('member.emptyIn', { name: scopeTitle }) : t('member.noMembers')}
                action={
                  // Outline: the header's «عنصر جديد» stays the one filled action on screen
                  canCreate && currentBranch !== 'leaders' ? (
                    <Button variant="outline" onClick={() => setFormFor('new')}>
                      <IconPlus />
                      {t('member.addMember')}
                    </Button>
                  ) : null
                }
              >
                {/* «Register the first عنصر of the فوج» only when the فوج is empty */}
                {currentBranch ? null : t('member.noMembersHint')}
              </EmptyState>
            )
          ) : (
            <table className={cn('w-full text-sm transition-opacity', refreshing && 'opacity-60')}>
              <thead className="hidden border-y border-border bg-field/70 @2xl:table-header-group">
                <tr>
                  {selecting && (
                    <Th className="w-11 ps-4 pe-0">
                      <span className="sr-only">{t('member.bulkSelect')}</span>
                    </Th>
                  )}
                  <Th className="ps-5">{t('member.name')}</Th>
                  <Th>{t('member.age')}</Th>
                  {whereMode !== 'none' && <Th>{t(whereMode === 'branch' ? 'member.branch' : 'member.group')}</Th>}
                  <Th>{t('member.recentTitle')}</Th>
                  <Th className="hidden @4xl:table-cell">{t('member.phones')}</Th>
                  <Th className="@4xl:hidden">
                    <span className="sr-only">{t('member.call')}</span>
                  </Th>
                  {canModify && (
                    <Th className="pe-3">
                      <span className="sr-only">{t('common.actions')}</span>
                    </Th>
                  )}
                </tr>
              </thead>
              <tbody>
                {list.map((m) => (
                  // Un chef et un membre peuvent partager le même id numérique
                  <RosterRow
                    key={`${m.kind || 'member'}-${m.id}`}
                    m={m}
                    lang={lang}
                    t={t}
                    whereMode={whereMode}
                    canModify={canModify}
                    onEdit={setFormFor}
                    onOpen={navigate}
                    threshold={threshold}
                    showContact={!!f.follow}
                    tell={telling || nameCount.get(memberName(m)) > 1}
                    picking={selecting}
                    picked={selecting && m.kind !== 'leader' && picked.has(m.id)}
                    onPick={togglePick}
                  />
                ))}
              </tbody>
            </table>
          )}

          {loaded && hiddenInactive > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-x-2 border-t border-border px-4 py-2.5 text-sm text-muted-foreground">
              {t('member.inactiveHidden', { count: hiddenInactive })}
              <button
                type="button"
                onClick={() => patch({ status: 'all' })}
                className="focus-ring min-h-11 cursor-pointer rounded px-1 font-medium text-primary hover:underline sm:min-h-0"
              >
                {t('member.showInactive')}
              </button>
            </div>
          )}
        </PageSheet>
      )}

      <Dialog
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title={t('member.moreFilters')}
        size="lg"
        autoFocus={false}
        guard={false}
        footer={
          <div className="flex items-center gap-2">
            {filterCount > 0 && (
              <Button variant="ghost" onClick={clearAdvanced} className="me-auto">
                {t('common.clearFilters')}
              </Button>
            )}
            <Button onClick={() => setFiltersOpen(false)} className="ms-auto max-sm:flex-1">
              {loaded ? t('member.showCount', { count: list.length }) : t('common.done')}
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-4.5 sm:grid-cols-2">
          {/* On phones the sort moves in here, off the crowded toolbar */}
          <div className="space-y-1.5 sm:hidden">
            <Label>{t('member.sortBy')}</Label>
            <FilterSelect
              value={sort}
              onChange={setSort}
              ariaLabel={t('member.sortBy')}
              icon={<IconSort className="opacity-60" />}
              options={[
                { value: 'name', label: t('member.sortName') },
                { value: 'age_desc', label: t('member.sortAgeDesc') },
                { value: 'age_asc', label: t('member.sortAgeAsc') },
                { value: 'attendance', label: t('member.sortAttendance') },
                ...(schools.length ? [{ value: 'school', label: t('member.sortSchool') }] : []),
                ...(residences.length ? [{ value: 'residence', label: t('member.sortResidence') }] : []),
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t('member.branch')}</Label>
            <FilterSelect
              value={currentBranch}
              onChange={(id) => patch({ branch: id, group: '' })}
              allLabel={t('member.allBranches')}
              ariaLabel={t('member.branch')}
              options={tabs.slice(1).map(({ id, label, count }) => ({
                value: id,
                label: (
                  <>
                    <bdi>{label}</bdi>
                    <span className="ms-2 font-normal tabular-nums text-muted-foreground">{count}</span>
                  </>
                ),
              }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t('member.status')}</Label>
            {/* min-h-10: the height of the selects beside it in the grid */}
            <SegmentedControl
              label={t('member.status')}
              value={status || 'active'}
              onChange={(v) => patch({ status: v === 'active' ? '' : v })}
              className="flex w-full sm:min-h-10"
              options={[
                { value: 'active', label: t('member.active') },
                { value: 'inactive', label: t('member.inactive') },
                { value: 'all', label: t('member.statusAll') },
              ]}
            />
          </div>
          {/* The dashboard's follow-up as a list: the same three-in-a-row streak,
              so it can be cut by فرقة and exported as a calling sheet */}
          <div className="space-y-1.5">
            <Label>{t('member.attendance')}</Label>
            <SegmentedControl
              label={t('member.attendance')}
              value={f.follow ? 'follow' : 'all'}
              onChange={(v) => patch({ follow: v === 'follow' ? '1' : '' })}
              className="flex w-full sm:min-h-10"
              options={[
                { value: 'all', label: t('member.statusAll') },
                { value: 'follow', label: t('member.followOnly') },
              ]}
            />
            <p className="text-xs text-muted-foreground">{t('member.followHint', { count: threshold })}</p>
          </div>
          {/* G1 : qui a des mois de cotisation en retard */}
          {has('members.dues.read') && (
            <div className="space-y-1.5">
              <Label>{t('dues.title')}</Label>
              <SegmentedControl
                label={t('dues.title')}
                value={f.dues ? 'late' : 'all'}
                onChange={(v) => patch({ dues: v === 'late' ? 'late' : '' })}
                className="flex w-full sm:min-h-10"
                options={[
                  { value: 'all', label: t('member.statusAll') },
                  { value: 'late', label: t('arrears.lateOnly') },
                ]}
              />
            </div>
          )}
          {/* Files still to complete: what the profile counts as missing, field by field */}
          <div className="space-y-1.5">
            <Label>{t('member.missingFilter')}</Label>
            <FilterSelect
              value={f.missing}
              onChange={(v) => patch({ missing: v })}
              allLabel={t('member.missingNone')}
              ariaLabel={t('member.missingFilter')}
              options={missingOptions}
            />
          </div>
          {/* Age is a range, not a value: "les 12-14 ans" is the actual question */}
          <div className="space-y-1.5">
            <Label htmlFor="f_age_min">{t('member.ageRange')}</Label>
            <div className="flex items-center gap-2">
              <Input
                id="f_age_min"
                type="number"
                inputMode="numeric"
                min="0"
                max="99"
                placeholder={t('member.ageMin')}
                aria-label={`${t('member.ageRange')} — ${t('member.ageMin')}`}
                value={ageMin}
                onChange={(e) => setAgeMin(e.target.value)}
              />
              <span className="text-sm text-muted-foreground">–</span>
              <Input
                id="f_age_max"
                type="number"
                inputMode="numeric"
                min="0"
                max="99"
                placeholder={t('member.ageMax')}
                aria-label={`${t('member.ageRange')} — ${t('member.ageMax')}`}
                value={ageMax}
                onChange={(e) => setAgeMax(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>{t('member.bloodType')}</Label>
            <FilterSelect
              value={f.blood}
              onChange={(v) => patch({ blood: v })}
              allLabel={t('member.allBloodTypes')}
              ariaLabel={t('member.bloodType')}
              options={bloodTypes.map((bt) => ({ value: bt, label: bt }))}
            />
          </div>
          {/* Searchable: a فوج ends up with dozens of quartiers and schools */}
          {schools.length > 0 && (
            <div className="space-y-1.5">
              <Label>{t('member.school')}</Label>
              <SearchSelect
                value={f.school}
                onChange={(e) => patch({ school: e.target.value })}
                options={schools}
                clearLabel={t('member.allSchools')}
                placeholder={t('member.allSchools')}
                searchPlaceholder={t('common.search')}
                emptyLabel={t('member.noListValue')}
                ariaLabel={t('member.school')}
                icon={<IconSchool className="opacity-60" />}
              />
            </div>
          )}
          {residences.length > 0 && (
            <div className="space-y-1.5">
              <Label>{t('member.residence')}</Label>
              <SearchSelect
                value={f.residence}
                onChange={(e) => patch({ residence: e.target.value })}
                options={residences}
                clearLabel={t('member.allResidences')}
                placeholder={t('member.allResidences')}
                searchPlaceholder={t('common.search')}
                emptyLabel={t('member.noListValue')}
                ariaLabel={t('member.residence')}
                icon={<IconPin className="opacity-60" />}
              />
            </div>
          )}
          {residencesLebanon.length > 0 && (
            <div className="space-y-1.5">
              <Label>{t('member.addressLebanon')}</Label>
              <SearchSelect
                value={f.residence_lebanon}
                onChange={(e) => patch({ residence_lebanon: e.target.value })}
                options={residencesLebanon}
                clearLabel={t('member.allResidencesLebanon')}
                placeholder={t('member.allResidencesLebanon')}
                searchPlaceholder={t('common.search')}
                emptyLabel={t('member.noListValue')}
                ariaLabel={t('member.addressLebanon')}
                icon={<IconPin className="opacity-60" />}
              />
            </div>
          )}
          {/* The server ignores a phone filter from an account that may not read phones */}
          {canContact && (
            <div className="space-y-1.5">
              <Label htmlFor="f_phone">{t('member.parentPhone')}</Label>
              <Input
                id="f_phone"
                type="tel"
                inputMode="tel"
                // ltr once a number is typed; empty, the hint is a sentence in the page's language
                dir={parentPhone ? 'ltr' : undefined}
                placeholder={t('member.phoneFilterHint')}
                value={parentPhone}
                onChange={(e) => setParentPhone(e.target.value)}
              />
            </div>
          )}
          <div className="space-y-1.5">
            <Label>{t('member.joinedBetween')}</Label>
            <DateRangePicker
              block
              value={{ from: f.joined_from, to: f.joined_to }}
              onChange={({ from, to }) => patch({ joined_from: from, joined_to: to })}
            />
          </div>
        </div>
      </Dialog>

      {/* Outside the card: its overflow-hidden would hold a sticky bar in place */}
      {selecting && pickedMembers.length > 0 && (
        <MemberBulkBar
          members={pickedMembers}
          // One فرقة on screen, and the right to distribute it: its طلائع, or none
          branchId={branchObj && has('branches.groups') ? branchObj.id : null}
          groups={groups}
          canArchive={canArchive}
          canPurge={canPurge}
          canCopy={canContact}
          onClear={() => setPicked(new Set())}
          onDone={afterBulk}
        />
      )}

      <MemberFormDialog
        open={formFor !== null}
        member={formFor === 'new' ? null : formFor}
        // A registration from a فرقة tab lands in that فرقة (and طليعة)
        defaults={{
          ...(branchObj && { branch_id: branchObj.id }),
          ...(branchObj && currentGroup && currentGroup !== 'none' && { group_id: currentGroup }),
        }}
        onClose={() => setFormFor(null)}
        onSaved={afterSave}
      />
    </div>
  );
}
