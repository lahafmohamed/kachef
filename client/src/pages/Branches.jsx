import { displayError } from '../lib/errors';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { useAuth, usePerms } from '../auth';
import { useFetch, useLocalStorage, useMedia } from '../hooks';
import { useSection } from '../section';
import { toDate, toISO } from '../lib/date';
import { avatarName, branchName, fmtAmount, fmtDate, memberName } from '../utils';
import { personMatches } from '../lib/nameSearch';
import { OUT_CATEGORIES, byMonth, fmtMonth } from '../lib/treasury';
import { ageGroupFor, ageYear as localAgeYear, bornIn, isAgeGroup } from '../lib/ageGroups';
import SearchInput from '../components/SearchInput';
import ExportPdfButton from '../components/ExportPdfButton';
import PeriodReportButton from '../components/PeriodReport';
import NewBranchDialog from '../components/NewBranchDialog';
import TreasuryEntryDialog from '../components/TreasuryEntryDialog';
import { RateValue, UnderlineTabs } from '../components/MemberParts';
import {
  Avatar,
  Button,
  Card,
  DayMark,
  DetailSheet,
  Dialog,
  EmptyState,
  ErrorState,
  Figure,
  Figures,
  HeaderAction,
  ITEM_LINE,
  Input,
  Label,
  MetaParts,
  PageHeader,
  ProgressBar,
  ROW_LINE,
  Select,
  Sep,
  Skeleton,
  cn,
  useConfirm,
  useToast,
  IconArrow,
  IconAward,
  IconCalendar,
  IconCheck,
  IconChevronDown,
  IconClock,
  IconHandHeart,
  IconInbox,
  IconLink,
  IconPencil,
  IconPlus,
  IconReceipt,
  IconRefresh,
  IconTrash,
  IconUnlink,
  IconUserCheck,
  IconUsers,
  IconX,
} from '../components/ui';
import { BranchRequirementGrid } from '../components/MatalibCatalog';
import { BranchFollowup } from '../components/Followup';
import {
  LEAD_ROLES,
  LimitsDialog,
  ResponsibilitiesDialog,
  StaffingAlerts,
  respLabel,
} from '../components/GroupResponsibilities';

// The plan runs on the calendar year: كانون الثاني opens it, كانون الأول closes it
const PLAN_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

const TABS = ['plan', 'sessions', 'groups', 'matalib', 'followup', 'money'];

// ar-LB gives the Levantine month names (أيلول، تشرين...) the فوج actually uses
const monthName = (m, lng) =>
  new Intl.DateTimeFormat(lng === 'ar' ? 'ar-LB' : 'fr-FR', { month: 'long' }).format(
    new Date(2000, m - 1, 1)
  );

// "2026" + شهر 3 → "2026-03"
const monthKey = (year, month) => `${year}-${String(month).padStart(2, '0')}`;

// The month a year opens on: the one the قائد is living in, or كانون الثاني for a year
// to prepare (or to read back)
const openingMonth = (year) => {
  const now = new Date();
  return !year || String(year) === String(now.getFullYear()) ? now.getMonth() + 1 : 1;
};

/** كل أيام الشهر، من الأول إلى الآخر. */
function daysOf(key) {
  const [y, m] = key.split('-').map(Number);
  const out = [];
  for (const d = new Date(y, m - 1, 1); d.getMonth() === m - 1; d.setDate(d.getDate() + 1))
    out.push(toISO(d));
  return out;
}

// كل سبوت الشهر — the plan's default rows: normally every سبت carries a نشاط
const saturdaysOf = (key) => daysOf(key).filter((d) => toDate(d).getDay() === 6);

/** صفوف الشهر للتحرير: كل سبت و لو فارغًا، و الأيام المحفوظة معها، مرتّبة بالتاريخ. */
function monthRows(items, key) {
  const byDate = new Map(
    items
      .filter((i) => i.date.startsWith(key))
      .map((i) => [i.date, { ...i, extra: toDate(i.date).getDay() !== 6 }])
  );
  for (const d of saturdaysOf(key))
    if (!byDate.has(d)) byDate.set(d, { id: null, date: d, title: '', session: null, extra: false });
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// Same rule as the server: trimmed, case-folded
const titleKey = (v) => String(v || '').trim().toLowerCase();

// بند تغيّر منذ اعتماد الخطة — يُحسب من المسودّة، فيظهر قبل الحفظ
const differsFromBase = (row) =>
  !!row.base && (row.date !== row.base.date || titleKey(row.title) !== titleKey(row.base.title));

// A branch plan item carries its نشاط; an overview item only says whether it has one
const isDone = (i) => !!(i.session || i.done);

/** المبرمج و المنجز في كل شهر من سنة الخطة — ما يُرسم على شريط الأشهر. */
function monthStats(items, year) {
  return PLAN_MONTHS.map((m) => {
    const key = monthKey(year, m);
    const planned = items.filter((i) => i.date.startsWith(key) && String(i.title || '').trim());
    const marks = planned.map(isDone);
    return { month: m, key, planned: marks.length, done: marks.filter(Boolean).length, marks };
  });
}

// "sam. 06/09" — weekday and day, latin digits in both locales
const dayLabelFormats = {};
function fmtDay(iso, lng) {
  const locale = lng === 'ar' ? 'ar-u-nu-latn' : 'fr-FR';
  const f = (dayLabelFormats[locale] ??= new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
  }));
  return f.format(toDate(iso)).replace(/[‎‏؜]/g, '');
}

// "05/09" — day first, as on the paper plan
const fmtDayMonth = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function agesLabel(b, t) {
  if (b.all_ages) return t('branch.allAges');
  return b.max_age ? `${b.min_age}–${b.max_age} ${t('branch.years')}` : `${b.min_age}+`;
}

/* ============================================================
   Shared pieces
   ============================================================ */

// A light per activity: lit once it took place. A hollow ring reads as «not yet» without
// colour, in greyscale too.
const LIT = 'bg-primary';
const UNLIT = 'ring-[1.75px] ring-inset ring-input';

/**
 * The twelve months of the plan's year. `lights`: one per نشاط of the month, in the order of
 * its days, so the year reads at a glance; without it (many فرق together, or a month too full)
 * the count stands in. One tap opens a month.
 */
function MonthStrip({ stats, value, onChange, lights = false }) {
  const { t, i18n } = useTranslation();
  const todayKey = toISO(new Date()).slice(0, 7);
  return (
    <div role="group" aria-label={t('common.month')} className="grid grid-cols-4 gap-1 @xl:grid-cols-6 @4xl:grid-cols-12">
      {stats.map((s) => {
        const on = s.month === value;
        const drawn = lights && s.planned > 0 && s.planned <= 7;
        return (
          <button
            key={s.month}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(s.month)}
            className={cn(
              'focus-ring flex min-h-14 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl px-1 transition-colors',
              on ? 'bg-foreground text-background' : 'hover:bg-accent/60'
            )}
          >
            <span className="relative whitespace-nowrap text-[0.8125rem] font-medium leading-tight">
              {monthName(s.month, i18n.language)}
              {s.key === todayKey && (
                <span className="absolute -end-2 top-0 size-1.5 rounded-full bg-sun">
                  <span className="sr-only">{t('common.today')}</span>
                </span>
              )}
            </span>
            <span className={cn('flex h-2 items-center gap-1 text-xs leading-none tabular-nums', !on && 'text-muted-foreground')}>
              {drawn &&
                s.marks.map((lit, i) => (
                  <span
                    key={i}
                    aria-hidden="true"
                    className={cn('size-1.75 rounded-full', lit ? LIT : UNLIT, on && (lit ? 'bg-background' : 'ring-background/70'))}
                  />
                ))}
              <span className={drawn ? 'sr-only' : undefined}>{s.planned ? `${s.done}/${s.planned}` : '—'}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** «Décembre 2027» over the days it opens: the strip chooses a month, this names it. */
function MonthHeading({ monthKey: key, children }) {
  const { i18n } = useTranslation();
  return (
    <div className="flex items-baseline justify-between gap-3 px-4 pt-5 pb-1 sm:px-5">
      <h3 className="text-sm font-semibold">{fmtMonth(key, i18n.language)}</h3>
      {children && <span className="text-[0.8125rem] tabular-nums text-muted-foreground">{children}</span>}
    </div>
  );
}

/* ============================================================
   Annual plan
   ============================================================ */

/** سطر تحت بند تغيّر منذ الاعتماد: ما كان في الخطة المعتمدة، و زرّ يعيده كما كان. */
function BaseNote({ base, removed, showDate, canEdit, onRestore, className }) {
  const { t, i18n } = useTranslation();
  return (
    <div className={cn('flex flex-wrap items-center gap-x-2 text-[0.8125rem] leading-snug text-muted-foreground', className)}>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className={cn('font-semibold', removed ? 'text-destructive' : 'text-warning')}>
          {t(removed ? 'branch.planRemoved' : 'branch.planChanged')}
        </span>
        <Sep />
        {t('branch.planWas')} <bdi className="font-medium text-foreground">{base.title}</bdi>
        {showDate && <span className="whitespace-nowrap tabular-nums"><Sep />{fmtDay(base.date, i18n.language)}</span>}
      </span>
      {canEdit && (
        <Button size="sm" variant="ghost" className="px-2.5 text-primary" onClick={() => onRestore(base.id)}>
          <IconRefresh />
          {t('branch.planRestore')}
        </Button>
      )}
    </div>
  );
}

/**
 * The day's title, written in place. A title is never cut: the field takes the height of its
 * own text, laid unseen behind it (field-sizing is not in every browser). One day carries one
 * title, so a line break, typed or pasted, does not go in.
 */
function PlanTitleField({ value, onChange, onFocus, label, hint: ownHint }) {
  const { t } = useTranslation();
  const hint = ownHint ?? t('branch.planActivityHint');
  const text =
    'col-start-1 row-start-1 min-w-0 px-3 py-2.5 text-base font-medium leading-snug [overflow-wrap:anywhere] sm:py-1.5 sm:text-[0.9375rem]';
  return (
    <div className={cn('grid min-w-0 rounded-lg bg-field transition-colors', value && 'pointer-fine:not-focus-within:bg-transparent pointer-fine:hover:bg-field')}>
      <span aria-hidden="true" className={cn(text, 'invisible whitespace-pre-wrap')}>
        {value || hint}
      </span>
      {/* dir="auto" keeps «(ع)» in its place; the text still starts beside its day, on the
          page's own side */}
      <textarea
        rows={1}
        dir="auto"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, ' '))}
        onFocus={onFocus}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.preventDefault();
        }}
        placeholder={hint}
        autoComplete="off"
        aria-label={label}
        className={cn(
          text,
          'focus-ring resize-none overflow-hidden rounded-lg bg-transparent text-left placeholder:font-normal placeholder:text-muted-foreground in-[[dir=rtl]]:text-right'
        )}
      />
    </div>
  );
}

/**
 * صف واحد من الشهر: يوم + النشاط المبرمج فيه + حالته. على الهاتف الحالة و الأزرار تحت
 * العنوان، و العنوان بعرض السطر كلّه — الخانة الضيّقة تقطع ما يُكتب.
 */
function PlanRow({ row, index, days, canEdit, validated, removedHere, today, onTitle, onDate, onRemove, onLink, onRestore }) {
  const { t, i18n } = useTranslation();
  const changed = differsFromBase(row);
  const planned = !!row.title.trim();
  // A past day whose نشاط never happened reads differently from one still ahead
  const late = planned && !row.session && row.date < today;
  // An extra day stays changeable; the Saturdays of the month are fixed rows
  const movable = canEdit && row.extra;
  // Under the title's own text, which its field sets in by as much
  const noteInset = cn('max-sm:mt-1.5', canEdit && 'ps-3');

  return (
    <li className={cn(ITEM_LINE, 'flex gap-3 px-4 py-2 sm:px-5')}>
      <DayMark iso={row.date} className="pt-1 sm:pt-0" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-4 sm:flex-nowrap">
          <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
            {canEdit ? (
              <PlanTitleField
                value={row.title}
                onChange={(v) => onTitle(index, v)}
                label={`${t('branch.planActivity')} — ${fmtDayMonth(row.date)}`}
              />
            ) : (
              planned && (
                <p className="py-1.5 text-[1.0625rem] font-medium leading-snug sm:text-[0.9375rem]">
                  <bdi>{row.title}</bdi>
                </p>
              )
            )}
          </div>

          {(planned || movable || !canEdit) && (
            <div
              className={cn(
                'flex min-h-11 flex-1 flex-wrap items-center gap-x-3 text-[0.8125rem] sm:min-h-9 sm:flex-none sm:justify-end',
                movable && 'max-sm:mt-1.5 max-sm:gap-y-1.5'
              )}
            >
              {/* أُضيف بعد اعتماد الخطة */}
              {validated && !row.base && planned && (
                <span className="font-semibold text-info">{t('branch.planAdded')}</span>
              )}
              {row.session ? (
                // A line of text; on a phone its tap area reaches the line's full height
                <Link
                  to={`/sessions/${row.session.id}`}
                  className="focus-ring relative inline-flex items-center gap-2 whitespace-nowrap rounded text-muted-foreground transition-colors before:absolute before:-inset-x-2 before:-inset-y-3.5 before:content-[''] hover:text-primary hover:underline sm:before:content-none"
                >
                  <span aria-hidden="true" className={cn('size-2 rounded-full', LIT)} />
                  <span>{t('print.planDone', { date: fmtDate(row.session.date) })}</span>
                </Link>
              ) : planned ? (
                <span className={cn('inline-flex items-center gap-2 whitespace-nowrap', late ? 'font-medium text-warning' : 'text-muted-foreground')}>
                  <span aria-hidden="true" className={cn('size-2 rounded-full', late ? 'bg-warning' : UNLIT)} />
                  {t(late ? 'branch.planNotDone' : 'branch.planAhead')}
                </span>
              ) : (
                !canEdit && <span className="text-muted-foreground">{t('branch.planFree')}</span>
              )}
              {/* On a phone the day and its two buttons share a line, under the state */}
              {movable && planned && <span aria-hidden="true" className="basis-full sm:hidden" />}
              {movable && (
                // Never narrower than its longest label («الخميس، 08/10»): squeezed, it cut
                // off the day itself
                <Select
                  value={row.date}
                  onChange={(e) => onDate(index, e.target.value)}
                  aria-label={t('common.date')}
                  className="w-auto min-w-[8.5rem] border-transparent bg-field sm:h-9"
                >
                  {days.map((d) => (
                    <option key={d} value={d}>
                      {fmtDay(d, i18n.language)}
                    </option>
                  ))}
                </Select>
              )}
              <span className="ms-auto flex items-center sm:ms-0">
                {/* الربط اليدوي: نشاط أُنشئ باسم آخر لا يلتقطه التطابق بالاسم، فيُربط من هنا.
                    يحتاج بندًا محفوظًا — صف لم يُحفظ بعد لا id له يُربط به. */}
                {canEdit && row.id && (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="text-muted-foreground max-sm:-me-2.5"
                    onClick={() => onLink(row)}
                    aria-label={t('branch.planLink')}
                    title={t('branch.planLink')}
                  >
                    <IconLink />
                  </Button>
                )}
                {movable && (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="text-muted-foreground max-sm:-me-2.5"
                    onClick={() => onRemove(index)}
                    aria-label={t('common.delete')}
                  >
                    <IconTrash />
                  </Button>
                )}
              </span>
            </div>
          )}
        </div>

        {changed && (
          <BaseNote
            base={row.base}
            removed={!planned}
            showDate={row.date !== row.base.date}
            canEdit={canEdit}
            onRestore={onRestore}
            className={noteInset}
          />
        )}
        {!changed && removedHere && (
          <BaseNote base={removedHere} removed canEdit={canEdit} onRestore={onRestore} className={noteInset} />
        )}
      </div>
    </li>
  );
}

