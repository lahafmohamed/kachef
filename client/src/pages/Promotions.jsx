import { displayError } from '../lib/errors';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { SECTIONS, api } from '../api';
import { usePerms } from '../auth';
import { useFetch } from '../hooks';
import { avatarName, branchName, fmtDate, memberName } from '../utils';
import { fmtMonth } from '../lib/treasury';
import DatePicker from '../components/DatePicker';
import ExportPdfButton from '../components/ExportPdfButton';
import FilterSelect from '../components/FilterSelect';
import { PickBox } from '../components/MemberBulkBar';
import { MissingBirthDates } from '../components/MissingBirthDates';
import {
  Avatar,
  Button,
  Card,
  ChipRow,
  DayMark,
  DetailSheet,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  ITEM_LINE,
  Label,
  MetaParts,
  PageHeader,
  SegmentedControl,
  SheetTabs,
  Skeleton,
  Textarea,
  cn,
  useConfirm,
  useToast,
  IconAlert,
  IconArchive,
  IconArrow,
  IconAward,
  IconCalendar,
  IconShield,
  IconTrendingUp,
  IconUserCheck,
  IconX,
} from '../components/ui';

const today = () => new Date().toISOString().slice(0, 10);

// A scout year "2025-2026" runs September 1st to August 31st, as on the server
function scoutYearOf(iso) {
  const y = Number(String(iso).slice(0, 4));
  const start = Number(String(iso).slice(5, 7)) >= 9 ? y : y - 1;
  return `${start}-${start + 1}`;
}

// The فوج's own order, as the branches endpoint sorts it: قسم by قسم (الفتيان first), then the ladder
const rung = (b) => Math.max(0, SECTIONS.indexOf(b.section)) * 1000 + (b.sort_order ?? 0);
// By family name, as the عناصر list sorts
const familyName = (m) => `${m.last_name || ''} ${m.first_name || ''}`;

/**
 * A عنصر's name: a link to his file for who reads the عناصر. promotions.read alone does
 * not open that file — the link would end on «not found» — so the name stays plain text.
 */
function MemberLink({ canOpen, to, className, children }) {
  // dir="auto": a Latin name in the Arabic UI keeps its own order
  const name = cn(
    'inline-block max-w-full text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] sm:text-[0.9375rem]',
    className
  );
  if (!canOpen)
    return (
      <span dir="auto" className={name}>
        {children}
      </span>
    );
  return (
    <Link
      to={to}
      dir="auto"
      // The ::before takes the line of text to a thumb's 44px
      className={cn(
        'focus-ring relative rounded-sm before:absolute before:inset-x-0 before:-inset-y-3 before:content-[""] hover:text-primary hover:underline sm:before:content-none',
        name
      )}
    >
      {children}
    </Link>
  );
}

/**
 * «Louveteaux → Scouts». The arrow is only drawn: a screen reader hears the
 * sentence rather than «right arrow», which in Arabic would point the wrong way.
 */
function Transition({ from, to, struck = false }) {
  const { t } = useTranslation();
  return (
    <>
      <span className="sr-only">{t('promotion.transition', { from, to })}</span>
      <span aria-hidden="true" className={cn('inline-flex flex-wrap items-center gap-x-1.5', struck && 'line-through')}>
        <bdi>{from}</bdi>
        <IconArrow className="size-3.5 shrink-0 text-muted-foreground rtl:rotate-180" />
        <bdi className={struck ? undefined : 'text-foreground'}>{to}</bdi>
      </span>
    </>
  );
}