/** What moved since the validation, in words: only what is not zero. */
const planChanges = (sum, t) =>
  [
    ['changed', 'branch.planCountChanged', 'text-warning'],
    ['removed', 'branch.planCountRemoved', 'text-destructive'],
    ['added', 'branch.planCountAdded', 'text-info'],
  ]
    .filter(([k]) => sum[k] > 0)
    .map(([k, key, tone]) => (
      <span key={k} className={cn('font-semibold', tone)}>
        {t(key, { count: sum[k] })}
      </span>
    ));

/**
 * حال اعتماد الخطة: مسودّة، أو معتمدة مع نسبة الالتزام بها و ما تغيّر منذ اعتمادها.
 * الاعتماد و سحبه للمسؤول و لمن مُنح branches.validate، كما في الخادم.
 * `quiet`: a month waits to be saved, whose button is then the one solid of the screen.
 */
function ValidationBar({ plan, canValidate, busy, quiet, onValidate, onUnvalidate }) {
  const { t } = useTranslation();
  const v = plan.validation;
  const sum = plan.summary;
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-2', !v && 'rounded-xl bg-warning-soft px-4 py-3')}>
      <div className="flex min-w-60 flex-1 gap-2">
        {v ? (
          <IconCheck className="mt-0.5 size-4 shrink-0 text-success" strokeWidth={2.5} />
        ) : (
          <IconClock className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={2} />
        )}
        <div className="min-w-0 text-[0.8125rem] leading-relaxed text-muted-foreground">
          <p className="text-sm font-medium leading-snug text-foreground">
            {v
              ? t('branch.planValidated', { date: fmtDate(v.validated_at.slice(0, 10)), by: v.validated_by || '—' })
              : t('branch.planDraft')}
          </p>
          {v ? (
            <p className="mt-0.5">
              <MetaParts
                parts={[
                  <>
                    {t('branch.planRespect')}{' '}
                    <span dir="ltr" className="font-semibold tabular-nums text-foreground">
                      {sum.respect ?? 0}%
                    </span>
                  </>,
                  t('branch.planCountSame', { count: sum.same, total: sum.validated_total }),
                  ...planChanges(sum, t),
                ]}
              />
            </p>
          ) : (
            <p className="mt-0.5">{t('branch.planValidateHint')}</p>
          )}
        </div>
      </div>
      {canValidate && (
        <div className="flex flex-wrap items-center gap-2">
          {v && (
            <Button size="sm" variant="ghost" className="max-sm:-ms-1" onClick={onUnvalidate} disabled={busy}>
              {t('branch.planUnvalidate')}
            </Button>
          )}
          <Button
            size="sm"
            variant={v ? 'secondary' : quiet ? 'outline' : 'brand'}
            onClick={onValidate}
            loading={busy}
            disabled={!v && plan.total === 0}
          >
            {t(v ? 'branch.planRevalidate' : 'branch.planValidate')}
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * كانون الأول شهر القرار: خطة السنة التالية تُكتب و تُعتمد فيه. السيرفر يرسل حالها في
 * هذا الشهر وحده، و السطر يختفي متى اعتُمدت.
 */
function NextYearBar({ next, onOpen }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3 rounded-xl bg-field py-2.5 ps-4 pe-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium leading-snug">{t('branch.planNextTitle', { year: next.year })}</p>
        <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
          {next.total ? t('branch.planNextDraft', { count: next.total }) : t('branch.planNextEmpty')}
        </p>
      </div>
      <Button size="sm" variant="outline" onClick={onOpen}>
        {t(next.total ? 'branch.planNextContinue' : 'branch.planNextStart', { year: next.year })}
      </Button>
    </div>
  );
}

/**
 * Foot of a month being written. Sticks to the screen's bottom edge while a change waits: the
 * save stays in reach from any row of a long month. `children`: what else the month offers.
 */
function PlanSaveBar({ dirty, saving, onSave, children }) {
  const { t } = useTranslation();
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-2 rounded-b-2xl bg-card px-4 py-3 sm:px-5',
        dirty &&
          'sticky bottom-[calc(var(--bottomnav-h)+0.5rem)] z-10 shadow-lg max-sm:mx-2.5 max-sm:rounded-2xl max-sm:px-2.5 lg:bottom-3'
      )}
    >
      {children}
      <span className="grow" />
      {/* On a phone it stands over the two buttons, which then share one line */}
      {dirty && (
        <span className="px-1 text-[0.8125rem] font-semibold text-warning max-sm:order-first max-sm:basis-full">
          {t('settings.unsaved')}
        </span>
      )}
      <Button size="sm" variant={dirty ? 'brand' : 'ghost'} onClick={onSave} loading={saving} disabled={!dirty}>
        {t('common.save')}
      </Button>
    </div>
  );
}

// أخطاء الربط التي لها ترجمة خاصة؛ ما عداها يُعرض كما جاء من السيرفر
const LINK_ERRORS = { session_outside_year: 'branch.planLinkOutsideYear' };

/**
 * اختيار نشاط موجود لربطه ببند من الخطة. القائد أحيانًا يُنشئ النشاط باسم مختلف عن
 * اسم البند، فلا يلتقطه التطابق بالاسم و يبقى البند "لم يُنفَّذ بعد" رغم إنجازه؛ هنا
 * يُربط الاثنان يدويًا بعد إنشائهما، دون تعديل الخطة و لا إعادة تسمية النشاط.
 */
function LinkSessionDialog({ branchId, year, item, onClose, onDone }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(null);
  const res = useFetch(`/branches/${branchId}/plan/sessions?year=${encodeURIComponent(year)}`);
  // فكّ الربط لا معنى له إلا لبند رُبط عمدًا: المطابق بالاسم ليس مربوطًا أصلًا
  const linked = item.session?.linked ? item.session : null;

  const all = res.data?.sessions || [];
  const needle = q.trim().toLowerCase();
  const list = needle ? all.filter((s) => String(s.title).toLowerCase().includes(needle)) : all;

  async function pick(sessionId) {
    setBusy(sessionId ?? 'none');
    try {
      const fresh = await api.put(`/branches/${branchId}/plan/${item.id}/session`, {
        session_id: sessionId,
      });
      onDone(fresh);
      toast.success(t('common.saved'));
      onClose();
    } catch (err) {
      toast.error(LINK_ERRORS[err.message] ? t(LINK_ERRORS[err.message]) : displayError(err));
      setBusy(null);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t('branch.planLinkTitle')}
      description={`${fmtDay(item.date, i18n.language)} — ${item.title}`}
    >
      <div className="space-y-3">
        {linked && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl bg-field py-2 ps-4 pe-2">
            <p className="min-w-0 text-sm leading-snug [overflow-wrap:anywhere]">
              <span className="text-muted-foreground">{t('branch.planLinkCurrent')}</span>{' '}
              <bdi className="font-medium">{linked.title}</bdi>{' '}
              <span className="whitespace-nowrap tabular-nums text-muted-foreground">({fmtDate(linked.date)})</span>
            </p>
            <Button size="sm" variant="outline" className="ms-auto" onClick={() => pick(null)} loading={busy === 'none'}>
              <IconUnlink />
              {t('branch.planUnlink')}
            </Button>
          </div>
        )}

        <SearchInput value={q} onChange={setQ} placeholder={t('branch.planLinkSearch')} autoFocusHotkey={false} />

        {res.loading && <Skeleton className="h-40" />}
        {res.error && (
          <ErrorState message={t('error.loadFailed')} onRetry={res.reload} retryLabel={t('error.retry')} />
        )}

        {res.data &&
          (list.length === 0 ? (
            <EmptyState icon={<IconCalendar className="h-6 w-6" />} title={t('branch.planLinkEmpty')} />
          ) : (
            <ul className="-mx-4 max-h-[45dvh] overflow-y-auto sm:-mx-5">
              {list.map((s) => {
                const current = s.id === linked?.id;
                // مربوط ببند آخر: الاختيار ينقله، فيُعرض بندُه الحالي قبل الضغط
                const elsewhere = s.plan_item_id && s.plan_item_id !== item.id ? s.plan_title : null;
                return (
                  <li key={s.id} className={ITEM_LINE}>
                    <button
                      type="button"
                      disabled={current || busy !== null}
                      onClick={() => pick(s.id)}
                      className="focus-ring flex min-h-15 w-full cursor-pointer items-center gap-3 px-4 py-2 text-start transition-colors hover:bg-accent/40 disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent sm:px-5"
                    >
                      <DayMark iso={s.date} sub="month" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[1.0625rem] font-medium leading-snug sm:text-[0.9375rem]">
                          <bdi>{s.title}</bdi>
                        </span>
                        {elsewhere && (
                          <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">
                            {t('branch.planLinkedTo', { title: elsewhere })}
                          </span>
                        )}
                      </span>
                      {current && (
                        <span className="inline-flex shrink-0 items-center gap-2 text-[0.8125rem]">
                          <span aria-hidden="true" className={cn('size-2 rounded-full', LIT)} />
                          {t('branch.planLinkCurrentShort')}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          ))}

        <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">{t('branch.planLinkHint')}</p>
      </div>
    </Dialog>
  );
}

/**
 * الخطة السنوية لفرقة واحدة، شهرًا بشهر: سبوت الشهر جاهزة كصفوف، القائد يكتب اسم
 * النشاط في كل سطر و يحفظ الشهر دفعة واحدة، و يضيف أي يوم آخر عند الحاجة.
 * التحقيق يُحسب في السيرفر: بند الخطة يخضرّ متى رُبط به نشاط أو أُنشئ نشاط بنفس الاسم.
 * `onChange` يُنبّه الصفحة بعد كل حفظ (حال الخطة على بطاقات الفرق)، و `onDirtyChange`
 * يُعلمها بمسودّة غير محفوظة قبل أن يُنقل القائد إلى فرقة أخرى.
 */
function AnnualPlan({ branchId, onChange, onDirtyChange }) {
  const { t } = useTranslation();
  const { can } = usePerms();
  // Validating the plan, and taking it back: the admin, or who was given branches.validate
  const canValidate = can('branches.validate');
  const confirm = useConfirm();
  const [validating, setValidating] = useState(false);
  const toast = useToast();
  const [year, setYear] = useState('');
  const [month, setMonth] = useState(openingMonth);
  const [rows, setRows] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  // البند المفتوح في نافذة الربط — بالـ id لا بالصف، ليبقى مقروءًا من آخر خطة محمّلة
  const [linkId, setLinkId] = useState(null);
  const res = useFetch(`/branches/${branchId}/plan${year ? `?year=${encodeURIComponent(year)}` : ''}`);
  const canEdit = can('branches.plan');
  const today = toISO(new Date());

  const plan = res.data;
  const key = plan ? monthKey(plan.year, month) : null;

  // The draft is rebuilt whenever the month or the saved plan changes: every سبت is
  // offered even when empty, saved days join them, and the whole month sorts by date.
  useEffect(() => {
    if (!plan || !key) return;
    setRows(monthRows(plan.items, key));
    setDirty(false);
  }, [plan, key]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  // Every server answer is the whole plan: it replaces the local one, and the page
  // refreshes what it shows about it
  function setPlan(fresh) {
    res.setData(fresh);
    onChange?.();
  }

  const edit = (fn) => {
    setRows(fn);
    setDirty(true);
  };
  const setTitle = (i, v) => edit((r) => r.map((x, n) => (n === i ? { ...x, title: v } : x)));
  const setDate = (i, v) => edit((r) => r.map((x, n) => (n === i ? { ...x, date: v } : x)));
  const removeRow = (i) => edit((r) => r.filter((_, n) => n !== i));

  // A new day defaults to the first day of the month nothing is planned on yet
  function addDay() {
    const taken = new Set(rows.map((r) => r.date));
    const free = daysOf(key).find((d) => !taken.has(d));
    if (!free) return;
    edit((r) =>
      [...r, { id: null, date: free, title: '', session: null, extra: true }].sort((a, b) =>
        a.date.localeCompare(b.date)
      )
    );
  }

  async function save() {
    setSaving(true);
    try {
      const fresh = await api.put(`/branches/${branchId}/plan/month`, {
        year: plan.year,
        month: key,
        items: rows
          .filter((r) => r.date && r.title.trim())
          .map((r) => ({ ...(r.id ? { id: r.id } : {}), date: r.date, title: r.title.trim() })),
      });
      setPlan(fresh);
      setDirty(false);
      toast.success(t('common.saved'));
      return true;
    } catch (err) {
      toast.error(displayError(err));
      return false;
    } finally {
      setSaving(false);
    }
  }

  // الانتقال إلى شهر أو سنة أخرى يعيد بناء الصفوف، فيُحفظ الشهر المعدَّل أولًا —
  // كما في الربط و الإرجاع أدناه — و يبقى القائد مكانه إن فشل الحفظ.
  async function goMonth(m) {
    if (m === month) return;
    if (dirty && !(await save())) return;
    setMonth(m);
  }
  async function goYear(y) {
    if (y === plan.year) return;
    if (dirty && !(await save())) return;
    setYear(y);
    setMonth(openingMonth(y));
  }

  // الربط يعيد الخطة من السيرفر فتُبنى الصفوف من جديد و تضيع التعديلات غير المحفوظة،
  // لذلك يُحفظ الشهر أولًا إن كان معدَّلًا — و لا تُفتح النافذة إن فشل الحفظ.
  async function openLink(row) {
    if (dirty && !(await save())) return;
    setLinkId(row.id);
  }

  // إرجاع بند كما اعتُمد — بعد حفظ المسودّة، للسبب نفسه
  async function restore(baselineId) {
    if (dirty && !(await save())) return;
    try {
      setPlan(await api.post(`/branches/${branchId}/plan/restore`, { baseline_id: baselineId }));
      toast.success(t('common.saved'));
    } catch (err) {
      toast.error(displayError(err));
    }
  }

  // الاعتماد يصوّر الخطة المحفوظة: ما في المسودّة يُحفظ أولًا
  async function validate() {
    if (
      plan.validation &&
      !(await confirm({ confirmLabel: t('branch.planRevalidate'), title: t('branch.planRevalidate'), message: t('branch.planRevalidateConfirm') }))
    )
      return;
    if (dirty && !(await save())) return;
    setValidating(true);
    try {
      setPlan(await api.post(`/branches/${branchId}/plan/validate`, { year: plan.year }));
      toast.success(t('common.saved'));
    } catch (err) {
      toast.error(err.message === 'plan_empty' ? t('branch.planEmptyError') : displayError(err));
    } finally {
      setValidating(false);
    }
  }

  async function unvalidate() {
    if (!(await confirm({ confirmLabel: t('branch.planUnvalidate'), title: t('branch.planUnvalidate'), message: t('branch.planUnvalidateConfirm') })))
      return;
    setValidating(true);
    try {
      setPlan(await api.del(`/branches/${branchId}/plan/validate?year=${encodeURIComponent(plan.year)}`));
      toast.success(t('common.saved'));
    } catch (err) {
      toast.error(displayError(err));
    } finally {
      setValidating(false);
    }
  }

  if (res.loading)
    return (
      <Card aria-busy="true" className="space-y-4 p-4 sm:p-5">
        <Skeleton className="h-10 w-2/5" />
        <Skeleton className="h-14" />
        <Skeleton className="h-56" />
      </Card>
    );
  if (res.error)
    return <ErrorState message={t('error.loadFailed')} onRetry={res.reload} retryLabel={t('error.retry')} />;
  if (!plan) return null;

  const linkItem = plan.items.find((i) => i.id === linkId) || null;
  // Days still selectable for an extra row: the free ones, plus the row's own date
  const takenDates = new Set(rows.filter((r) => !r.extra).map((r) => r.date));
  // بنود معتمدة حُذفت هذا الشهر: تحت صف يومها، أو تحت الجدول إن لم يبقَ لها صف
  const removedMonth = (plan.removed || []).filter((b) => key && b.date.startsWith(key));
  const removedAt = (row) => removedMonth.find((b) => b.date === row.date && row.base?.id !== b.id);
  const removedLoose = removedMonth.filter((b) => !rows.some((r) => r.date === b.date));
  // The open month counts from the draft, so a title typed lights its place at once
  const drafted = rows.filter((r) => r.title.trim()).map(isDone);
  const stats = monthStats(plan.items, plan.year).map((s) =>
    s.month === month
      ? { ...s, planned: drafted.length, done: drafted.filter(Boolean).length, marks: drafted }
      : s
  );
  const open = stats[month - 1];
  const monthFull = key && daysOf(key).every((d) => rows.some((r) => r.date === d));

  return (
    <div className="space-y-3">
      <Card className="@container">
        <div className="space-y-4 p-4 sm:p-5">
          <div>
            <div className="flex items-end gap-x-3">
              <div className="min-w-0 flex-1">
                <p className="text-[0.8125rem] leading-snug text-muted-foreground">{t('branch.planRate')}</p>
                <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-[1.625rem] font-semibold leading-tight tracking-[-0.025em] tabular-nums">
                  <span dir="ltr">{plan.total > 0 ? `${plan.rate}%` : '—'}</span>
                  {plan.total > 0 && (
                    <span className="text-sm font-normal tracking-normal text-muted-foreground">
                      {t('branch.planProgress', { done: plan.done_count, total: plan.total })}
                    </span>
                  )}
                </p>
              </div>
              <Select
                className="w-auto border-transparent bg-field tabular-nums sm:h-8.5"
                value={plan.year}
                onChange={(e) => goYear(e.target.value)}
                aria-label={t('common.year')}
              >
                {plan.years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
              <ExportPdfButton kind="plan" id={branchId} query={`year=${encodeURIComponent(plan.year)}`} size="sm" compact />
            </div>
            {plan.total > 0 && <ProgressBar sun value={plan.rate} label={t('branch.planRate')} className="mt-2.5" />}
          </div>

          <ValidationBar
            plan={plan}
            canValidate={canValidate}
            busy={validating}
            quiet={dirty}
            onValidate={validate}
            onUnvalidate={unvalidate}
          />
          {plan.next_year && !plan.next_year.validated && (canEdit || canValidate) && (
            <NextYearBar next={plan.next_year} onOpen={() => goYear(plan.next_year.year)} />
          )}
        </div>

        <div className="px-2.5 sm:px-3.5">
          <MonthStrip stats={stats} value={month} onChange={goMonth} lights />
        </div>
        <MonthHeading monthKey={key}>{open.planned > 0 && `${open.done}/${open.planned}`}</MonthHeading>

        {rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">{t('branch.planEmptyMonth')}</p>
        ) : (
          <ul>
            {rows.map((row, i) => (
              <PlanRow
                key={`${row.id ?? 'new'}-${i}`}
                row={row}
                index={i}
                days={daysOf(key).filter((d) => d === row.date || !takenDates.has(d))}
                canEdit={canEdit}
                validated={!!plan.validation}
                removedHere={removedAt(row)}
                today={today}
                onTitle={setTitle}
                onDate={setDate}
                onRemove={removeRow}
                onLink={openLink}
                onRestore={restore}
              />
            ))}
          </ul>
        )}

        {removedLoose.length > 0 && (
          <ul className="space-y-2 px-4 py-3 ps-17.5 sm:px-5 sm:ps-19">
            {removedLoose.map((b) => (
              <li key={b.id}>
                <BaseNote base={b} removed showDate canEdit={canEdit} onRestore={restore} />
              </li>
            ))}
          </ul>
        )}

        {canEdit && (
          <PlanSaveBar dirty={dirty} saving={saving} onSave={save}>
            <Button size="sm" variant="secondary" onClick={addDay} disabled={monthFull}>
              <IconPlus />
              {t('branch.planAddDay')}
            </Button>
          </PlanSaveBar>
        )}
      </Card>

      <p className="px-1 text-[0.8125rem] leading-relaxed text-muted-foreground max-sm:px-0">{t('branch.planHint')}</p>

      {linkItem && (
        <LinkSessionDialog
          key={linkItem.id}
          branchId={branchId}
          year={plan.year}
          item={linkItem}
          onClose={() => setLinkId(null)}
          onDone={setPlan}
        />
      )}
    </div>
  );
}

/** What a فرقة has on one day of the grid, as typed when `draft` holds something. */
function planCell(b, date, draft) {
  const item = b.items.find((i) => i.date === date);
  const title = draft ?? item?.title ?? '';
  const planned = !!title.trim();
  const base = item?.base || null;
  return {
    date,
    title,
    planned,
    done: planned && !!item?.done,
    base,
    changed: differsFromBase({ date, title, base }),
    added: !!b.validation && planned && !base,
    gone: b.removed.find((r) => r.date === date),
  };
}

/**
 * What one فرقة planned on one day: as validated, moved since, added, or taken out.
 * `onTitle`: the title is written in place, `label` naming its فرقة and its day.
 */
function PlanCell({ b, date, draft, label, onTitle }) {
  const { t } = useTranslation();
  const { title, planned, done, base, changed, added, gone } = planCell(b, date, draft);
  const doneMark = (className) =>
    done && (
      <span className={cn('rounded-full', LIT, className)}>
        <span className="sr-only">{t('excel.planDone')}</span>
      </span>
    );
  const addedMark = (className) =>
    added && (
      <span className={cn('whitespace-nowrap text-[0.8125rem] font-semibold text-info', className)}>{t('branch.planAdded')}</span>
    );
  const noteInset = onTitle && 'ps-3';
  return (
    <>
      {onTitle ? (
        <>
          <div className="relative">
            <PlanTitleField value={title} onChange={(v) => onTitle([b.id], date, v)} label={label} hint="" />
            {/* In the field's own margin, so titles stay aligned whether done or not */}
            {doneMark('pointer-events-none absolute start-0.5 top-4.5 size-1.5 sm:top-3.5')}
          </div>
          {addedMark('block ps-3')}
        </>
      ) : (
        planned && (
          <p className="leading-snug">
            {doneMark('me-1.5 inline-block size-2 align-middle')}
            <bdi className="font-medium">{title}</bdi>
            {addedMark('ms-2')}
          </p>
        )
      )}
      {changed && (
        <BaseNote base={base} removed={!planned} showDate={base.date !== date} className={cn('mt-0.5', noteInset)} />
      )}
      {gone && <BaseNote base={gone} removed className={cn((planned || onTitle) && 'mt-0.5', noteInset)} />}
    </>
  );
}

const cellKey = (branchId, date) => `${branchId}|${date}`;

/**
 * كل الخطط السنوية في صفحة واحدة: لكل فرقة حال اعتمادها و التزامها بها، ثم جدول
 * الشهر: الفرق في الأسطر و الأيام في الأعمدة — ما بقي كما اعتُمد، ما عُدِّل (و ماذا كان)،
 * ما حُذف، ما أُضيف. من يملك branches.plan يكتب فيه مباشرةً، كل سبت لكل فرقة، و يحفظ مرّة واحدة.
 * `usual`: الفرق التي تُعرض للكتابة و لو كانت خطتها فارغة؛ الباقي (بلا عناصر) يُضاف بزرّ.
 */
function PlansOverview({ usual, onOpenBranch, onChange, onDirtyChange }) {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const toast = useToast();
  const { can } = usePerms();
  const canEdit = can('branches.plan');
  const wide = useMedia('(min-width: 40rem)');
  const [year, setYear] = useState('');
  const [month, setMonth] = useState(openingMonth);
  // Only what was typed, by فرقة and day: the save sends these cells and no other, so it
  // never touches what a قائد wrote meanwhile in his own plan
  const [edits, setEdits] = useState({});
  // The title typed for all the فرق of a day, and the ones it is being written to
  const [commons, setCommons] = useState({});
  const followers = useRef([]);
  const [saving, setSaving] = useState(false);
  const [unfolded, setUnfolded] = useState(false);
  const res = useFetch(`/plans/overview${year ? `?year=${encodeURIComponent(year)}` : ''}`);
  const data = res.data;
  const key = data ? monthKey(data.year, month) : null;

  const changes = data
    ? data.branches.flatMap((b) =>
        Object.entries(edits).flatMap(([k, typed]) => {
          const date = k.slice(k.indexOf('|') + 1);
          if (k !== cellKey(b.id, date)) return [];
          const was = b.items.find((i) => i.date === date)?.title ?? '';
          const title = typed.trim();
          return title === was ? [] : [{ branch_id: b.id, date, was, title }];
        })
      )
    : [];
  const dirty = changes.length > 0;
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  // من كتب خطة (أو حُذف منها شيء)؛ الباقون في سطر واحد، بأسمائهم
  const written = data ? data.branches.filter((b) => b.total > 0 || b.removed.length > 0) : [];
  const unwritten = data ? data.branches.filter((b) => !written.includes(b)) : [];
  // أسطر الجدول: من كتب، و معه عند الكتابة كل فرقة لها عناصر أو خطة هذه السنة
  const expected = canEdit && data ? data.branches.filter((b) => written.includes(b) || usual.has(b.id)) : written;
  const rows = canEdit && data && (unfolded || !expected.length) ? data.branches : expected;
  const folded = canEdit && data ? data.branches.length - rows.length : 0;
  // الأيام: كل سبت عند الكتابة، و كل يوم فيه بند أو بند معتمد محذوف عند أي فرقة
  const dates = data
    ? [
        ...new Set([
          ...(canEdit ? saturdaysOf(key) : []),
          ...written.flatMap((b) => [...b.items, ...b.removed].map((i) => i.date).filter((d) => d.startsWith(key))),
        ]),
      ].sort()
    : [];
  const cellOf = (b, d) => planCell(b, d, edits[cellKey(b.id, d)]);
  // The open month counts from the draft, as in a فرقة's own plan
  const drafted = rows.flatMap((b) => dates.map((d) => cellOf(b, d))).filter((c) => c.planned);
  const stats = data
    ? monthStats(data.branches.flatMap((b) => b.items), data.year).map((s) =>
        s.month === month ? { ...s, planned: drafted.length, done: drafted.filter((c) => c.done).length } : s
      )
    : [];
  const open = stats[month - 1];
  const nextYear = canEdit && data?.next_year && !data.next_year.validated ? data.next_year : null;
  // الاسم نفسه في قسمين (Kachafa): يُذكر القسم معه، و إلا لا حاجة إليه
  const names = data ? data.branches.map((b) => branchName(b, lng)) : [];
  const sectionOf = (b) => names.filter((n) => n === branchName(b, lng)).length > 1 && t(`section.${b.section}`);

  const setTitle = (branchIds, d, v) =>
    setEdits((cur) => ({ ...cur, ...Object.fromEntries(branchIds.map((id) => [cellKey(id, d), v])) }));

  // One title for all the فرق of a day: the one being typed as long as some فرقة bears it,
  // or the one they already share
  const commonOf = (d) => {
    const titles = rows.map((b) => cellOf(b, d).title);
    if (commons[d] && titles.some((x) => titleKey(x) === titleKey(commons[d]))) return commons[d];
    return titles.every((x) => titleKey(x) === titleKey(titles[0])) ? titles[0] : '';
  };
  // It goes to the فرق with nothing that day, or with that same title; never over another
  const followersOf = (d) => {
    const common = titleKey(commonOf(d));
    return rows.filter((b) => titleKey(cellOf(b, d).title) === common).map((b) => b.id);
  };
  const commonDays = canEdit && rows.length > 1 ? dates.filter((d) => followersOf(d).length > 0) : [];
  const commonField = (d, hint) => (
    <PlanTitleField
      value={commonOf(d)}
      // Settled on entry: a title met on the way («A», then «Atelier») takes in nobody else
      onFocus={() => {
        followers.current = followersOf(d);
      }}
      onChange={(v) => {
        setCommons((cur) => ({ ...cur, [d]: v }));
        setTitle(followers.current, d, v);
      }}
      label={`${t('branch.planEveryBranch')} — ${fmtDayMonth(d)}`}
      hint={hint}
    />
  );
  const cell = (b, d) => (
    <PlanCell
      b={b}
      date={d}
      draft={edits[cellKey(b.id, d)]}
      label={`${[branchName(b, lng), sectionOf(b)].filter(Boolean).join(', ')} — ${fmtDayMonth(d)}`}
      onTitle={canEdit ? setTitle : undefined}
    />
  );

  async function save() {
    const sent = edits;
    setSaving(true);
    try {
      const { kept, ...fresh } = await api.put('/plans/cells', { year: data.year, cells: changes });
      res.setData(fresh);
      // What was typed while it travelled still waits to be saved
      setEdits((cur) => Object.fromEntries(Object.entries(cur).filter(([k, v]) => v !== sent[k])));
      onChange?.();
      if (kept.length) toast.info(t('branch.planKept', { count: kept.length }));
      else toast.success(t('common.saved'));
      return true;
    } catch (err) {
      toast.error(displayError(err));
      return false;
    } finally {
      setSaving(false);
    }
  }

  // Leaving a month saves it first, as in a فرقة's own plan; it stays put if the save fails
  async function goMonth(m) {
    if (m === month) return;
    if (dirty && !(await save())) return;
    setMonth(m);
  }
  async function goYear(y) {
    if (y === data.year) return;
    if (dirty && !(await save())) return;
    setEdits({});
    setCommons({});
    setYear(y);
    setMonth(openingMonth(y));
  }

  // Each فرقة's plan in a line; those with nothing written share the last one
  const summary = data && (
    <Card className="overflow-hidden pb-1.5">
      <ul className="[--line-start:1rem] sm:[--line-start:1.25rem]">
        {written.map((b) => (
          <li key={b.id} className={ITEM_LINE}>
            <button
              type="button"
              onClick={() => onOpenBranch(b.id)}
              className="focus-ring grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1.5 px-4 py-3 text-start transition-colors hover:bg-accent/40 sm:min-h-15 sm:grid-cols-[minmax(9rem,1fr)_minmax(12rem,1.4fr)_minmax(0,1.8fr)] sm:px-5 sm:py-2"
            >
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-[1.0625rem] font-medium leading-snug sm:text-[0.9375rem]">
                  <bdi>{branchName(b, lng)}</bdi>
                  <PlanMark plan={b} />
                </span>
                {sectionOf(b) && (
                  <span className="block text-[0.8125rem] leading-snug text-muted-foreground">{sectionOf(b)}</span>
                )}
              </span>
              <span className="contents sm:flex sm:items-center sm:gap-3">
                <ProgressBar sun
                  value={b.rate}
                  label={t('branch.planRate')}
                  className="max-sm:col-span-2 max-sm:row-start-2 sm:flex-1"
                />
                <span className="shrink-0 text-[0.8125rem] tabular-nums text-muted-foreground max-sm:self-start max-sm:pt-0.5">
                  {t('branch.planProgress', { done: b.done_count, total: b.total })}
                </span>
              </span>
              <span className="text-[0.8125rem] leading-snug text-muted-foreground max-sm:col-span-2 sm:text-end">
                {b.validation ? (
                  <MetaParts
                    parts={[
                      <>
                        {t('branch.planRespect')}{' '}
                        <span dir="ltr" className="font-semibold tabular-nums text-foreground">
                          {b.summary.respect ?? 0}%
                        </span>
                      </>,
                      ...planChanges(b.summary, t),
                    ]}
                  />
                ) : (
                  <span className="font-semibold text-warning">{t('branch.planDraftShort')}</span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {unwritten.length > 0 && (
        <div className={cn('px-4 pt-4 pb-3 sm:px-5', written.length > 0 && 'mt-1.5 border-t border-border')}>
          <p className="text-[0.8125rem] text-muted-foreground">{t('branch.planFree')}</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {unwritten.map((b) => (
              <li key={b.id}>
                <button
                  type="button"
                  onClick={() => onOpenBranch(b.id)}
                  className="focus-ring min-h-11 cursor-pointer rounded-lg bg-field px-3 text-sm font-medium transition-colors hover:bg-secondary sm:min-h-8.5"
                >
                  <bdi>{branchName(b, lng)}</bdi>
                  {sectionOf(b) && <span className="font-normal text-muted-foreground"><Sep />{sectionOf(b)}</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
  // Clipped only without a save bar: that one sticks to the screen, not to the card
  const grid = data && (
    <Card className={cn('@container', !canEdit && 'overflow-hidden pb-2')}>
      {nextYear && (
        <div className="px-4 pt-4 sm:px-5 sm:pt-5">
          <NextYearBar next={nextYear} onOpen={() => goYear(nextYear.year)} />
        </div>
      )}
      <div className="px-2.5 pt-4 sm:px-3.5">
        <MonthStrip stats={stats} value={month} onChange={goMonth} />
      </div>
      <MonthHeading monthKey={key}>{open.planned > 0 && `${open.done}/${open.planned}`}</MonthHeading>

      {dates.length === 0 || rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">{t('branch.planFree')}</p>
      ) : wide ? (
        // الجدول وحده يمرّ أفقيًا على شاشة ضيّقة، لا الصفحة؛ عمود الفرق يبقى ظاهرًا
        <div className="mt-1 overflow-x-auto">
          <table
            className="w-full table-fixed border-collapse text-sm"
            style={{ minWidth: `${8.5 + dates.length * 7.5}rem` }}
          >
            <thead className="border-y border-border bg-field text-muted-foreground">
              <tr>
                <th scope="col" className="sticky start-0 z-1 w-34 bg-field px-5 py-2 text-start text-[0.8125rem] font-medium lg:w-46">
                  {t('branch.pageTitle')}
                </th>
                {dates.map((d) => (
                  <th key={d} scope="col" className="px-1.5 py-2 text-start font-normal text-foreground last:pe-3.5">
                    <DayMark iso={d} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {commonDays.length > 0 && (
                <tr className="group align-top">
                  <th scope="row" className={cn(ROW_LINE, 'sticky start-0 z-1 bg-card py-2 ps-5 pe-2 text-start font-normal')}>
                    <span className="block pt-1.5 text-[0.9375rem] font-medium leading-snug">{t('branch.planEveryBranch')}</span>
                    <span className="block text-[0.8125rem] leading-snug text-muted-foreground">{t('branch.planSameActivity')}</span>
                  </th>
                  {dates.map((d) => (
                    <td key={d} className={cn(ROW_LINE, 'px-1.5 py-2 last:pe-3.5')}>
                      {commonDays.includes(d) ? (
                        commonField(d, '')
                      ) : (
                        <p className="px-3 py-2 text-[0.8125rem] text-muted-foreground">{t('branch.planEveryFilled')}</p>
                      )}
                    </td>
                  ))}
                </tr>
              )}
              {rows.map((b) => (
                <tr key={b.id} className="group align-top">
                  <th
                    scope="row"
                    className={cn(ROW_LINE, 'sticky start-0 z-1 bg-card ps-5 pe-2 text-start font-normal', canEdit ? 'py-2' : 'py-3')}
                  >
                    <span className={cn('block text-[0.9375rem] font-medium leading-snug', canEdit && 'pt-1.5')}>
                      <bdi>{branchName(b, lng)}</bdi>
                    </span>
                    {sectionOf(b) && (
                      <span className="block text-[0.8125rem] leading-snug text-muted-foreground">{sectionOf(b)}</span>
                    )}
                  </th>
                  {dates.map((d) => {
                    const c = cellOf(b, d);
                    return (
                      <td key={d} className={cn(ROW_LINE, 'px-1.5 last:pe-3.5', canEdit ? 'py-2' : 'py-3')}>
                        {canEdit || c.planned || c.gone ? cell(b, d) : <span className="text-muted-foreground">—</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        // Phones: day by day, a فرقة under the other. Side by side they ran off the screen
        <ul>
          {dates.map((d) => (
            <li key={d} className={cn(ITEM_LINE, 'flex gap-3 px-4 py-3')}>
              {/* A day holds a dozen فرق: it stays in sight while they go by */}
              <DayMark iso={d} className="sticky top-3 self-start pt-1" />
              <ul className={cn('min-w-0 flex-1', canEdit ? 'space-y-2' : 'space-y-2.5')}>
                {commonDays.includes(d) && (
                  <li>
                    <p className="mb-1 text-[0.8125rem] font-medium leading-snug">{t('branch.planEveryBranch')}</p>
                    {commonField(d, t('branch.planSameActivity'))}
                  </li>
                )}
                {rows.map((b) => {
                  const c = cellOf(b, d);
                  return (
                    (canEdit || c.planned || c.gone) && (
                      <li key={b.id}>
                        <p className={cn('text-[0.8125rem] leading-snug text-muted-foreground', canEdit && 'mb-1')}>
                          <bdi>{branchName(b, lng)}</bdi>
                          {sectionOf(b) && <><Sep />{sectionOf(b)}</>}
                        </p>
                        {cell(b, d)}
                      </li>
                    )
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}

      {canEdit && (
        <PlanSaveBar dirty={dirty} saving={saving} onSave={save}>
          {folded > 0 && (
            <Button size="sm" variant="secondary" onClick={() => setUnfolded(true)}>
              <IconPlus />
              {t('branch.planMoreBranches', { count: folded })}
            </Button>
          )}
        </PlanSaveBar>
      )}
    </Card>
  );

  return (
    <>
      <section aria-labelledby="plans-title" className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
        <h2 id="plans-title" className="text-2xl font-semibold leading-tight tracking-[-0.022em] sm:text-[1.875rem]">
          {t('branch.planAll')}
        </h2>
        {data && (
          <Select
            className="w-auto border-transparent tabular-nums shadow-xs"
            value={data.year}
            onChange={(e) => goYear(e.target.value)}
            aria-label={t('common.year')}
          >
            {data.years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </Select>
        )}
        <p className="col-span-2 mt-1.5 max-w-3xl text-[0.9375rem] leading-snug text-muted-foreground sm:text-sm">
          {t('branch.planAllSubtitle')}
        </p>
      </section>

      <DetailSheet aria-busy={res.loading || undefined}>
        {res.loading && <Skeleton className="h-64 rounded-2xl" />}
        {res.error && <ErrorState message={t('error.loadFailed')} onRetry={res.reload} retryLabel={t('error.retry')} />}

        {data && !res.loading && (
          <>
            {/* Whoever writes finds the grid first; under the summary, it would slide away as the plans fill */}
            {!canEdit && summary}
            {grid}
            {canEdit && (
              <p className="px-1 text-[0.8125rem] leading-relaxed text-muted-foreground max-sm:px-0">{t('branch.planAllHint')}</p>
            )}
            {canEdit && summary}
          </>
        )}
      </DetailSheet>
    </>
  );
}

/* ============================================================
   Activities
   ============================================================ */

/** حضور نشاط: النسبة، و تحتها «حاضر من مسجَّل». */
function AttendanceMeter({ present, total }) {
  const { t } = useTranslation();
  if (!total)
    return (
      <span className="max-w-24 shrink-0 text-end text-[0.8125rem] leading-snug text-muted-foreground">
        {t('session.notMarked')}
      </span>
    );
  return (
    <span
      role="img"
      aria-label={t('member.presentOf', { present, total })}
      className="flex shrink-0 flex-col items-end leading-snug"
    >
      <RateValue rate={Math.round((present / total) * 100)} className="text-[0.9375rem]" />
      <span className="text-[0.8125rem] tabular-nums text-muted-foreground" dir="ltr">
        {present}/{total}
      </span>
    </span>
  );
}

const KIND_LABEL = { visit: 'session.kindVisit', group: 'session.kindGroup' };

/** «Animateurs …», «Absent …»: names in a row, each keeping its own direction. */
function NamesLine({ label, tone, people }) {
  const { t } = useTranslation();
  if (!people?.length) return null;
  return (
    <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
      <span className={cn('font-semibold', tone ?? 'text-foreground')}>{label}</span>{' '}
      {people.map((m, i) => (
        <Fragment key={m.id}>
          {i > 0 && t('member.listSep')}
          <bdi>{memberName(m)}</bdi>
        </Fragment>
      ))}
    </p>
  );
}

/** A نشاط row: date, title and attendance always visible, participants unfolded on demand. */
function SessionRow({ s, repeat }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  // The فرقة page reads with branches.read alone: a link to a page the account cannot
  // open (a عنصر's file, the نشاط itself) would end on «not found»
  const { can } = usePerms();
  const canMembers = can('members.read');
  const canSessions = can('sessions.read');
  const excused = s.excused?.length || 0;
  const kind = KIND_LABEL[s.kind] && t(KIND_LABEL[s.kind]);

  return (
    <li className={ITEM_LINE}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="focus-ring flex min-h-15 w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-start transition-colors hover:bg-accent/40 sm:gap-4 sm:px-5"
      >
        <DayMark iso={s.date} repeat={repeat} />
        <span className="min-w-0 flex-1">
          <span className="block text-[1.0625rem] font-medium leading-snug sm:text-[0.9375rem]">
            <bdi>{s.title}</bdi>
          </span>
          <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">
            {/* A زيارة is titled «زيارة منزلية» unless someone wrote otherwise */}
            <MetaParts parts={[s.title !== kind && kind, s.leader]} />
          </span>
        </span>
        {s.kind === 'visit' ? (
          <span className="max-w-28 shrink-0 text-end text-[0.8125rem] leading-snug text-muted-foreground">
            {t('session.visitedCount', { count: s.present.length })}
          </span>
        ) : (
          <AttendanceMeter present={s.present.length} total={s.present.length + s.absent.length + excused} />
        )}
        <IconChevronDown
          className={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-200', open && 'rotate-180')}
        />
      </button>

      {open && (
        <div className="@container space-y-3 px-4 pt-1 pb-5 sm:ps-20 sm:pe-5">
          {canSessions && (
            <Link
              to={`/sessions/${s.id}`}
              className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded text-sm font-medium text-primary hover:underline sm:min-h-0"
            >
              {t('branch.openSession')}
              <IconArrow className="size-4 rtl:rotate-180" />
            </Link>
          )}
          {s.matalib.length > 0 && (
            <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
              <span className="font-semibold text-foreground">{t('branch.matalib')}</span>{' '}
              <span dir="ltr" className="tabular-nums">
                <MetaParts parts={s.matalib} />
              </span>
            </p>
          )}
          <NamesLine label={t('branch.animators')} people={s.animators} />
          {s.present.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('branch.noParticipants')}</p>
          ) : (
            <ul className="grid grid-cols-2 gap-x-4 @xl:grid-cols-3 @4xl:grid-cols-4">
              {s.present.map((m) => {
                const row = 'flex min-h-11 items-center gap-2.5 py-1 text-[0.8125rem] leading-snug sm:min-h-10';
                const person = (
                  <>
                    <Avatar photo={m.photo} name={avatarName(m)} className="size-8 text-xs" />
                    <bdi className="min-w-0 [overflow-wrap:anywhere]">{memberName(m)}</bdi>
                  </>
                );
                return (
                  <li key={m.id}>
                    {canMembers ? (
                      <Link to={`/members/${m.id}`} className={cn('focus-ring rounded-lg transition-colors hover:text-primary', row)}>
                        {person}
                      </Link>
                    ) : (
                      <span className={row}>{person}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <NamesLine label={t('session.absent')} tone="text-destructive" people={s.absent} />
          <NamesLine label={t('session.excused')} tone="text-warning" people={s.excused} />
        </div>
      )}
    </li>
  );
}

/** أنشطة of the selected فرقة, newest first, month by month, paged so a long history stays usable. */
function BranchSessions({ branchId }) {
  const { t } = useTranslation();
  const [limit, setLimit] = useState(10);
  const [query, setQuery] = useState('');
  const res = useFetch(`/branches/${branchId}/sessions`);

  if (res.loading)
    return (
      <Card aria-busy="true" className="space-y-3 p-4 sm:p-5">
        <Skeleton className="h-11 rounded-xl" />
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
      </Card>
    );
  if (res.error)
    return <ErrorState message={t('error.loadFailed')} onRetry={res.reload} retryLabel={t('error.retry')} />;

  const all = res.data || [];
  if (all.length === 0)
    return (
      <Card>
        <EmptyState icon={<IconCalendar className="h-6 w-6" />} title={t('session.noSessions')} />
      </Card>
    );

  // Search covers what a قائد would look for: the نشاط, its date, its animator,
  // and the names of who took part — so "find the outing Yassine went to" works.
  const q = query.trim().toLowerCase();
  const sessions = !q
    ? all
    : all.filter((s) =>
        [
          s.title,
          s.date,
          s.leader,
          ...s.present.map(memberName),
          ...s.absent.map(memberName),
          ...s.animators.map(memberName),
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))
      );
  const months = [];
  for (const s of sessions.slice(0, limit)) {
    const key = s.date.slice(0, 7);
    if (months.at(-1)?.key !== key) months.push({ key, rows: [] });
    months.at(-1).rows.push(s);
  }

  return (
    <Card className="overflow-hidden pb-2">
      <div className="p-4 pb-0 sm:p-5 sm:pb-0">
        <SearchInput
          value={query}
          onChange={(v) => {
            setQuery(v);
            setLimit(10);
          }}
          autoFocusHotkey={false}
          placeholder={t('branch.searchSessions')}
          className="[&_input]:bg-field [&_input]:shadow-none [&_input]:inset-ring-0"
        />
      </div>
      {sessions.length === 0 ? (
        <EmptyState icon={<IconCalendar className="h-6 w-6" />} title={t('common.noResults')} />
      ) : (
        months.map((m) => (
          <section key={m.key}>
            <MonthHeading monthKey={m.key} />
            <ul className="[--line-start:4.5rem] sm:[--line-start:5rem]">
              {m.rows.map((s, i) => (
                <SessionRow key={s.id} s={s} repeat={i > 0 && m.rows[i - 1].date === s.date} />
              ))}
            </ul>
          </section>
        ))
      )}
      {sessions.length > limit && (
        <div className="px-4 pt-2 text-center">
          <Button variant="ghost" size="sm" className="text-primary" onClick={() => setLimit((n) => n + 20)}>
            {t('branch.showMore', { count: sessions.length - limit })}
          </Button>
        </div>
      )}
    </Card>
  );
}

/* ============================================================
   الطلائع
   ============================================================ */

/**
 * طلائع الفرقة و توزيع عناصرها.
 *
 * الفرقة الكبيرة لا تسعها الحصّة الواحدة، و قد يعطي كل طليعةٍ قائدٌ آخر نشاطًا
 * مختلفًا: فتُقسَّم إلى طلائع يُوزَّع عليها العناصر بالاسم، ثم يختار النشاط
 * طلائعه عند إنشائه. التوزيع يُحفظ فور تغييره — صفّ واحد لكل عنصر، فلا زرّ حفظ
 * ينتظر إلى آخر القائمة و لا خطر ضياع ما وُزِّع قبله.
 *
 * الطليعة ذات الفئة العمرية (البراعم: ٥–٦، ٦–٧، ٧–٨) تأخذ عناصرها بسنة ميلادهم:
 * «التوزيع حسب السنّ» يعرض من ليس في طليعة سنّه، ثم ينقلهم — كل أيلول يصعد الجميع.
 */
// Where the hairline of a list of people starts: under the name, past the tick and the face
const pickLine = '[--line-start:6.15rem] sm:[--line-start:6.4rem]';
const faceLine = '[--line-start:4.25rem] sm:[--line-start:4.5rem]';

/** One عنصر of a list to sort out: ticked by whoever may move him, only read by the others. */
function MemberLine({ m, checked, onToggle, end, children }) {
  const Row = onToggle ? 'label' : 'div';
  return (
    <li className={ITEM_LINE}>
      <Row
        className={cn(
          'flex min-h-14 items-center gap-3 px-4 py-2 sm:px-5',
          onToggle && 'cursor-pointer transition-colors hover:bg-accent/40'
        )}
      >
        {onToggle && <input type="checkbox" checked={checked} onChange={onToggle} />}
        <Avatar photo={m.photo} name={avatarName(m)} />
        <span className="min-w-0 flex-1">
          <span className="block text-[1.0625rem] font-medium leading-snug sm:text-[0.9375rem]">
            <bdi>{memberName(m)}</bdi>
          </span>
          <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">{children}</span>
        </span>
        {end && <span className="shrink-0 text-[0.8125rem] tabular-nums text-muted-foreground">{end}</span>}
      </Row>
    </li>
  );
}

/** The first faces of a طليعة, one over the other, then how many stand behind them. */
function FacePile({ people }) {
  const shown = people.slice(0, 5);
  return (
    <span aria-hidden="true" className="flex shrink-0 items-center">
      {shown.map((m) => (
        <Avatar key={m.id} photo={m.photo} name={avatarName(m)} className="-ms-1 size-8 text-xs ring-2 ring-field first:ms-0" />
      ))}
      {people.length > shown.length && (
        <span dir="ltr" className="ms-2 text-[0.8125rem] tabular-nums text-muted-foreground">
          +{people.length - shown.length}
        </span>
      )}
    </span>
  );
}

function BranchGroups({ branchId }) {
  const { t } = useTranslation();
  const { can } = usePerms();
  const toast = useToast();
  const confirm = useConfirm();
  const res = useFetch(`/branches/${branchId}/groups`);
  const canEdit = can('branches.groups');
  // null = مغلق، { id, name, age_from, age_to } = تعديل، بلا id = طليعة جديدة
  const [editing, setEditing] = useState(null);
  // نافذة التوزيع حسب السنّ: null = مغلقة، و إلا العناصر المؤشَّرون للنقل
  const [byAge, setByAge] = useState(null);
  const [applying, setApplying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState(null);
  const [query, setQuery] = useState('');
  // '' = الكل، 'none' = بلا طليعة، أو رقم طليعة
  const [filter, setFilter] = useState('');
  // العناصر المؤشَّرة، و الطليعة التي سيُنقلون إليها. الاختيار يبقى عبر البحث و
  // الفلترة: القائد يجمع أسماءه من عدّة بحثات ثم ينقلهم دفعة واحدة.
  const [picked, setPicked] = useState(() => new Set());
  const [target, setTarget] = useState('');
  const [moving, setMoving] = useState(false);
  const [assigning, setAssigning] = useState(false);
  // مسؤوليات طليعة (نافذتها مفتوحة على هذه الطليعة)، و نافذة حدود العدد
  const [respGroup, setRespGroup] = useState(null);
  const [limitsOpen, setLimitsOpen] = useState(false);

  // فتح نافذة التوزيع من الصفر: بحث فارغ و لا تأشير، فما بقي من جلسة سابقة لا يفاجئ
  function openAssign(startFilter = '') {
    setQuery('');
    setFilter(startFilter);
    setPicked(new Set());
    setAssigning(true);
  }

  function openEditor(group) {
    setDialogError(null);
    setEditing(group);
  }

  const groups = res.data?.groups || [];
  const members = res.data?.members || [];
  const responsibilities = res.data?.responsibilities || [];
  const staffing = res.data?.staffing;
  const leadOf = (g) => responsibilities.find((r) => r.group_id === g.id && LEAD_ROLES.includes(r.role));
  const seconderOf = (g) => responsibilities.find((r) => r.group_id === g.id && r.role === 'musaid');
  const outOfRange = (g) =>
    staffing && g.member_count > 0 &&
    (g.member_count < staffing.limits.group_min || g.member_count > staffing.limits.group_max);
  const unassigned = members.filter((m) => !m.group_id && m.status === 'active');

  // سنّ السنة بساعة الخادم، فالمعاينة تطابق ما سيفعله. التوزيع حسب السنّ للعناصر
  // النشطين وحدهم: من عاد بعد غياب يُوزَّع في المرة التالية.
  const year = res.data?.age_year ?? localAgeYear();
  const hasAgeGroups = groups.some(isAgeGroup);
  const agePlan = { moves: [], undated: [] };
  if (hasAgeGroups) {
    for (const m of members) {
      if (m.status !== 'active') continue;
      const g = ageGroupFor(m.birth_date, groups, year);
      if (!g) agePlan.undated.push(m);
      else if (g.id !== m.group_id) agePlan.moves.push({ member: m, to: g });
    }
    // طليعةً طليعة، من الأصغر — و بالاسم داخل كل طليعة كما جاءت من الخادم (الترتيب ثابت)
    agePlan.moves.sort((a, b) => a.to.age_from - b.to.age_from);
  }
  const groupNameOf = (id) => groups.find((g) => g.id === id)?.name || t('branch.groupNone');
  const ageLabel = (g) =>
    `${g.age_from}–${g.age_to} ${t('branch.years')} · ${t('branch.groupBornIn', { years: bornIn(g, year) })}`;

  // طليعة جديدة في فرقة مقسَّمة بالسنّ تبدأ بالفئة التي تلي آخرها: ٥–٦ ثم ٦–٧ ثم ٧–٨
  function newGroup() {
    const top = Math.max(...groups.filter(isAgeGroup).map((g) => g.age_to));
    openEditor(Number.isFinite(top) ? { name: '', age_from: top, age_to: top + 1 } : { name: '', age_from: '', age_to: '' });
  }

  async function saveGroup(e) {
    e.preventDefault();
    setDialogError(null);
    const from = editing.age_from === '' ? null : Number(editing.age_from);
    const to = editing.age_to === '' ? null : Number(editing.age_to);
    if ((from === null) !== (to === null)) return setDialogError(t('branch.groupAgeIncomplete'));
    if (from !== null && !(to > from)) return setDialogError(t('branch.groupAgeInvalid'));
    setSaving(true);
    try {
      const body = { name: editing.name, age_from: from, age_to: to };
      if (editing.id) await api.put(`/branches/${branchId}/groups/${editing.id}`, body);
      else await api.post(`/branches/${branchId}/groups`, body);
      setEditing(null);
      toast.success(t(editing.id ? 'branch.groupSaved' : 'branch.groupCreated'));
      res.reload({ quiet: true });
    } catch (err) {
      const code = err.message;
      setDialogError(
        code === 'group_exists'
          ? t('branch.groupExists')
          : code === 'group_age_overlap'
            ? t('branch.groupAgeOverlap', { name: err.body?.name })
            : code === 'invalid_age_range'
              ? t('branch.groupAgeInvalid')
              : displayError(err)
      );
    } finally {
      setSaving(false);
    }
  }

  // كل المقترَحين مؤشَّرون عند الفتح: الحالة العادية أن يُطبَّق التوزيع كله
  function openByAge() {
    setByAge(new Set(agePlan.moves.map((mv) => mv.member.id)));
  }

  function toggleByAge(id) {
    setByAge((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function applyByAge() {
    const ids = [...byAge];
    if (!ids.length) return;
    setApplying(true);
    try {
      const out = await api.post(`/branches/${branchId}/groups/by-age`, { member_ids: ids });
      setByAge(null);
      toast.success(t('branch.groupMoved', { count: out.moved }));
    } catch (err) {
      toast.error(displayError(err));
    } finally {
      setApplying(false);
      res.reload({ quiet: true });
    }
  }

  async function removeGroup(g) {
    if (!(await confirm({ confirmLabel: t('branch.groupDelete'), title: t('branch.groupDelete'), message: t('branch.groupDeleteConfirm', { name: g.name }) })))
      return;
    try {
      await api.del(`/branches/${branchId}/groups/${g.id}`);
      if (String(filter) === String(g.id)) setFilter('');
      if (String(target) === String(g.id)) setTarget('');
      toast.success(t('branch.groupDeleted'));
      res.reload({ quiet: true });
    } catch (err) {
      toast.error(displayError(err));
    }
  }

  function togglePick(id) {
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // «تأشير الكل» لا يمسّ إلا الأسماء المعروضة الآن، فالبحث يضيّق ما يُؤشَّر بدل أن
  // يؤشِّر بصمت أسماءً لا يراها أحد.
  function toggleAllShown(ids, allPicked) {
    setPicked((s) => {
      const next = new Set(s);
      for (const id of ids) {
        if (allPicked) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }

  // نقل المؤشَّرين دفعة واحدة. طلب واحد للجميع: توزيع فرقة من تسعين عنصرًا لا يحتمل
  // طلبًا لكل اسم. الردّ يُعيد تحميل القائمة، فالأعداد تُصحَّح من الخادم لا من الظنّ.
  async function moveSelected() {
    // عنصر رُفّع أو حُذف بينما كان مؤشَّرًا يسقط من الدفعة: الخادم يرفض الطلب كلّه
    // إن حوى اسمًا خرج من الفرقة، فلا يُرسَل ما لم يعد في القائمة.
    const ids = [...picked].filter((id) => members.some((m) => m.id === id));
    if (!ids.length) return;
    setMoving(true);
    try {
      await api.post(`/branches/${branchId}/groups/assign`, {
        member_ids: ids,
        group_id: target === '' ? null : Number(target),
      });
      setPicked(new Set());
      toast.success(t('branch.groupMoved', { count: ids.length }));
      res.reload({ quiet: true });
    } catch (err) {
      toast.error(displayError(err));
      res.reload({ quiet: true });
    } finally {
      setMoving(false);
    }
  }

  if (res.loading)
    return (
      <Card aria-busy="true" className="space-y-3 p-4 sm:p-5">
        <Skeleton className="h-10" />
        <div className="grid gap-3 sm:grid-cols-3">
          <Skeleton className="h-36 rounded-xl" />
          <Skeleton className="h-36 rounded-xl" />
          <Skeleton className="h-36 rounded-xl" />
        </div>
      </Card>
    );
  if (res.error)
    return <ErrorState message={t('error.loadFailed')} onRetry={res.reload} retryLabel={t('error.retry')} />;

  const q = query.trim().toLowerCase();
  const shown = members.filter((m) => {
    if (filter === 'none' ? m.group_id : filter && String(m.group_id) !== String(filter)) return false;
    return !q || personMatches(q, m);
  });
  const shownIds = shown.map((m) => m.id);
  const allShownPicked = shownIds.length > 0 && shownIds.every((id) => picked.has(id));

  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3 max-sm:contents">
        {/* On a phone the explanation closes the page: the طلائع come first */}
        <p className="min-w-60 flex-1 text-[0.8125rem] leading-relaxed text-muted-foreground max-sm:order-last">
          {t('branch.groupsHint')}
        </p>
        {/* The buttons share the phone's width, without their icons — one line each when
            their words are long */}
        <div className="flex flex-wrap items-center gap-2 max-sm:[&_svg]:hidden">
          {groups.length > 0 && (
            <Button size="sm" variant="outline" className="flex-1 sm:flex-none" onClick={() => openAssign()}>
              <IconUsers />
              {t(canEdit ? 'branch.groupAssignOpen' : 'branch.groupAssignView')}
            </Button>
          )}
          {canEdit && (
            <Button size="sm" className="flex-1 sm:flex-none" onClick={newGroup}>
              <IconPlus />
              {t('branch.groupNew')}
            </Button>
          )}
        </div>
      </div>

      {/* من ليس في طليعة سنّه — أول السنة الكشفية يكون الجميع تقريبًا: يصعدون فئةً */}
      {agePlan.moves.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-warning-soft px-4 py-3">
          <p className="min-w-52 flex-1 text-sm font-medium leading-snug">
            {t('branch.groupByAgePending', { count: agePlan.moves.length })}
          </p>
          <Button size="sm" variant="outline" onClick={openByAge}>
            {t(canEdit ? 'branch.groupByAge' : 'branch.groupByAgeView')}
          </Button>
        </div>
      )}

      {groups.length === 0 ? (
        <EmptyState icon={<IconUsers className="h-6 w-6" />} title={t('branch.groupsEmpty')} className="py-8">
          {t('branch.groupsEmptyHint')}
        </EmptyState>
      ) : (
        <>
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(17rem,100%),1fr))] gap-3">
            {groups.map((g) => {
              // عريف الطليعة و مساعدها: أول ما يُسأل عنه في المخيم و المجلس
              const lead = leadOf(g);
              const second = seconderOf(g);
              return (
                <li key={g.id} className="flex min-w-0 flex-col gap-3 rounded-xl bg-field p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-[1.0625rem] font-semibold leading-snug">
                        <bdi>{g.name}</bdi>
                      </h3>
                      {isAgeGroup(g) && (
                        <p className="mt-0.5 text-[0.8125rem] leading-snug tabular-nums text-muted-foreground">{ageLabel(g)}</p>
                      )}
                    </div>
                    <div className="-me-2.5 -mt-2.5 flex shrink-0 text-muted-foreground sm:-me-2 sm:-mt-1.5">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`${t('resp.title')} — ${g.name}`}
                        title={t('resp.title')}
                        onClick={() => setRespGroup(g)}
                      >
                        <IconUserCheck />
                      </Button>
                      {canEdit && (
                        <>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`${t('branch.groupEdit')} — ${g.name}`}
                            title={t('branch.groupEdit')}
                            onClick={() =>
                              openEditor({ id: g.id, name: g.name, age_from: g.age_from ?? '', age_to: g.age_to ?? '' })
                            }
                          >
                            <IconPencil />
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`${t('branch.groupDelete')} — ${g.name}`}
                            title={t('branch.groupDelete')}
                            onClick={() => removeGroup(g)}
                          >
                            <IconTrash />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                  {(lead || second || g.member_count > 0) && (
                    <div className="space-y-1 text-[0.8125rem] leading-snug text-muted-foreground">
                      {lead ? (
                        <p>
                          {respLabel(t, lead)} <bdi className="font-medium text-foreground">{memberName(lead)}</bdi>
                        </p>
                      ) : (
                        <p className="font-semibold text-warning">{t('resp.noLead')}</p>
                      )}
                      {second && (
                        <p>
                          {respLabel(t, second)} <bdi className="font-medium text-foreground">{memberName(second)}</bdi>
                        </p>
                      )}
                    </div>
                  )}
                  <div className="mt-auto flex items-center justify-between gap-3">
                    <p
                      className={cn(
                        'text-[0.8125rem] tabular-nums',
                        outOfRange(g) ? 'font-semibold text-warning' : 'text-muted-foreground'
                      )}
                    >
                      {t('branch.groupMembers', { count: g.member_count })}
                    </p>
                    <FacePile people={members.filter((m) => m.group_id === g.id && m.status === 'active')} />
                  </div>
                </li>
              );
            })}
          </ul>

          {/* بلا طليعة: أول ما يُبحث عنه عند التوزيع، فالسطر يفتح النافذة عليهم وحدهم */}
          {unassigned.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-field py-2.5 ps-4 pe-2">
              <div className="min-w-32 flex-1">
                <p className="text-[1.0625rem] font-semibold leading-snug text-warning sm:text-[0.9375rem]">{t('branch.groupNone')}</p>
                <p className="text-[0.8125rem] leading-snug tabular-nums text-muted-foreground">
                  {t('branch.groupMembers', { count: unassigned.length })}
                </p>
              </div>
              <FacePile people={unassigned} />
              <Button size="sm" variant="ghost" className="text-primary max-sm:-ms-3" onClick={() => openAssign('none')}>
                {t(canEdit ? 'branch.groupAssignOpen' : 'branch.groupAssignView')}
              </Button>
            </div>
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <IconCheck className="size-4 text-success" strokeWidth={2.5} />
              {t('branch.groupAllAssigned')}
            </p>
          )}
        </>
      )}

      {staffing && (groups.length > 0 || staffing.count > 0) && (
        <StaffingAlerts staffing={staffing} canEdit={canEdit} onLimits={() => setLimitsOpen(true)} />
      )}

      <ResponsibilitiesDialog
        branchId={branchId}
        group={respGroup}
        members={members}
        canEdit={canEdit}
        onClose={() => setRespGroup(null)}
        onChange={() => res.reload({ quiet: true })}
      />
      <LimitsDialog
        branchId={branchId}
        limits={staffing?.limits}
        open={limitsOpen}
        onClose={() => setLimitsOpen(false)}
        onSaved={() => res.reload({ quiet: true })}
      />

      <Dialog
        open={assigning}
        onClose={() => setAssigning(false)}
        title={t('branch.groupAssignTitle')}
        description={t('branch.groupAssignHint')}
        size="lg"
        // The names are ticked anywhere in a long list; what to do with them stays in reach
        footer={
          canEdit && picked.size > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="icon-sm"
                variant="ghost"
                className="-ms-2.5 text-muted-foreground"
                onClick={() => setPicked(new Set())}
                aria-label={t('common.clearSelection')}
                title={t('common.clearSelection')}
              >
                <IconX />
              </Button>
              <span role="status" className="flex-1 whitespace-nowrap text-sm font-medium">
                {t('branch.groupSelected', { count: picked.size })}
              </span>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 max-sm:w-full sm:flex">
                <Select
                  className="min-w-0 sm:w-auto"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  aria-label={t('branch.groupMoveTo')}
                >
                  <option value="">{t('branch.groupNone')}</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </Select>
                <Button loading={moving} onClick={moveSelected}>
                  {t('branch.groupMove')}
                </Button>
              </div>
            </div>
          ) : undefined
        }
      >
        {/* The search stays at the top of a long list, whose rows run to both edges */}
        <div className="sticky -top-4 z-10 -mx-4 flex flex-wrap gap-2 bg-card px-4 pt-1 pb-2 sm:-top-5 sm:-mx-5 sm:px-5">
          <SearchInput
            value={query}
            onChange={setQuery}
            autoFocusHotkey={false}
            placeholder={t('branch.groupSearch')}
            className="[&_input]:bg-field [&_input]:shadow-none [&_input]:inset-ring-0"
          />
          <Select
            className="w-auto"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            aria-label={t('branch.groupsTitle')}
          >
            <option value="">{t('branch.groupAll')}</option>
            <option value="none">{t('branch.groupNone')}</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
        </div>

        {shown.length === 0 ? (
          <p className="py-3 text-sm text-muted-foreground">{t('common.noResults')}</p>
        ) : (
          <>
            {canEdit && (
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium sm:min-h-10">
                <input
                  type="checkbox"
                  checked={allShownPicked}
                  onChange={() => toggleAllShown(shownIds, allShownPicked)}
                />
                {t('branch.groupSelectAll', { count: shown.length })}
              </label>
            )}
            <ul className={cn('-mx-4 sm:-mx-5', canEdit ? pickLine : faceLine)}>
              {shown.map((m) => {
                const at = groups.find((g) => g.id === m.group_id);
                return (
                  <MemberLine key={m.id} m={m} checked={picked.has(m.id)} onToggle={canEdit ? () => togglePick(m.id) : null}>
                    {at ? (
                      <bdi>{at.name}</bdi>
                    ) : (
                      <span className={m.status === 'active' ? 'font-medium text-warning' : undefined}>{t('branch.groupNone')}</span>
                    )}
                    {m.status !== 'active' && <><Sep />{t('member.inactive')}</>}
                  </MemberLine>
                );
              })}
            </ul>
          </>
        )}
      </Dialog>

      <Dialog
        open={!!byAge}
        onClose={() => setByAge(null)}
        title={t('branch.groupByAgeTitle')}
        description={t('branch.groupByAgeHint', { year: `${year}-${year + 1}` })}
        size="lg"
        footer={
          canEdit && agePlan.moves.length > 0 ? (
            <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
              <Button variant="outline" onClick={() => setByAge(null)}>
                {t('common.cancel')}
              </Button>
              <Button loading={applying} disabled={!byAge?.size} onClick={applyByAge}>
                {t('branch.groupByAgeApply', { count: byAge?.size || 0 })}
              </Button>
            </div>
          ) : undefined
        }
      >
        {agePlan.moves.length === 0 ? (
          <p className="flex items-center gap-2 py-1 text-sm">
            <IconCheck className="size-4 text-success" strokeWidth={2.5} />
            {t('branch.groupByAgeDone')}
          </p>
        ) : (
          <ul className={cn('-mx-4 -mt-2 sm:-mx-5', canEdit ? pickLine : faceLine)}>
            {agePlan.moves.map(({ member: m, to }) => (
              <MemberLine
                key={m.id}
                m={m}
                checked={!!byAge?.has(m.id)}
                onToggle={canEdit ? () => toggleByAge(m.id) : null}
                end={String(m.birth_date).slice(0, 4)}
              >
                {/* As in الترفيعات: the arrow is only drawn, and turns with the reading direction */}
                <span className="sr-only">{t('promotion.transition', { from: groupNameOf(m.group_id), to: to.name })}</span>
                <span aria-hidden="true" className="flex flex-wrap items-center gap-x-1.5">
                  <bdi>{groupNameOf(m.group_id)}</bdi>
                  <IconArrow className="size-3.5 shrink-0 rtl:rotate-180" />
                  <bdi className="font-medium text-foreground">{to.name}</bdi>
                </span>
              </MemberLine>
            ))}
          </ul>
        )}
        {/* بلا تاريخ ميلاد لا سنّ: يبقون حيث هم حتى يُكتب التاريخ في ملفّهم أو يُوزَّعوا يدويًا */}
        {agePlan.undated.length > 0 && (
          <div className="mt-4 space-y-1 rounded-xl bg-field p-4">
            <p className="text-sm font-semibold">{t('branch.groupByAgeUndated', { count: agePlan.undated.length })}</p>
            <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">{t('branch.groupByAgeUndatedHint')}</p>
            <p className="pt-1 text-[0.8125rem] leading-relaxed">
              {agePlan.undated.map((m, i) => (
                <Fragment key={m.id}>
                  {i > 0 && t('member.listSep')}
                  <bdi>{memberName(m)}</bdi>
                </Fragment>
              ))}
            </p>
          </div>
        )}
      </Dialog>

      <Dialog
        open={!!editing}
        onClose={() => setEditing(null)}
        title={t(editing?.id ? 'branch.groupEdit' : 'branch.groupNew')}
        size="sm"
        footer={
          <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
            <Button variant="outline" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="branch-group-form" disabled={saving}>
              {t('common.save')}
            </Button>
          </div>
        }
      >
        <form id="branch-group-form" onSubmit={saveGroup} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="group_name">{t('branch.groupName')}</Label>
            <Input
              id="group_name"
              required
              autoFocus
              maxLength={60}
              placeholder={t('branch.groupNamePlaceholder')}
              value={editing?.name || ''}
              onChange={(e) => setEditing((g) => ({ ...g, name: e.target.value }))}
            />
          </div>
          {/* الفئة العمرية اختيارية: بها يُوزَّع العناصر بسنة ميلادهم، و بلا سنّ تبقى
              الطليعة يدوية (بحارة، برية…). التلميح يقول فورًا مواليد أيّ سنة تأخذ. */}
          <div className="space-y-1.5">
            <Label htmlFor="group_age_from">{t('branch.groupAge')}</Label>
            <div className="flex items-center gap-2">
              <Input
                id="group_age_from"
                type="number"
                inputMode="numeric"
                min="0"
                max="98"
                placeholder={t('branch.groupAgeFrom')}
                aria-label={`${t('branch.groupAge')} — ${t('branch.groupAgeFrom')}`}
                value={editing?.age_from ?? ''}
                onChange={(e) => setEditing((g) => ({ ...g, age_from: e.target.value }))}
              />
              <span className="text-sm text-muted-foreground">–</span>
              <Input
                id="group_age_to"
                type="number"
                inputMode="numeric"
                min="1"
                max="99"
                placeholder={t('branch.groupAgeTo')}
                aria-label={`${t('branch.groupAge')} — ${t('branch.groupAgeTo')}`}
                value={editing?.age_to ?? ''}
                onChange={(e) => setEditing((g) => ({ ...g, age_to: e.target.value }))}
              />
            </div>
            <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
              {(() => {
                if (editing?.age_from === '' && editing?.age_to === '') return t('branch.groupAgeManual');
                const range = {
                  age_from: editing?.age_from === '' ? NaN : Number(editing?.age_from),
                  age_to: editing?.age_to === '' ? NaN : Number(editing?.age_to),
                };
                return isAgeGroup(range) && range.age_to > range.age_from
                  ? t('branch.groupAgeBorn', { years: bornIn(range, year) })
                  : t('branch.groupAgeRule');
              })()}
            </p>
          </div>
          {dialogError && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {dialogError}
            </p>
          )}
        </form>
      </Dialog>
    </Card>
  );
}

/* ============================================================
   المطالب
   ============================================================ */

/** مطالب الفرقة: ما عمل عليه أيّ نشاط منها، رقمًا رقمًا — و ما لم يُلمس بعد. */
function BranchMatalib({ b }) {
  const { t } = useTranslation();
  const { covered, covered_count: count, total } = b.matalib;
  if (!total)
    return (
      <Card>
        <EmptyState icon={<IconAward className="h-6 w-6" />} title={t('branch.matalibEmpty')} />
      </Card>
    );
  const pct = Math.round((count / total) * 100);
  return (
    <Card className="space-y-6 p-4 sm:p-5">
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="text-[1.0625rem] font-semibold">{t('branch.matalibHint')}</h3>
          <p dir="ltr" className="text-[0.8125rem] tabular-nums text-muted-foreground">
            <span className="text-[0.9375rem] font-semibold text-foreground">
              {count}/{total}
            </span>
            <Sep />
            {pct}%
          </p>
        </div>
        <ProgressBar sun value={pct} label={t('branch.matalibProgress')} />
      </div>
      <BranchRequirementGrid branchId={b.id} total={total} selected={covered} label={t('branch.matalibProgress')} />
    </Card>
  );
}

/* ============================================================
   مالية الفرقة
   ============================================================ */

const moneyRowClass = 'flex min-h-15 w-full items-center gap-3 px-4 py-2.5 text-start sm:gap-4 sm:px-5';
const moneyRowActive = 'focus-ring transition-colors hover:bg-accent/40 focus-visible:[outline-offset:-2px]!';
const moneyLines = '[--line-start:4.5rem] sm:[--line-start:5rem]';
// The size of the key figures (Figure, ui.jsx), here at the head of a card with its actions
const moneyFigure = 'mt-0.5 text-[1.625rem] font-semibold leading-tight tracking-[-0.025em] tabular-nums';

/**
 * One line of a فرقة's money, a مصروف or a تبرّع: its day, what it is, its facts and
 * its amount. It opens for correction (`onEdit`) when it was written for the فرقة's
 * caisse and the قائد holds it; otherwise it leads (`to`) to its نشاط or to the caisse.
 */
function MoneyRow({ date, sub, repeat, title, owed, meta, amount, onEdit, editLabel, to }) {
  const { t } = useTranslation();
  const body = (
    <>
      <DayMark iso={date} sub={sub} repeat={repeat} />
      <span className="min-w-0 flex-1">
        <span className="block text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] sm:text-[0.9375rem]">
          <bdi>{title}</bdi>
        </span>
        <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">
          <MetaParts
            parts={[owed && <span className="font-semibold text-warning">{t('treasury.statusOwed')}</span>, ...meta]}
          />
        </span>
      </span>
      {amount}
    </>
  );
  return (
    <li className={ITEM_LINE}>
      {onEdit ? (
        <button type="button" onClick={onEdit} aria-label={editLabel} className={cn(moneyRowClass, moneyRowActive, 'cursor-pointer')}>
          {body}
        </button>
      ) : to ? (
        <Link to={to} className={cn(moneyRowClass, moneyRowActive)}>
          {body}
        </Link>
      ) : (
        <div className={moneyRowClass}>{body}</div>
      )}
    </li>
  );
}

/**
 * A فرقة's money: what its caisse holds now; what was given to it — its أنشطة's
 * تبرعات and those written for its caisse; and what it cost — its أنشطة's مصاريف and
 * what was written for it in the الصندوق, paid or still owed, month by month. Whoever
 * holds the فرقة's caisse writes and corrects its general تبرعات and مصاريف right
 * here; a نشاط's are written on the نشاط, where its line leads.
 */
function BranchMoney({ branchId }) {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const { can } = usePerms();
  const toast = useToast();
  const res = useFetch(`/branches/${branchId}/money`);
  // { direction, entry } while a تبرّع (in) or a مصروف (out) of the فرقة's caisse is
  // written (entry null) or corrected
  const [dialog, setDialog] = useState(null);

  if (res.loading)
    return (
      <div aria-busy="true" className="space-y-4">
        <Skeleton className="h-32 rounded-2xl" />
        <Skeleton className="h-56 rounded-2xl" />
      </div>
    );
  if (res.error)
    return <ErrorState message={t('error.loadFailed')} onRetry={res.reload} retryLabel={t('error.retry')} />;

  const { expenses, donations, summary, caisse } = res.data;
  const canWrite = !!caisse?.can_write;
  // A general line opens here for whoever holds the caisse
  const editOf = (x) => (canWrite && !x.session_id ? () => setDialog({ direction: x.direction, entry: x }) : null);
  // A نشاط's line leads to its نشاط, another to the الصندوق where it is written
  const linkOf = (x) =>
    x.session_id && can('sessions.read')
      ? `/sessions/${x.session_id}`
      : can('treasury.read')
        ? `/treasury?box=${x.box}`
        : null;

  const entryDialog = canWrite && (
    <TreasuryEntryDialog
      open={!!dialog}
      onClose={() => setDialog(null)}
      direction={dialog?.direction ?? 'out'}
      donationOnly={dialog?.direction === 'in'}
      entry={dialog?.entry ?? null}
      endpoint="/treasury/entries"
      openings={caisse.start ? { [caisse.box]: caisse.start } : null}
      boxes={[{ key: caisse.box }]}
      defaultBox={caisse.box}
      onSaved={(_, key) => {
        setDialog(null);
        res.reload({ quiet: true });
        toast.success(t(key));
      }}
    />
  );

  // The tab on paper: its caisse, its تبرعات and its مصاريف
  const exportButton = <ExportPdfButton kind="branch-money" id={branchId} compact size="sm" />;

  // What the فرقة's own caisse holds now, for whoever sees it — the way to it, and what
  // its holder writes in it from here. Without it, the export stands alone above.
  const caisseCard = caisse ? (
    <Card className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 sm:p-5">
      <div className="min-w-0 flex-1">
        <p className="text-[0.8125rem] leading-snug text-muted-foreground">{t('branch.caisse')}</p>
        {caisse.opened ? (
          <p className={cn(moneyFigure, caisse.balance < 0 && 'text-destructive')}>
            <span dir="ltr">{caisse.balance < 0 ? `−${fmtAmount(-caisse.balance)}` : fmtAmount(caisse.balance)}</span>
          </p>
        ) : (
          <p className="mt-0.5 text-sm text-muted-foreground">{t('branch.caisseNotOpen')}</p>
        )}
        {caisse.owed > 0 && (
          <p className="mt-0.5 text-[0.8125rem] font-semibold text-warning">
            {t('treasury.owedSummary', { amount: fmtAmount(caisse.owed) })}
          </p>
        )}
      </div>
      <div className="flex items-center gap-1 self-start sm:self-center">
        <Link
          to={`/treasury?box=${caisse.box}`}
          className="focus-ring inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-medium text-primary hover:underline sm:min-h-9"
        >
          {t('branch.caisseOpen')}
        </Link>
        {exportButton}
      </div>
      {canWrite && (
        // Under the balance on a phone, both of a width: short words there
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
          <Button size="sm" variant="outline" onClick={() => setDialog({ direction: 'in', entry: null })}>
            <IconHandHeart />
            <span className="sm:hidden">{t('treasury.addDonationShort')}</span>
            <span className="hidden sm:inline">{t('treasury.addDonation')}</span>
          </Button>
          <Button size="sm" onClick={() => setDialog({ direction: 'out', entry: null })}>
            <IconPlus />
            <span className="sm:hidden">{t('treasury.addExpenseShort')}</span>
            <span className="hidden sm:inline">{t('treasury.addExpense')}</span>
          </Button>
        </div>
      )}
    </Card>
  ) : (
    <div className="flex justify-end">{exportButton}</div>
  );

  if (expenses.length === 0 && donations.length === 0)
    return (
      <div className="space-y-4">
        {caisseCard}
        <Card>
          <EmptyState icon={<IconReceipt className="h-6 w-6" />} title={t('branch.moneyEmpty')}>
            {t('branch.moneyEmptyHint')}
          </EmptyState>
        </Card>
        {entryDialog}
      </div>
    );

  const thisYear = String(new Date().getFullYear());
  const given = donations.reduce((n, x) => n + x.amount, 0);
  const categories = OUT_CATEGORIES.map((k) => ({ key: k, amount: summary.by_category[k] }))
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount);
  // Month of the مصروف itself, not of its payment: this is what the فرقة cost, when
  const months = byMonth(expenses.map((x) => ({ ...x, date: x.spent_on })));

  return (
    <div className="space-y-4">
      {caisseCard}

      {donations.length > 0 && (
        <Card className="overflow-hidden pb-1.5">
          <div className="flex items-baseline justify-between gap-3 px-4 pt-4 pb-1.5 sm:px-5 sm:pt-5">
            <h3 className="text-[1.0625rem] font-semibold">{t('branch.donations')}</h3>
            <p dir="ltr" className="text-[0.9375rem] font-semibold tabular-nums text-success">
              +{fmtAmount(given)}
            </p>
          </div>
          <ul className={moneyLines}>
            {donations.map((x, i) => {
              // A note says what the don was for; without one, the line is simply «Don»
              const title = x.label || t('treasury.donation');
              return (
                <MoneyRow
                  key={x.key}
                  date={x.date}
                  sub="month"
                  repeat={i > 0 && donations[i - 1].date === x.date}
                  title={title}
                  meta={[
                    // The day at the head of the line does not say its year
                    x.date.slice(0, 4) !== thisYear && x.date.slice(0, 4),
                    x.session_title && t('treasury.forSession', { title: x.session_title }),
                  ]}
                  amount={
                    <span dir="ltr" className="shrink-0 text-[0.9375rem] font-semibold tabular-nums text-success">
                      +{fmtAmount(x.amount)}
                    </span>
                  }
                  onEdit={editOf(x)}
                  editLabel={`${t('common.edit')} — ${title} ${fmtAmount(x.amount)}`}
                  to={linkOf(x)}
                />
              );
            })}
          </ul>
        </Card>
      )}

      {expenses.length > 0 && (
        <Card className="overflow-hidden pb-1.5">
          <div className="grid gap-x-10 gap-y-4 p-4 pb-0 sm:grid-cols-2 sm:p-5 sm:pb-0">
            <div>
              <h3 className="text-[0.8125rem] leading-snug text-muted-foreground">{t('branch.expensesTotal')}</h3>
              <p className={moneyFigure}>{fmtAmount(summary.total)}</p>
              <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
                {t('branch.expensesCount', { count: expenses.length })}
              </p>
              {summary.owed > 0 && (
                <p className="mt-0.5 text-[0.8125rem] font-semibold leading-snug text-warning">
                  {t('branch.expensesOwed', { amount: fmtAmount(summary.owed) })}
                </p>
              )}
            </div>
            <div className="max-sm:rounded-xl max-sm:bg-field max-sm:p-4">
              <h4 className="text-sm font-semibold sm:text-[0.8125rem]">{t('branch.expensesByCategory')}</h4>
              <dl className="mt-1.5 space-y-1 text-[0.8125rem]">
                {categories.map((c) => (
                  <div key={c.key} className="flex items-baseline justify-between gap-3">
                    <dt className="min-w-0 text-muted-foreground">{t(`treasury.cat_${c.key}`)}</dt>
                    <dd className="shrink-0 font-medium tabular-nums">{fmtAmount(c.amount)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>

          {months.map((m) => (
            <section key={m.key} aria-label={fmtMonth(m.key, lng)}>
              <MonthHeading monthKey={m.key}>
                <span dir="ltr">−{fmtAmount(m.out)}</span>
              </MonthHeading>
              <ul className={moneyLines}>
                {m.rows.map((x, i) => (
                  <MoneyRow
                    key={x.key}
                    date={x.spent_on}
                    repeat={i > 0 && m.rows[i - 1].spent_on === x.spent_on}
                    title={x.label}
                    owed={!x.paid_on}
                    meta={[
                      t(`treasury.cat_${x.category}`),
                      x.session_title && t('treasury.forSession', { title: x.session_title }),
                      x.owed_to && t(x.paid_on ? 'treasury.paidRowTo' : 'treasury.owedRowTo', { name: x.owed_to }),
                    ]}
                    amount={
                      <span dir="ltr" className="shrink-0 text-[0.9375rem] font-semibold tabular-nums">
                        {fmtAmount(x.amount)}
                      </span>
                    }
                    onEdit={editOf(x)}
                    editLabel={`${t('common.edit')} — ${x.label} ${fmtAmount(x.amount)}`}
                    to={linkOf(x)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </Card>
      )}
      {entryDialog}
    </div>
  );
}

/* ============================================================
   Page
   ============================================================ */

/** Plan status beside a فرقة's name: approved, or still a draft. On the chosen chip it takes its ink. */
function PlanMark({ plan, onInk }) {
  const { t } = useTranslation();
  if (!plan?.total) return null;
  const ok = !!plan.validation;
  const label = `${t('branch.planTitle')}: ${t(ok ? 'branch.planValidatedShort' : 'branch.planDraftShort')}`;
  return (
    <span title={label} className={cn('shrink-0', !onInk && (ok ? 'text-success' : 'text-warning'))}>
      {ok ? <IconCheck className="size-3.5" strokeWidth={2.75} /> : <IconClock className="size-3.5" strokeWidth={2.25} />}
      <span className="sr-only">{label}</span>
    </span>
  );
}

const chipClass = (on) =>
  cn(
    'focus-ring flex min-h-14 shrink-0 snap-start cursor-pointer flex-col justify-center gap-0.5 whitespace-nowrap rounded-xl px-3.5 text-start transition-[color,background-color,scale] duration-150 active:scale-[0.97]',
    on ? 'bg-foreground text-background' : 'bg-card/70 hover:bg-card'
  );
const chipName = 'flex items-center gap-1.5 text-[0.9375rem] font-semibold leading-snug';
const chipFacts = (on) => cn('text-[0.8125rem] leading-snug tabular-nums', !on && 'text-muted-foreground');

/** One فرقة in the switcher: its name and its plan, then how many they are and how present. */
function BranchChip({ b, plan, selected, onSelect }) {
  const { t, i18n } = useTranslation();
  return (
    <button type="button" aria-pressed={selected} onClick={onSelect} className={chipClass(selected)}>
      <span className={chipName}>
        <bdi>{branchName(b, i18n.language)}</bdi>
        <PlanMark plan={plan} onInk={selected} />
      </span>
      <span className={chipFacts(selected)}>
        <span className="sr-only">{t('branch.members')}: </span>
        {b.members.active}
        {b.attendance.rate != null && (
          <>
            <Sep />
            <span className="sr-only">{t('member.attendance')}: </span>
            <RateValue rate={b.attendance.rate} className={selected ? 'text-background' : undefined} />
          </>
        )}
      </span>
    </button>
  );
}

/**
 * The فرق to choose from, قسم by قسم when there are several (two of them share the same
 * names), those with nobody yet folded at the end. Slides under the thumb on a phone;
 * wraps from tablet up, where a mouse has no swipe and would never reach the last ones.
 */
function BranchSwitcher({ branches, plans, planOf, value, onSelect }) {
  const { t } = useTranslation();
  const row = useRef(null);
  const [unfolded, setUnfolded] = useState(false);
  const peopled = branches.filter((x) => x.members.active > 0);
  const empty = branches.filter((x) => !x.members.active);
  // The chosen فرقة is never the one that is hidden: a new one opens with no عنصر at all
  const forced = empty.some((x) => x.id === value);
  const manySections = new Set(branches.map((x) => x.section)).size > 1;

  // Sideways only, and only while the row is on screen: a فرقة opened by its link may sit
  // past the phone's edge, and bringing it in must not drag the page.
  useEffect(() => {
    const el = row.current?.querySelector('[aria-pressed="true"]');
    const box = el?.getBoundingClientRect();
    if (box && box.top >= 0 && box.bottom <= window.innerHeight)
      el.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [value]);

  const chips = (list) =>
    [...new Set(list.map((x) => x.section))].map((section) => (
      <div key={section} role="group" aria-label={manySections ? t(`section.${section}`) : undefined} className="shrink-0 sm:shrink">
        {manySections && (
          <p aria-hidden="true" className="mb-1.5 px-0.5 text-xs text-muted-foreground">
            {t(`section.${section}`)}
          </p>
        )}
        <div className="flex gap-2 sm:flex-wrap">
          {list
            .filter((x) => x.section === section)
            .map((x) => (
              <BranchChip key={x.id} b={x} plan={planOf(x.id)} selected={x.id === value} onSelect={() => onSelect(x.id)} />
            ))}
        </div>
      </div>
    ));

  return (
    // The scroll padding keeps the snap off the gutter: snapped to the bare edge, the
    // first chip sat flush against the screen.
    <div
      ref={row}
      role="group"
      aria-label={t('branch.pageTitle')}
      className="no-scrollbar relative -mx-(--gutter) flex snap-x scroll-px-(--gutter) items-end gap-x-4 gap-y-3 overflow-x-auto px-(--gutter) py-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
    >
      <button type="button" aria-pressed={value === 'all'} onClick={() => onSelect('all')} className={chipClass(value === 'all')}>
        <span className={chipName}>
          <IconCalendar className="size-4 shrink-0" />
          {t('branch.planAll')}
        </span>
        <span className={chipFacts(value === 'all')}>
          {plans
            ? t('branch.plansValidated', { done: plans.filter((p) => p.validation).length, total: plans.length })
            : '—'}
        </span>
      </button>
      {chips(peopled)}
      {empty.length > 0 && !forced && (
        <button type="button" aria-expanded={unfolded} onClick={() => setUnfolded((v) => !v)} className={cn(chipClass(false), 'text-muted-foreground')}>
          <span className="text-[0.9375rem] font-medium leading-snug">{t('branch.withoutMembers')}</span>
          <span className="flex items-center gap-1 text-[0.8125rem] leading-snug tabular-nums">
            {empty.length}
            <IconChevronDown className={cn('size-3.5 transition-transform duration-200', unfolded && 'rotate-180')} />
          </span>
        </button>
      )}
      {(unfolded || forced) && chips(empty)}
    </div>
  );
}

/** Name, ages and last نشاط of the selected فرقة, with what can be printed of it. */
function BranchHead({ b }) {
  const { t, i18n } = useTranslation();
  // A link only where the account may follow it: without the right, the نشاط would
  // answer «not found»
  const { can } = usePerms();
  const canSessions = can('sessions.read');
  return (
    <section aria-labelledby="branch-name" className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2
          id="branch-name"
          className="text-2xl font-semibold leading-tight tracking-[-0.022em] [overflow-wrap:anywhere] sm:text-[1.875rem]"
        >
          <bdi>{branchName(b, i18n.language)}</bdi>
        </h2>
        <p className="mt-1.5 text-[0.9375rem] leading-snug text-muted-foreground sm:text-sm">
          <span className="whitespace-nowrap">{agesLabel(b, t)}</span>
          {b.last_session && (
            <span className="[overflow-wrap:anywhere]">
              <Sep />
              {t('branch.lastSession')}:{' '}
              {/* dir="auto" isolates an Arabic title in the French line, or bidi pulls
                  the date that follows in front of it */}
              {canSessions ? (
                <Link
                  to={`/sessions/${b.last_session.id}`}
                  dir="auto"
                  className="focus-ring rounded font-medium text-foreground hover:text-primary hover:underline"
                >
                  {b.last_session.title}
                </Link>
              ) : (
                <bdi className="font-medium text-foreground">{b.last_session.title}</bdi>
              )}{' '}
              <span className="whitespace-nowrap tabular-nums">({fmtDate(b.last_session.date)})</span>
            </span>
          )}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <PeriodReportButton branchId={b.id} compact />
        <ExportPdfButton kind="branches" id={b.id} size="sm" compact />
      </div>
    </section>
  );
}

/** The قادة of the فرقة, faces first, in one row. */
function BranchTeam({ b }) {
  const { t } = useTranslation();
  // Without the right, the قائد's file would answer «not found»
  const { can } = usePerms();
  const canLeaders = can('leaders.read');
  // Empty مسؤوليات are hidden here: this page answers "who leads this فرقة", not "what is missing"
  const leaders = b.leaders.filter((l) => l.leader_id);
  return (
    <section aria-labelledby="branch-team" className="sm:rounded-2xl sm:bg-card sm:px-5 sm:py-4 sm:shadow-sm">
      <h3 id="branch-team" className="text-[0.8125rem] leading-snug text-muted-foreground">
        {t('branch.leaders')}
        {b.year && <><Sep /><bdi dir="ltr" className="tabular-nums">{b.year}</bdi></>}
      </h3>
      {leaders.length === 0 ? (
        <p className="mt-1 text-sm">{t('branch.noLeaders')}</p>
      ) : (
        <ul className="no-scrollbar relative -mx-(--gutter) mt-1.5 flex overflow-x-auto px-[calc(var(--gutter)-0.375rem)] sm:-mx-1.5 sm:grid sm:grid-cols-[repeat(auto-fill,minmax(7.75rem,1fr))] sm:overflow-visible sm:px-0">
          {leaders.map((l) => {
            const face = (
              <>
                <Avatar photo={l.photo} name={avatarName(l)} className="size-14 text-base" />
                <span className="block w-full">
                  <bdi className="block text-sm font-medium leading-snug">{memberName(l)}</bdi>
                  {l.title && <bdi className="mt-0.5 block text-xs leading-snug text-muted-foreground">{l.title}</bdi>}
                </span>
              </>
            );
            const faceClass = 'flex h-full flex-col items-center gap-2 rounded-xl px-1.5 py-1.5 text-center';
            return (
              <li key={l.id} className="w-26 shrink-0 sm:w-auto">
                {canLeaders ? (
                  <Link to={`/leaders/${l.leader_id}`} className={cn(faceClass, 'focus-ring transition-colors hover:bg-accent/60')}>
                    {face}
                  </Link>
                ) : (
                  <span className={faceClass}>{face}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The four numbers a قائد checks first, as on a عنصر's file. */
function BranchFigures({ b, period, onPeriod }) {
  const { t } = useTranslation();
  const { covered_count: covered, total } = b.matalib;
  return (
    <div>
      {/* The période of the أنشطة and présence figures (bug 13): it reads as their title */}
      <Select
        value={period}
        onChange={(e) => onPeriod(e.target.value)}
        aria-label={t('statsPeriod.label')}
        className="-ms-2.5 w-auto gap-1 border-transparent bg-transparent px-2.5 font-semibold hover:border-transparent hover:bg-accent/60 sm:h-9"
      >
        <option value="">{t('statsPeriod.thisYear')}</option>
        <option value="all">{t('statsPeriod.allTime')}</option>
      </Select>
      <Figures className="sm:mt-1.5">
        <Figure
          label={t('branch.members')}
          value={b.members.active}
          context={t('branch.sexSplit', { male: b.members.male, female: b.members.female })}
        />
        <Figure
          label={t('branch.activities')}
          value={b.sessions_count}
          context={t('branch.thisMonth', { count: b.sessions_month })}
        />
        <Figure
          label={t('branch.attendanceRate')}
          value={<RateValue rate={b.attendance.rate} />}
          context={
            <MetaParts
              parts={[
                t('member.presentN', { count: b.attendance.present }),
                t('member.absentN', { count: b.attendance.absent }),
              ]}
            />
          }
        />
        <Figure label={t('branch.matalib')} value={covered} unit={total > 0 && `/ ${total}`}>
          {total > 0 && <ProgressBar value={(covered / total) * 100} label={t('branch.matalibProgress')} />}
        </Figure>
      </Figures>
    </div>
  );
}

/**
 * Tabs of the selected فرقة. Each panel mounts on its first visit and then stays,
 * hidden: going to the أنشطة and back must not throw away a month typed but not saved.
 */
function BranchPanels({ b, tab, onTab, onPlanChange, onPlanDirty, canMoney, canFollowup }) {
  const { t, i18n } = useTranslation();
  const seen = useRef(new Set());
  seen.current.add(tab);
  const panel = (id, node) => seen.current.has(id) && <div hidden={tab !== id}>{node}</div>;

  return (
    <div className="space-y-4">
      <UnderlineTabs
        items={[
          { id: 'plan', label: t('branch.planTitle') },
          { id: 'sessions', label: t('branch.activities') },
          { id: 'groups', label: t('branch.groupsTitle') },
          { id: 'matalib', label: t('branch.matalib') },
          // Amounts: for whoever sees what was paid (a نشاط's fees, or the الصندوق)
          // عناصر للمتابعة (A2): الغيابات المتتالية و الاتصال بالأهل
          ...(canFollowup
            ? [{ id: 'followup', label: t('followup.tab') }]
            : []),
          ...(canMoney ? [{ id: 'money', label: t('branch.moneyTab') }] : []),
        ]}
        value={tab}
        onChange={onTab}
        label={branchName(b, i18n.language)}
        idPrefix="branch-tab"
        panelId="branch-panel"
      />
      <div id="branch-panel" role="tabpanel" aria-labelledby={`branch-tab-${tab}`}>
        {panel('plan', <AnnualPlan branchId={b.id} onChange={onPlanChange} onDirtyChange={onPlanDirty} />)}
        {panel('sessions', <BranchSessions branchId={b.id} />)}
        {panel('groups', <BranchGroups branchId={b.id} />)}
        {panel('matalib', <BranchMatalib b={b} />)}
        {canFollowup && panel('followup', <BranchFollowup branchId={b.id} />)}
        {canMoney && panel('money', <BranchMoney branchId={b.id} />)}
      </div>
    </div>
  );
}

function BranchesSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-live="polite">
      <Skeleton className="h-9 w-40" />
      <div className="flex gap-2 overflow-hidden">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-14 w-26 shrink-0 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-28 rounded-2xl" />
      <Skeleton className="h-24 rounded-2xl" />
      <Skeleton className="h-72 rounded-2xl" />
    </div>
  );
}

export default function Branches() {
  const { t, i18n } = useTranslation();
  const confirm = useConfirm();
  // Bug 13 : أنشطة et présence de l'année scoute en cours, ou ('all') depuis toujours
  const [statsPeriod, setStatsPeriod] = useState('');
  const res = useFetch(statsPeriod ? `/branches/overview?period=${statsPeriod}` : '/branches/overview');
  // Plan status of every فرقة, for the tiles. Optional: without it the tiles just
  // lose their mark.
  const plans = useFetch('/plans/overview');
  const [selectedId, setSelectedId] = useLocalStorage('branches.selected', null);
  const { view: onScreen, setView } = useSection();
  const [storedTab, setTab] = useLocalStorage('branches.tab', 'plan');
  const { can } = usePerms();
  const canMoney = can('sessions.read.fees') || can('treasury.read');
  // «expenses» was the money tab's name before the تبرعات joined it
  const wanted = storedTab === 'expenses' ? 'money' : storedTab;
  const canFollowup = can('members.read') && can('sessions.read');
  const tab =
    TABS.includes(wanted) && (wanted !== 'money' || canMoney) && (wanted !== 'followup' || canFollowup) ? wanted : 'plan';
  // فرقة جديدة إعدادٌ بنيوي كالأعمار و المطالب: للأدمن وحده، كما في الخادم
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [creating, setCreating] = useState(false);
  // A month typed but not saved, in the plan on screen: switching فرقة would lose it
  const planDirty = useRef(false);
  // Stable: the plan reports through it from an effect
  const onPlanDirty = useCallback((v) => {
    planDirty.current = v;
  }, []);

  // The address names the فرقة on screen (?b=): the sidebar opens one by its link, and a
  // reload lands on the same one. A new address is followed; a tile rewrites it.
  const [sp, setSp] = useSearchParams();
  const asked = sp.get('b');
  const { key: visit, state } = useLocation();
  // An address the page wrote itself asks for nothing: it says what was on screen then, and
  // the router shows it a moment later, when the page may already be on another فرقة
  const written = useNavigationType() === 'REPLACE' && !!state?.written;
  const followed = useRef(null);
  const selectRef = useRef(null);
  const writeAddress = useCallback(
    (id) =>
      setSp(
        (prev) => {
          const n = new URLSearchParams(prev);
          n.set('b', String(id));
          return n;
        },
        { replace: true, state: { written: true } }
      ),
    [setSp]
  );
  useEffect(() => {
    if (!res.data?.length) return;
    const shown = String(selectedId === 'all' ? 'all' : (res.data.find((x) => x.id === selectedId) || res.data[0]).id);
    const isNew = visit !== followed.current;
    followed.current = visit;
    if (asked === shown) return;
    // One that is not in the list (another قسم's, a deleted one) is not followed: it would
    // open the first فرقة in place of the one just chosen
    const known = asked === 'all' || res.data.some((x) => String(x.id) === asked);
    if (isNew && !written && known) selectRef.current?.(asked === 'all' ? 'all' : Number(asked));
    else writeAddress(shown);
  }, [asked, visit, written, res.data, selectedId, writeAddress]);

  if (res.loading && !res.data) return <BranchesSkeleton />;
  if (res.error)
    return <ErrorState message={t('error.loadFailed')} onRetry={res.reload} retryLabel={t('error.retry')} />;

  const newBranchButton = isAdmin && (
    <HeaderAction icon={<IconPlus strokeWidth={2.25} />} label={t('settings.newBranch')} onClick={() => setCreating(true)} />
  );
  const newBranchDialog = isAdmin && (
    <NewBranchDialog
      open={creating}
      onClose={() => setCreating(false)}
      onCreated={async (created) => {
        setCreating(false);
        // Made for the other قسم than the one on screen: follow it there. Switching
        // remounts this page, so the pick goes straight to storage for the new one.
        if (onScreen && created.section !== onScreen) {
          try {
            localStorage.setItem('branches.selected', JSON.stringify(created.id));
          } catch {
            /* the new page just opens on its first فرقة */
          }
          setView(created.section);
          return;
        }
        // Opens on the new فرقة, the one about to be set up — once the list holds it: before
        // that the page would fall back on its first one
        plans.reload({ quiet: true });
        await res.reload({ quiet: true });
        setSelectedId(created.id);
      }}
    />
  );

  const branches = res.data || [];
  if (branches.length === 0)
    return (
      <div className="space-y-5">
        <PageHeader title={t('branch.pageTitle')} description={t('branch.pageSubtitle')} beside>
          {newBranchButton}
        </PageHeader>
        <Card>
          <EmptyState icon={<IconInbox className="h-6 w-6" />} title={t('dashboard.noBranches')} />
        </Card>
        {newBranchDialog}
      </div>
    );

  // One فرقة at a time. A stale saved id (فرقة deleted) falls back to the first one.
  // 'all' = كل الخطط السنوية جنبًا إلى جنب
  const showAll = selectedId === 'all';
  const b = branches.find((x) => x.id === selectedId) || branches[0];
  const planOf = (id) => plans.data?.branches.find((p) => p.id === id);

  async function select(id) {
    if (id === (showAll ? 'all' : b.id)) return;
    if (
      planDirty.current &&
      !(await confirm({
        title: t('settings.unsaved'),
        message: t('branch.planLeaveConfirm'),
        confirmLabel: t('branch.planLeave'),
      }))
    ) {
      writeAddress(showAll ? 'all' : b.id);
      return;
    }
    planDirty.current = false;
    setSelectedId(id);
  }
  selectRef.current = select;

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('branch.pageTitle')}
        description={[
          t('branch.count', { count: branches.length }),
          t('member.rosterCount', { count: branches.reduce((n, x) => n + x.members.active, 0) }),
        ].join(t('member.listSep'))}
        beside
      >
        {newBranchButton}
      </PageHeader>

      <BranchSwitcher
        branches={branches}
        plans={plans.data?.branches}
        planOf={planOf}
        value={showAll ? 'all' : b.id}
        onSelect={select}
      />

      {showAll ? (
        <PlansOverview
          usual={new Set(branches.filter((x) => x.members.active > 0 || planOf(x.id)?.total > 0).map((x) => x.id))}
          onChange={() => plans.reload({ quiet: true })}
          onDirtyChange={onPlanDirty}
          onOpenBranch={(id) => {
            setTab('plan');
            select(id);
          }}
        />
      ) : (
        <Fragment key={b.id}>
          <BranchHead b={b} />
          <DetailSheet>
            <BranchTeam b={b} />
            <BranchFigures b={b} period={statsPeriod} onPeriod={setStatsPeriod} />
            <BranchPanels
              b={b}
              tab={tab}
              onTab={setTab}
              onPlanChange={() => plans.reload({ quiet: true })}
              onPlanDirty={onPlanDirty}
              canMoney={canMoney}
              canFollowup={canFollowup}
            />
          </DetailSheet>
        </Fragment>
      )}

      {newBranchDialog}
    </div>
  );
}