export default function Promotions() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const toast = useToast();
  const confirm = useConfirm();
  // View-only accounts see who is due for promotion but cannot apply it
  const { has } = usePerms();
  const editable = has('promotions.apply');
  // جوّالٌ بلغ سنّ الفرقة التالية و توقّف: يُؤرشَف بدل أن يُرفَّع، و يُعاد تفعيله من ملفّه
  const canArchive = has('members.delete');
  const canPick = editable || canArchive;
  // ترفيع fin d'année : les âges au 31 août de l'année scoute en cours. Ceux qui ne
  // seront éligibles que d'ici là s'affichent sans case — le serveur revalide à la date du jour.
  const [asOf, setAsOf] = useState('today'); // 'today' | 'yearEnd'
  const yearEnd = `${scoutYearOf(today()).slice(5)}-08-31`;
  const pending = useFetch(`/promotions/pending${asOf === 'yearEnd' ? `?ref=${yearEnd}` : ''}`);
  const history = useFetch('/promotions/history');
  // Bug 20 : طلائع d'âge qui ne correspondent plus à l'âge de leurs عناصر
  const realign = useFetch('/promotions/group-realign');
  const branches = useFetch('/branches');
  const [busy, setBusy] = useState(null); // null | 'all' | 'picked' | member id
  // '' = كل الفرق. الفلترة على الفرقة التي يخرج منها العنصر، كما يفعل الخادم حين
  // يحصر قائدًا في فرقه: الترفيع يخصّ الفرقة التي يغادرها صاحبه.
  const [branch, setBranch] = useState('');
  // Les عناصر hors tranche d'âge de leur فرقة — un lien vers la liste, à corriger à la main
  const canReadMembers = has('members.read');
  const anomalies = useFetch(`/members?missing=age_range&status=active${branch ? `&branch=${branch}` : ''}`, {
    skip: !canReadMembers,
  });
  const anomalyCount = anomalies.data?.length || 0;
  // العناصر المؤشَّرون للترفيع دفعةً واحدة
  const [picked, setPicked] = useState(() => new Set());

  // السجل يكبر كل سنة كشفية: السنة تحصره في دفعة واحدة. لا يُعرض الاختيار إلا حين
  // يضمّ السجل أكثر من سنة — قبل ذلك لا شيء يُفرَز.
  const [season, setSeason] = useState('');
  // جاهزون (بلغوا عتبة مطالب فرقتهم) أو دون العتبة: '' = الكل
  const [readiness, setReadiness] = useState('');
  // نافذة الترفيع: تاريخه (اليوم افتراضيًا، أو تاريخ سابق لترفيعٍ متأخّر)، و تحت العتبة
  // استثناء يُكتب سببه قبل الإرسال
  const [override, setOverride] = useState(null); // { ids, key, below, reason, date }
  // إلغاء ترفيع: يعود العنصر إلى فرقته السابقة
  const [reversing, setReversing] = useState(null); // { h, reason }

  const sameBranch = (id) => !branch || String(id) === String(branch);
  const inBranch = (pending.data || []).filter((p) => sameBranch(p.current_branch.id));
  const readyCount = inBranch.filter((p) => p.ready).length;
  const pendingList = inBranch.filter((p) => !readiness || (readiness === 'ready') === !!p.ready);
  // «Éligible le …» : affiché, jamais coché — la validation compte l'âge d'aujourd'hui
  const pickable = pendingList.filter((p) => !p.upcoming);
  const readyIds = pickable.filter((p) => p.ready).map((p) => p.id);
  // Bug 20 : la فرقة d'arrivée voit aussi ses ترفيعات entrants
  const branchHistory = (history.data || []).filter((h) => sameBranch(h.old_branch_id) || sameBranch(h.new_branch_id));
  const realignList = (realign.data?.branches || []).filter((r) => sameBranch(r.branch_id));
  // The years of what the فرقة filter leaves: a year from another فرقة would only
  // empty the list. A year picked under another فرقة falls back to «all» — the
  // select may be hidden by then, and the list must not stay filtered out of sight.
  const seasons = [...new Set(branchHistory.map((h) => scoutYearOf(h.promoted_at)))].sort().reverse();
  const shownSeason = seasons.includes(season) ? season : '';
  const historyList = branchHistory.filter((h) => !shownSeason || scoutYearOf(h.promoted_at) === shownSeason);
  // Newest first, as the server sends them, month by month
  const months = [];
  for (const h of historyList) {
    const key = h.promoted_at.slice(0, 7);
    if (months.at(-1)?.key !== key) months.push({ key, rows: [] });
    months.at(-1).rows.push(h);
  }
  const branchList = branches.data || [];
  const pickedIds = pickable.filter((p) => picked.has(p.id)).map((p) => p.id);
  const allPicked = pickable.length > 0 && pickedIds.length === pickable.length;

  // One heading per passage instead of the same two فرق repeated on every row,
  // in the فوج's order, then by name. The ids break ties so a passage never splits.
  const groups = [];
  const byLadder = [...pendingList].sort(
    (a, b) =>
      rung(a.current_branch) - rung(b.current_branch) ||
      a.current_branch.id - b.current_branch.id ||
      rung(a.target_branch) - rung(b.target_branch) ||
      a.target_branch.id - b.target_branch.id ||
      // الجاهزون أولًا في كل عبور، ثم من لم يبلغ العتبة
      Number(!!b.ready) - Number(!!a.ready) ||
      familyName(a).localeCompare(familyName(b))
  );
  for (const p of byLadder) {
    const key = `${p.current_branch.id}-${p.target_branch.id}`;
    if (groups[groups.length - 1]?.key !== key)
      groups.push({ key, from: p.current_branch, to: p.target_branch, items: [] });
    groups[groups.length - 1].items.push(p);
  }

  // تغيير الفرقة يمسح التأشير: اسم مؤشَّر ثم مخفيّ بالفلتر لا يُرفَّع من حيث لا يُرى
  function pickBranch(v) {
    setBranch(v);
    setPicked(new Set());
  }

  function togglePick(id) {
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // «تأشير الكل» يخصّ المعروض وحده، و هو هنا كل ما مرّ من فلتر الفرقة
  function toggleAll() {
    setPicked(allPicked ? new Set() : new Set(pickable.map((p) => p.id)));
  }
  // الاسم يذهب إلى عنوان الصفحة و منه إلى اسم ملف الـ PDF
  const branchLabel = branchName(
    branchList.find((b) => String(b.id) === String(branch)),
    lang
  );

  const oldName = (h) => (lang === 'ar' ? h.old_name_ar : h.old_name_fr);
  const newName = (h) => (lang === 'ar' ? h.new_name_ar : h.new_name_fr);
  // Earned out of the فرقة's total, as on the profile — the row only carries what was earned
  const totals = new Map(branchList.map((b) => [b.id, b.total_requirements]));
  const matalibOf = (h) => {
    const total = totals.get(h.old_branch_id);
    return total
      ? t('member.requirementsOf', { earned: h.matalib.length, total })
      : t('session.matalibCount', { count: h.matalib.length });
  };

  async function archive(ids, key) {
    const many = ids.length > 1;
    if (
      !(await confirm({
        title: t('promotion.archive'),
        message: t(many ? 'promotion.archiveConfirmMany' : 'promotion.archiveConfirmOne', { count: ids.length }),
        confirmLabel: t('promotion.archive'),
      }))
    )
      return;

    setBusy(key);
    try {
      await api.post('/members/archive', { member_ids: ids });
      setPicked((sel) => {
        const next = new Set(sel);
        for (const id of ids) next.delete(id);
        return next;
      });
      pending.reload({ quiet: true });
      toast.success(t('promotion.archived', { count: ids.length }));
    } catch (err) {
      toast.error(displayError(err));
    } finally {
      setBusy(null);
    }
  }

  function promote(ids, key) {
    const below = pendingList.filter((p) => ids.includes(p.id) && !p.ready);
    setOverride({ ids, key, below, reason: '', date: today() });
  }

  const promoteError = (code) =>
    ({
      promotion_below_threshold: t('matalib.reasonRequired'),
      promotion_date_in_future: t('promotion.dateInFuture'),
      promotion_date_before_last_move: t('promotion.dateBeforeLastMove'),
    })[code] || displayError(code);

  async function send(ids, key, overrides, date) {
    setBusy(key);
    try {
      await api.post('/promotions/validate', { member_ids: ids, overrides, promoted_at: date });
      setPicked((sel) => {
        const next = new Set(sel);
        for (const id of ids) next.delete(id);
        return next;
      });
      pending.reload({ quiet: true });
      history.reload({ quiet: true });
      realign.reload({ quiet: true });
      toast.success(t('promotion.promoted', { count: ids.length }));
    } catch (err) {
      toast.error(promoteError(err.message));
    } finally {
      setBusy(null);
    }
  }

  function confirmOverride(e) {
    e.preventDefault();
    const reason = override.reason.trim();
    if (override.below.length && !reason) return;
    if (!override.date || override.date > today()) return;
    const overrides = override.below.length
      ? Object.fromEntries(override.below.map((p) => [p.id, reason]))
      : undefined;
    const { ids, key, date } = override;
    setOverride(null);
    send(ids, key, overrides, date);
  }

  async function reverse(e) {
    e.preventDefault();
    const { h, reason } = reversing;
    setBusy(`reverse-${h.id}`);
    try {
      await api.post(`/promotions/${h.id}/reverse`, { reason: reason.trim() || undefined });
      setReversing(null);
      pending.reload({ quiet: true });
      history.reload({ quiet: true });
      realign.reload({ quiet: true });
      toast.success(t('promotion.reversedToast'));
    } catch (err) {
      toast.error(displayError(err));
    } finally {
      setBusy(null);
    }
  }

  async function applyRealign(r) {
    setBusy(`realign-${r.branch_id}`);
    try {
      const res = await api.post(`/branches/${r.branch_id}/groups/by-age`, { member_ids: r.moves.map((m) => m.id) });
      realign.reload({ quiet: true });
      toast.success(t('promotion.realigned', { count: res.moved }));
    } catch (err) {
      toast.error(displayError(err));
    } finally {
      setBusy(null);
    }
  }

  // Une promotion annulée reste visible, barrée, avec sa date et son motif
  const reversedParts = (h) =>
    h.reversed_at
      ? [
          <span className="font-semibold text-destructive">
            {t('promotion.reversedOn', { date: fmtDate(h.reversed_at.slice(0, 10)) })}
          </span>,
          h.reversal_reason,
        ]
      : [];

  // «مطالب X/Y (Z %)», in colour under the فرقة's threshold
  const progressOf = (p) =>
    p.total > 0 && (
      <span title={t('matalib.thresholdOf', { pct: p.threshold })} className={p.ready ? undefined : 'font-semibold text-warning'}>
        {t('matalib.progress', { earned: p.earned_count, total: p.total, pct: p.pct })}
      </span>
    );

  // On a phone the فرق with someone to promote come first in the row of chips
  const waiting = new Map();
  for (const p of pending.data || []) waiting.set(p.current_branch.id, (waiting.get(p.current_branch.id) || 0) + 1);
  const chips = branchList
    .map((b) => ({ value: String(b.id), label: branchName(b, lang), count: pending.data && (waiting.get(b.id) || 0) }))
    .sort((a, b) => !a.count - !b.count);

  const pickAll = canPick && pickable.length > 1 && (
    <PickBox
      checked={allPicked}
      indeterminate={pickedIds.length > 0 && !allPicked}
      onChange={toggleAll}
      label={t('promotion.selectAll', { count: pickable.length })}
    />
  );

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <PageHeader
        beside
        title={t('promotion.title')}
        description={inBranch.length > 0 ? t('promotion.pendingCount', { count: inBranch.length }) : t('promotion.subtitle')}
      >
        {pendingList.length > 0 && (
          // الفرقة رقمًا في الرابط، و 0 تعني كل الفرق — الورقة تُبنى من نفس
          // القائمة المعروضة هنا، بنفس الفلتر
          <ExportPdfButton kind="promotions" id={branch || 0} compact />
        )}
      </PageHeader>

      {/* فلتر واحد: الفرقة التي يغادرها العنصر — يحكم القائمتين معًا، الانتظار و السجل */}
      <ChipRow
        className="sm:hidden"
        label={t('member.branch')}
        value={String(branch)}
        onChange={pickBranch}
        options={[{ value: '', label: t('member.tabAll'), count: pending.data?.length }, ...chips]}
      />
      <div className="flex flex-wrap items-center gap-2">
        <FilterSelect
          value={branch}
          onChange={pickBranch}
          allLabel={t('member.allBranches')}
          ariaLabel={t('member.branch')}
          className="hidden w-auto min-w-52 rounded-xl sm:flex sm:h-10.5"
          icon={<IconShield className="opacity-60" />}
          options={branchList.map((b) => ({ value: b.id, label: branchName(b, lang) }))}
        />
        {/* Âge compté aujourd'hui, ou au 31 août : préparer les ترفيعات de la rentrée */}
        <SegmentedControl
          label={t('promotion.asOf')}
          className="flex w-full sm:w-auto sm:min-w-80"
          value={asOf}
          onChange={(v) => {
            setAsOf(v);
            setPicked(new Set());
          }}
          options={[
            { value: 'today', label: t('promotion.asOfToday') },
            { value: 'yearEnd', label: t('promotion.asOfYearEnd') },
          ]}
        />
        {branch && (
          <Button variant="ghost" size="sm" onClick={() => pickBranch('')} className="hidden sm:inline-flex">
            <IconX />
            {t('common.clearFilters')}
          </Button>
        )}
        {asOf === 'yearEnd' && (
          <p className="basis-full text-[0.8125rem] leading-snug text-muted-foreground">
            {t('promotion.asOfYearEndHint', { date: fmtDate(yearEnd) })}
          </p>
        )}
      </div>

      <DetailSheet aria-busy={pending.loading || history.loading || undefined}>
        {/* Les عناصر déjà hors de la tranche d'âge de leur فرقة : la liste, à corriger */}
        {anomalyCount > 0 && (
          <Card className="overflow-hidden max-sm:-mt-5 max-sm:mb-0">
            <Link
              to={`/members?missing=age_range${branch ? `&branch=${branch}` : ''}`}
              className="focus-ring flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-accent/40 sm:px-5"
            >
              <IconAlert className="size-5 shrink-0 text-warning" />
              <span className="min-w-0 flex-1 text-[0.8125rem] leading-snug text-muted-foreground">
                <span className="text-sm font-semibold text-foreground max-sm:block sm:me-2">{t('promotion.anomaliesTitle')}</span>
                {t('promotion.anomaliesHint', { count: anomalyCount })}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-primary">
                <span className="max-sm:sr-only">{t('promotion.anomaliesLink')}</span>
                <IconArrow className="size-4 rtl:rotate-180" />
              </span>
            </Link>
          </Card>
        )}

        <Card className="pb-1.5">
          <h2 className="sr-only">{t('promotion.pending')}</h2>
          {inBranch.length > 0 && (
            <div className="flex flex-wrap items-center">
              {/* A tab in use stays on screen, even in a فرقة where everyone is ready:
                  hidden, it would go on emptying the list with no way back */}
              {readyCount < inBranch.length || readiness ? (
                <SheetTabs
                  label={t('matalib.readiness')}
                  className="min-w-0 flex-1 max-sm:basis-full"
                  lead={pickAll}
                  value={readiness}
                  onChange={(v) => {
                    setReadiness(v);
                    setPicked(new Set());
                  }}
                  options={[
                    { value: '', label: t('matalib.all'), count: inBranch.length },
                    { value: 'ready', label: t('matalib.ready'), count: readyCount },
                    { value: 'below', label: t('matalib.below'), count: inBranch.length - readyCount },
                  ]}
                />
              ) : (
                <div className="flex min-h-13 min-w-0 flex-1 items-center gap-3 px-4 pt-2 max-sm:basis-full sm:px-5">
                  {pickAll}
                  <p aria-hidden="true" className="text-[0.9375rem] font-semibold sm:text-sm">
                    {t('promotion.pending')}
                  </p>
                </div>
              )}
              {/* A selection brings its own bar to the bottom: two «promote» buttons on
                  screen at once would compete for the same tap. On a phone it takes a full
                  line of its own rather than floating at the end of a half-empty one. */}
              {editable && readyIds.length > 0 && pickedIds.length === 0 && (
                <div className="px-4 pt-2 max-sm:basis-full sm:ps-0 sm:pe-5">
                  <Button
                    size="sm"
                    loading={busy === 'all'}
                    disabled={!!busy}
                    onClick={() => promote(readyIds, 'all')}
                    className="max-sm:w-full"
                  >
                    {busy !== 'all' && <IconTrendingUp />}
                    {readyIds.length === pickable.length
                      ? t('promotion.promoteAll', { count: readyIds.length })
                      : t('matalib.promoteReady', { count: readyIds.length })}
                  </Button>
                </div>
              )}
            </div>
          )}

          {pending.error ? (
            <div className="p-4 sm:p-5">
              <ErrorState message={t('error.loadFailed')} onRetry={pending.reload} retryLabel={t('error.retry')} />
            </div>
          ) : pending.loading ? (
            <div aria-hidden="true" className="px-4 pt-4 sm:px-5">
              <Skeleton className="mb-2 h-3.5 w-36" />
              {Array.from({ length: 4 }, (_, i) => (
                <div key={i} className="flex items-center gap-3 py-3">
                  {/* The box the loaded row will have, so the names do not shift when it lands */}
                  {canPick && <Skeleton className="mx-px size-4.5 shrink-0 rounded-[4px]" />}
                  <Skeleton className="size-10.5 shrink-0 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-3.5 w-2/5" />
                    <Skeleton className="h-3 w-3/5" />
                  </div>
                </div>
              ))}
            </div>
          ) : pendingList.length === 0 && inBranch.length > 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground sm:px-5">{t('memberForms.noMatch')}</p>
          ) : pendingList.length === 0 ? (
            <EmptyState
              icon={<IconUserCheck className="h-6 w-6" />}
              title={branch ? t('promotion.noPendingInBranch', { branch: branchLabel }) : t('promotion.noPending')}
              action={
                branch ? (
                  <Button variant="outline" onClick={() => pickBranch('')}>
                    {t('common.clearFilters')}
                  </Button>
                ) : null
              }
            >
              {branch ? t('promotion.noPendingInBranchHint') : t('promotion.noPendingHint')}
            </EmptyState>
          ) : (
            groups.map((g) => (
              <section key={g.key} aria-labelledby={`promo-${g.key}`}>
                <div className="flex items-baseline justify-between gap-3 px-4 pt-5 pb-1 sm:px-5">
                  <h3 id={`promo-${g.key}`} className="text-sm font-semibold">
                    <Transition from={branchName(g.from, lang)} to={branchName(g.to, lang)} />
                    <span className="ms-2 text-[0.8125rem] font-normal tabular-nums text-muted-foreground">{g.items.length}</span>
                  </h3>
                  {/* The threshold belongs to the فرقة: said once here, not on every row */}
                  {g.items[0].threshold > 0 && (
                    <span className="shrink-0 text-[0.8125rem] tabular-nums text-muted-foreground">
                      {t('matalib.thresholdOf', { pct: g.items[0].threshold })}
                    </span>
                  )}
                </div>
                <ul className={canPick ? '[--line-start:6.375rem] sm:[--line-start:6.625rem]' : 'sm:[--line-start:4.625rem]'}>
                  {g.items.map((p) => {
                    const name = memberName(p);
                    const on = picked.has(p.id);
                    // Éligible d'ici la fin d'année seulement : visible, pas sélectionnable
                    const rowPick = canPick && !p.upcoming;
                    return (
                      <li
                        key={p.id}
                        // The whole row ticks the box; the name still opens the profile
                        // and the buttons keep their own action
                        onClick={
                          rowPick
                            ? (e) => {
                                if (e.target.closest('a, button, label') || window.getSelection()?.toString()) return;
                                togglePick(p.id);
                              }
                            : undefined
                        }
                        className={cn(
                          ITEM_LINE,
                          'flex min-h-16 items-center gap-3 px-4 py-2 transition-colors sm:px-5',
                          rowPick && 'cursor-pointer',
                          on && rowPick ? 'bg-accent/70' : rowPick && 'hover:bg-accent/40'
                        )}
                      >
                        {rowPick && (
                          <PickBox checked={on} onChange={() => togglePick(p.id)} label={t('promotion.selectOne', { name })} />
                        )}
                        {/* The box's room, kept empty: the names stay in one column */}
                        {canPick && !rowPick && <span aria-hidden="true" className="-m-3 h-11 w-11 shrink-0" />}
                        <Avatar photo={p.photo} name={avatarName(p)} className="size-10.5" />
                        <div className="min-w-0 flex-1">
                          <MemberLink canOpen={canReadMembers} to={`/members/${p.id}`}>
                            {name}
                          </MemberLink>
                          <p className="mt-0.5 text-[0.8125rem] leading-snug tabular-nums text-muted-foreground">
                            <MetaParts
                              parts={[
                                t('common.age', { count: p.age }),
                                progressOf(p),
                                p.upcoming && p.eligible_on && t('promotion.eligibleOn', { date: fmtDate(p.eligible_on) }),
                              ]}
                            />
                          </p>
                        </div>
                        {/* On a phone the archive waits in the selection bar: with two buttons
                            on every row the names were left a few letters wide */}
                        {rowPick && canArchive && (
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            loading={busy === `archive-${p.id}`}
                            disabled={!!busy}
                            onClick={() => archive([p.id], `archive-${p.id}`)}
                            aria-label={t('promotion.archiveOne', { name })}
                            title={t('promotion.archive')}
                            className="text-muted-foreground max-sm:hidden"
                          >
                            {busy !== `archive-${p.id}` && <IconArchive />}
                          </Button>
                        )}
                        {rowPick && editable && (
                          <Button
                            size="sm"
                            variant="outline"
                            loading={busy === p.id}
                            disabled={!!busy}
                            onClick={() => promote([p.id], p.id)}
                            aria-label={t('promotion.promoteOne', { name })}
                            className="shrink-0"
                          >
                            {t('promotion.promote')}
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
        </Card>

        {/* Bug 8 : ceux que la liste ci-dessus ne peut pas voir */}
        <MissingBirthDates branch={branch} />

        {/* Bug 20 : طليعة d'âge à réajuster quand l'élément a vieilli */}
        {realignList.length > 0 && (
          <Card className="pb-1.5">
            <div className="px-4 pt-4 sm:px-5 sm:pt-5">
              <h2 className="text-[1.0625rem] font-semibold leading-snug">{t('promotion.realignTitle')}</h2>
              <p className="mt-1 text-[0.8125rem] leading-snug text-muted-foreground">{t('promotion.realignHint')}</p>
            </div>
            {realignList.map((r) => {
              const at = lang === 'ar' ? r.branch_name_ar : r.branch_name_fr;
              return (
                <section key={r.branch_id} aria-labelledby={`realign-${r.branch_id}`}>
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 pt-4 pb-1 sm:px-5">
                    <h3 id={`realign-${r.branch_id}`} className="text-sm font-semibold">
                      <bdi>{at}</bdi>
                      <span className="ms-2 text-[0.8125rem] font-normal tabular-nums text-muted-foreground">{r.moves.length}</span>
                    </h3>
                    {realign.data?.can_apply && (
                      <Button
                        size="sm"
                        variant="outline"
                        loading={busy === `realign-${r.branch_id}`}
                        disabled={!!busy}
                        onClick={() => applyRealign(r)}
                        aria-label={t('promotion.realignOne', { branch: at })}
                      >
                        {t('promotion.realignApply', { count: r.moves.length })}
                      </Button>
                    )}
                  </div>
                  <ul className="sm:[--line-start:4.625rem]">
                    {r.moves.map((m) => (
                      <li key={m.id} className={cn(ITEM_LINE, 'flex min-h-15 items-center gap-3 px-4 py-2 sm:px-5')}>
                        <Avatar photo={m.photo} name={avatarName(m)} className="size-10.5" />
                        <div className="min-w-0 flex-1">
                          <MemberLink canOpen={canReadMembers} to={`/members/${m.id}`}>
                            {memberName(m)}
                          </MemberLink>
                          <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
                            <Transition from={m.from_group_name || t('branch.groupNone')} to={m.to_group_name} />
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </Card>
        )}

        <Card className="@container pb-1.5">
          <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 pt-3 sm:px-5 sm:pt-4">
            <h2 className="text-[1.0625rem] font-semibold leading-snug">
              {t('promotion.history')}
              {historyList.length > 0 && (
                <span className="ms-2 text-[0.8125rem] font-normal tabular-nums text-muted-foreground">{historyList.length}</span>
              )}
            </h2>
            {seasons.length > 1 && (
              <FilterSelect
                value={shownSeason}
                onChange={setSeason}
                allLabel={t('promotion.allSeasons')}
                ariaLabel={t('promotion.season')}
                className="w-full sm:w-auto sm:min-w-44"
                icon={<IconCalendar className="opacity-60" />}
                options={seasons.map((s) => ({ value: s, label: s }))}
              />
            )}
          </div>

          {history.error ? (
            <div className="p-4 sm:p-5">
              <ErrorState message={t('error.loadFailed')} onRetry={history.reload} retryLabel={t('error.retry')} />
            </div>
          ) : history.loading ? (
            <div aria-hidden="true" className="px-4 pt-4 sm:px-5">
              {Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="flex items-center gap-4 py-2.5">
                  <Skeleton className="size-10 shrink-0 rounded-lg" />
                  <Skeleton className="h-3.5 flex-1" />
                </div>
              ))}
            </div>
          ) : historyList.length === 0 ? (
            <EmptyState icon={<IconAward className="h-6 w-6" />} title={t('promotion.noHistory')}>
              {t('promotion.noHistoryHint')}
            </EmptyState>
          ) : (
            months.map((m) => (
              <section key={m.key} aria-labelledby={`history-${m.key}`}>
                <h3 id={`history-${m.key}`} className="px-4 pt-5 pb-1 text-sm font-semibold sm:px-5">
                  {fmtMonth(m.key, lang)}
                </h3>
                <ul className="[--line-start:4.5rem] sm:[--line-start:5rem]">
                  {m.rows.map((h, i) => (
                    <li key={h.id} className={cn(ITEM_LINE, 'flex min-h-15 items-center gap-3 px-4 py-2 sm:gap-4 sm:px-5')}>
                      <DayMark iso={h.promoted_at} repeat={i > 0 && m.rows[i - 1].promoted_at === h.promoted_at} />
                      <div className="min-w-0 flex-1 @3xl:grid @3xl:grid-cols-[20rem_minmax(0,1fr)] @3xl:items-center @3xl:gap-x-6">
                        <div>
                          <MemberLink
                            canOpen={canReadMembers}
                            to={`/members/${h.member_id}`}
                            className={h.reversed_at && 'text-muted-foreground'}
                          >
                            {memberName(h)}
                          </MemberLink>
                        </div>
                        <p className="text-[0.8125rem] leading-snug text-muted-foreground max-@3xl:mt-0.5">
                          <MetaParts
                            parts={[
                              <Transition from={oldName(h)} to={newName(h)} struck={!!h.reversed_at} />,
                              <span className="tabular-nums" title={h.matalib.join(', ')}>
                                {matalibOf(h)}
                              </span>,
                              !!h.override && (
                                <span className={cn(!h.reversed_at && 'font-semibold text-warning')}>
                                  {t('matalib.override')}
                                </span>
                              ),
                              !!h.override && h.override_reason,
                              ...reversedParts(h),
                            ]}
                          />
                        </p>
                      </div>
                      {editable && h.reversible && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="-me-3 shrink-0 text-muted-foreground"
                          disabled={!!busy}
                          onClick={() => setReversing({ h, reason: '' })}
                          aria-label={t('promotion.reverseOne', { name: memberName(h) })}
                        >
                          {t('promotion.reverse')}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </Card>
      </DetailSheet>

      {/* شريط التأشير يلتصق بالأسفل، و يأخذ في الهاتف مكان شريط التنقّل (index.css): شريط
          واحد تحت الإبهام، و التأشير بلا زرّ ترفيع ظاهر لا معنى له */}
      {canPick && pickedIds.length > 0 && (
        <div
          data-dock=""
          className="z-10 max-lg:pointer-events-none max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-40 max-lg:px-3 max-lg:pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] lg:sticky lg:bottom-3"
        >
          <div aria-hidden="true" className="absolute inset-x-0 -top-6 bottom-0 -z-10 bg-linear-to-t from-(--bar-fade) from-55% to-transparent lg:hidden" />
          <div className="glass animate-fade-up pointer-events-auto flex items-center gap-1.5 rounded-2xl border border-border py-2 ps-1 pe-2 shadow-lg sm:gap-2 sm:ps-3 sm:pe-3">
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={!!busy}
              onClick={() => setPicked(new Set())}
              aria-label={t('common.clearSelection')}
              title={t('common.clearSelection')}
            >
              <IconX />
            </Button>
            <span role="status" className="min-w-0 flex-1 text-sm font-medium leading-snug">
              {t('promotion.selected', { count: pickedIds.length })}
            </span>
            {/* The count is said once, at the start; the buttons stay short enough
                to share one line on a phone. Their full names go to screen readers. */}
            {canArchive && (
              <Button
                size="sm"
                variant="outline"
                loading={busy === 'archive-picked'}
                disabled={!!busy}
                onClick={() => archive(pickedIds, 'archive-picked')}
                aria-label={t('promotion.archiveSelected', { count: pickedIds.length })}
              >
                {busy !== 'archive-picked' && <IconArchive className="hidden sm:block" />}
                {t('promotion.archive')}
              </Button>
            )}
            {editable && (
              <Button
                size="sm"
                loading={busy === 'picked'}
                disabled={!!busy}
                onClick={() => promote(pickedIds, 'picked')}
                aria-label={t('promotion.promoteSelected', { count: pickedIds.length })}
              >
                {busy !== 'picked' && <IconTrendingUp className="hidden sm:block" />}
                {t('promotion.promote')}
              </Button>
            )}
          </div>
        </div>
      )}

      <Dialog
        open={!!override}
        onClose={() => setOverride(null)}
        title={override?.below.length ? t('matalib.overrideTitle') : t('promotion.promote')}
        description={
          override?.below.length
            ? t('matalib.overrideHint', { count: override.below.length })
            : t(override?.ids.length > 1 ? 'promotion.confirmAll' : 'promotion.confirmOne', {
                count: override?.ids.length || 0,
              })
        }
        footer={
          override && (
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOverride(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                form="promotion-form"
                disabled={(override.below.length > 0 && !override.reason.trim()) || !override.date || override.date > today()}
              >
                <IconTrendingUp />
                {override.below.length
                  ? t('matalib.overrideConfirm', { count: override.ids.length })
                  : t('promotion.promote')}
              </Button>
            </div>
          )
        }
      >
        {override && (
          <form id="promotion-form" onSubmit={confirmOverride} className="space-y-4">
            {/* «Promouvoir 12 éléments ?» says how many, not who: the names, with where
                each one goes, before the button — the same list a قائد checks on paper */}
            {override.below.length === 0 && (
              <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded-xl bg-field px-4">
                {pendingList
                  .filter((p) => override.ids.includes(p.id))
                  .map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-2.5 text-[0.9375rem] leading-snug">
                      <bdi className="font-medium">{memberName(p)}</bdi>
                      <span className="text-[0.8125rem] text-muted-foreground">
                        <Transition from={branchName(p.current_branch, lang)} to={branchName(p.target_branch, lang)} />
                      </span>
                    </li>
                  ))}
              </ul>
            )}
            {override.below.length > 0 && (
              <>
                <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded-xl bg-field px-4">
                  {override.below.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-2.5 text-[0.9375rem] leading-snug">
                      <bdi className="font-medium">{memberName(p)}</bdi>
                      <span className="text-[0.8125rem] tabular-nums text-muted-foreground">
                        <MetaParts parts={[progressOf(p), t('matalib.thresholdOf', { pct: p.threshold })]} />
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="space-y-1.5">
                  <Label htmlFor="override-reason">{t('matalib.overrideReason')}</Label>
                  <Textarea
                    id="override-reason"
                    rows={3}
                    required
                    value={override.reason}
                    onChange={(e) => setOverride((o) => ({ ...o, reason: e.target.value }))}
                  />
                </div>
              </>
            )}
            <Field
              label={t('promotion.effectiveDate')}
              hint={t('promotion.effectiveDateHint')}
              error={override.date > today() ? t('promotion.dateInFuture') : null}
            >
              {(p) => (
                <DatePicker
                  {...p}
                  required
                  clearable={false}
                  max={today()}
                  value={override.date}
                  onChange={(e) => setOverride((o) => ({ ...o, date: e.target.value }))}
                />
              )}
            </Field>
          </form>
        )}
      </Dialog>

      <Dialog
        open={!!reversing}
        onClose={() => setReversing(null)}
        title={t('promotion.reverseTitle')}
        description={
          reversing ? t('promotion.reverseHint', { name: memberName(reversing.h), branch: oldName(reversing.h) }) : ''
        }
        footer={
          reversing && (
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setReversing(null)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" form="reverse-form" variant="destructive" loading={busy === `reverse-${reversing.h.id}`}>
                {t('promotion.reverseConfirm')}
              </Button>
            </div>
          )
        }
      >
        {reversing && (
          <form id="reverse-form" onSubmit={reverse} className="space-y-1.5">
            <Label htmlFor="reverse-reason">{t('promotion.reverseReason')}</Label>
            <Textarea
              id="reverse-reason"
              rows={2}
              value={reversing.reason}
              onChange={(e) => setReversing((r) => ({ ...r, reason: e.target.value }))}
            />
          </form>
        )}
      </Dialog>
    </div>
  );
}
