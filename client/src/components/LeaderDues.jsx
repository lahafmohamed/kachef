import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { useFetch } from '../hooks';
import { avatarName, fmtAmount, fmtDate, memberName } from '../utils';
import { toDate } from '../lib/date';
import { personMatches } from '../lib/nameSearch';
import FilterSelect from './FilterSelect';
import SearchInput from './SearchInput';
import {
  Avatar,
  Card,
  CardTitle,
  cn,
  EmptyState,
  ErrorState,
  Figure,
  MetaParts,
  ROW_LINE,
  SheetTabs,
  Skeleton,
  useConfirm,
  useToast,
  IconCheck,
  IconCoins,
  IconSearch,
} from './ui';

// ar-LB gives the Levantine month names (أيلول، تشرين...) the فوج actually uses
const intlLocale = (lng) => (lng === 'ar' ? 'ar-LB-u-nu-latn' : 'fr-FR');
export const fmtDueMonth = (month, lng, style = 'short') =>
  new Intl.DateTimeFormat(intlLocale(lng), { month: style }).format(toDate(`${month}-01`));

// No-break spaces: «تشرين الأول 2026» never splits across two lines
const monthLabel = (m, lng, style = 'long') => `${fmtDueMonth(m, lng, style)} ${m.slice(0, 4)}`.replace(/ /g, '\u00a0');

/** «octobre, novembre, décembre 2026»: the months owed, each year said once, after its last */
export const dueMonthsText = (months, lng, style) =>
  months
    .map((m, i) => (months[i + 1]?.startsWith(m.slice(0, 4)) ? fmtDueMonth(m, lng, style) : monthLabel(m, lng, style)))
    .join(lng === 'ar' ? '، ' : ', ');

/**
 * Un-marking a paid month erases a payment someone recorded: a slip of the finger on a
 * phone must not do it unseen. true when confirmed. `who`: the قائد's name in a table.
 */
const confirmUnpay = (confirm, t, lng, month, paid, who) =>
  confirm({
    title: t('dues.unpayTitle'),
    message: [
      who,
      t('dues.unpayBody', { month: `${fmtDueMonth(month, lng, 'long')} ${month.slice(0, 4)}`, amount: fmtAmount(paid.amount) }),
    ]
      .filter(Boolean)
      .join(' — '),
    confirmLabel: t('dues.unpayAction'),
  });

/** Months already owed: reached, and not before the dues started. */
export const dueMonths = (months, currentMonth, startMonth) =>
  months.filter((m) => m >= startMonth && m <= currentMonth);

// What a month looks like, without counting on colour alone: paid, filled and ticked; paid
// in part, filled as far as what was given; owed, a red dot; not owed — ahead, or before the
// dues began — empty
const owedDot = 'rounded-full bg-destructive';
const partFill = 'absolute inset-y-0 start-0 bg-primary/25';

/**
 * One month of one قائد's or عنصر's dues. `paid`: what was given for it — a قائد's month
 * is always whole, an عنصر's may be a part of it (`full: false`), shown with its amount.
 * A month not reached yet is still payable (an advance) but reads quieter than one that
 * is owed. A tap toggles the month paid (`onToggle`) — or, where months are picked
 * rather than ticked (`selected` given), picks it. `tile`: a wide cell that says its own
 * month, outside the table and its column headings; `current`: this month, under the sun.
 */
export function DueCell({ month, paid, owed, editable, onToggle, lng, t, name, selected, tile = false, current = false }) {
  const full = !!paid && paid.full !== false;
  const part = paid && !full ? paid.amount : null;
  const label = `${fmtDueMonth(month, lng, 'long')} ${month.slice(0, 4)} — ${
    full
      ? t('dues.paid')
      : part
        ? t('dues.partPaid', { amount: fmtAmount(part), left: fmtAmount(paid.left) })
        : owed
          ? t('dues.unpaid')
          : t('dues.notDue')
  }`;
  // Who wrote it, and an عنصر's payment taken in a نشاط also says which one
  const lines = paid?.payments
    ? paid.payments.map((p) =>
        [fmtAmount(p.amount), p.session_title || fmtDate(p.paid_on), p.recorded_by && t('treasury.recordedBy', { name: p.recorded_by })]
          .filter(Boolean)
          .join(' · ')
      )
    : paid
      ? [t('dues.recordedBy', { name: paid.recorded_by || '—', amount: fmtAmount(paid.amount) }), paid.session_title]
      : [];
  const title = [label, ...lines].filter(Boolean).join('\n');
  const cls = cn(
    'relative flex items-center justify-center overflow-hidden transition-[color,background-color,box-shadow,scale] duration-150',
    // 44px on phones, like every tap target; 36px once a pointer screen allows it
    tile
      ? 'h-15 w-full flex-col gap-1.5 rounded-xl px-1 text-[0.8125rem] font-medium leading-tight'
      : 'size-11 rounded-xl sm:size-9 sm:rounded-lg',
    full ? 'bg-primary text-primary-foreground' : 'bg-field',
    !paid && !owed && 'text-muted-foreground',
    selected && 'ring-2 ring-foreground ring-offset-2 ring-offset-card'
  );
  const mark = full ? (
    <IconCheck className="size-4" strokeWidth={2.5} />
  ) : part ? (
    <span className="relative text-xs font-semibold tabular-nums">{fmtAmount(part, { unit: false })}</span>
  ) : (
    owed && <span className={cn('size-2', owedDot)} />
  );
  const content = (
    <>
      {part && <span className={partFill} style={{ width: `${Math.round((part / (part + paid.left)) * 100)}%` }} />}
      {tile && (
        <span className="relative whitespace-nowrap">
          {fmtDueMonth(month, lng)}
          {current && <span className="absolute -end-2.5 -top-0.5 size-1.5 rounded-full bg-sun" />}
        </span>
      )}
      {tile ? <span className="flex h-4 items-center">{mark}</span> : mark}
    </>
  );
  if (!editable)
    return (
      <span className={cls} title={title} role="img" aria-label={label}>
        {content}
      </span>
    );
  return (
    <button
      type="button"
      onClick={onToggle}
      title={title}
      aria-pressed={selected === undefined ? full : selected}
      aria-label={name ? `${name} — ${label}` : label}
      className={cn(cls, 'focus-ring cursor-pointer active:scale-[0.95]', full ? 'hover:bg-primary-hover' : 'hover:bg-accent')}
    >
      {content}
    </button>
  );
}

/** What each look of a month means, drawn as the months are. `partial`: an عنصر may pay a part. */
function DuesLegend({ partial = false, t, className }) {
  const swatch = 'relative flex size-4.5 shrink-0 items-center justify-center overflow-hidden rounded-[0.375rem]';
  return (
    <ul className={cn('flex flex-wrap gap-x-3.5 gap-y-1.5 text-[0.8125rem] leading-snug text-muted-foreground', className)}>
      <li className="flex items-center gap-1.5">
        <span className={cn(swatch, 'bg-primary text-primary-foreground')}>
          <IconCheck className="size-3" strokeWidth={3} />
        </span>
        {t('dues.paid')}
      </li>
      {partial && (
        <li className="flex items-center gap-1.5">
          <span className={cn(swatch, 'bg-field')}>
            <span className={cn(partFill, 'w-1/2')} />
          </span>
          {t('dues.part')}
        </li>
      )}
      <li className="flex items-center gap-1.5">
        <span className={cn(swatch, 'bg-field')}>
          <span className={cn('size-1.5', owedDot)} />
        </span>
        {t('dues.unpaid')}
      </li>
      <li className="flex items-center gap-1.5">
        <span className={cn(swatch, 'bg-field')} />
        {t('dues.notDue')}
      </li>
    </ul>
  );
}

/** The year picker shared by the table and the قائد's own card. */
export function DuesYearSelect({ years, value, onChange, t }) {
  return (
    <FilterSelect
      value={value}
      onChange={onChange}
      options={years.map((y) => ({ value: y, label: y }))}
      ariaLabel={t('dues.year')}
      className="w-auto shrink-0 tabular-nums"
    />
  );
}

/**
 * اشتراك القادة الشهري: كل قائد × أشهر السنة الكشفية الاثنا عشر (أيلول ← آب).
 * الخانة الممتلئة شهر مدفوع، و النقطة الحمراء شهر حلّ و لم يُدفع، و الفارغة شهر لم يأتِ بعد.
 */
export default function LeaderDues() {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const toast = useToast();
  const confirm = useConfirm();
  const [year, setYear] = useState('');
  const [query, setQuery] = useState('');
  const [show, setShow] = useState('');
  const res = useFetch(`/leader-dues${year ? `?year=${encodeURIComponent(year)}` : ''}`);
  const data = res.data;
  // A phone shows three months of the twelve: open the grid on the current one,
  // not on janvier. Once per year shown, so a tap on a cell never moves it.
  const revealCurrent = useCallback(
    (el) => {
      const th = el?.querySelector('[data-current]');
      if (!th) return;
      const box = el.getBoundingClientRect();
      const r = th.getBoundingClientRect();
      const rtl = getComputedStyle(el).direction === 'rtl';
      const past = rtl ? r.left - box.left : r.right - box.right;
      if (rtl ? past < 0 : past > 0) el.scrollLeft += past;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [res.data?.year]
  );

  if (res.error)
    return <ErrorState message={t('error.loadFailed')} onRetry={res.reload} retryLabel={t('error.retry')} />;
  if (res.loading && !data)
    return (
      <div className="space-y-5" aria-busy="true">
        <Skeleton className="h-52 rounded-2xl sm:h-26" />
        <Skeleton className="h-96 rounded-2xl" />
      </div>
    );

  const { months, monthly, current_month: currentMonth } = data;
  const owedMonths = dueMonths(months, currentMonth, data.start_month);
  const rows = data.leaders.map((l) => {
    const paidCount = months.filter((m) => l.paid[m]).length;
    const late = l.status === 'active' ? owedMonths.filter((m) => !l.paid[m]).length : 0;
    return { ...l, paidCount, late };
  });
  const found = rows.filter((l) => personMatches(query, l));
  const ofKind = (kind) => found.filter((l) => (kind === 'late' ? l.late > 0 : kind === 'ok' ? l.late === 0 : true));
  const shown = ofKind(show);

  const collected = rows.reduce((n, l) => n + Object.values(l.paid).reduce((s, p) => s + (p.amount || 0), 0), 0);
  const active = rows.filter((l) => l.status === 'active');
  const lateLeaders = active.filter((l) => l.late > 0).length;
  // Each month at its own rate (G1): a new rate leaves the months before it alone
  const rateOf = (m) => data.month_rates?.[m] ?? monthly;
  const owedTotal = active.reduce(
    (n, l) => n + (l.status === 'active' ? owedMonths.filter((m) => !l.paid[m]).reduce((s, m) => s + rateOf(m), 0) : 0),
    0
  );

  async function toggle(leader, month) {
    const wasPaid = !!leader.paid[month];
    if (wasPaid && !(await confirmUnpay(confirm, t, lng, month, leader.paid[month], memberName(leader)))) return;
    const patch = (paid) =>
      res.setData((d) => ({
        ...d,
        leaders: d.leaders.map((l) =>
          l.id === leader.id ? { ...l, paid: { ...l.paid, [month]: paid || undefined } } : l
        ),
      }));
    patch(wasPaid ? null : { amount: rateOf(month), recorded_by: null });
    try {
      const r = await api.put(`/leaders/${leader.id}/dues/${month}`, { paid: !wasPaid });
      patch(r.paid);
    } catch (err) {
      patch(wasPaid ? leader.paid[month] : null);
      toast.error(err.message);
    }
  }

  const plainOnPhone = 'max-sm:bg-transparent max-sm:p-0';

  return (
    <div className="space-y-5">
      {/* Without a tile each on a phone: the فوج's millions did not fit in one */}
      <Card className="grid grid-cols-2 gap-x-4 gap-y-5 p-4 sm:flex sm:gap-0 sm:divide-x sm:divide-border sm:p-0">
        <Figure
          className={plainOnPhone}
          label={t('dues.monthly')}
          value={fmtAmount(monthly)}
          context={
            <MetaParts
              parts={[
                t('dues.perYear', { amount: fmtAmount(monthly * 12) }),
                t('dues.since', { month: monthLabel(data.start_month, lng) }),
              ]}
            />
          }
        />
        <Figure className={plainOnPhone} label={t('dues.collected')} value={fmtAmount(collected)} context={data.year} />
        <Figure
          className={plainOnPhone}
          label={t('dues.owed')}
          value={<span className={cn(owedTotal > 0 && 'text-destructive')}>{fmtAmount(owedTotal)}</span>}
          context={t('dues.owedHint')}
        />
        <Figure
          className={plainOnPhone}
          label={t('dues.lateLeaders')}
          value={lateLeaders}
          unit={`/ ${active.length}`}
          context={t('dues.upToDate', { count: active.length - lateLeaders })}
        />
      </Card>

      <div className="flex items-center gap-2">
        <SearchInput
          value={query}
          onChange={setQuery}
          autoFocusHotkey={false}
          placeholder={t('session.searchLeader')}
          className="min-w-0"
        />
        <DuesYearSelect years={data.years} value={data.year} onChange={setYear} t={t} />
      </div>

      <Card className="overflow-clip pb-4">
        <SheetTabs
          label={t('dues.filter')}
          value={show}
          onChange={setShow}
          options={[
            { value: '', label: t('dues.filterAll') },
            { value: 'late', label: t('dues.filterLate') },
            { value: 'ok', label: t('dues.filterOk') },
          ].map((o) => ({ ...o, count: ofKind(o.value).length }))}
        />
        {shown.length === 0 ? (
          <EmptyState
            icon={rows.length ? <IconSearch className="h-6 w-6" /> : <IconCoins className="h-6 w-6" />}
            title={t(rows.length ? 'common.noResults' : 'dues.empty')}
          >
            {rows.length ? t('common.noResultsHint') : null}
          </EmptyState>
        ) : (
          <div ref={revealCurrent} className={cn('no-scrollbar overflow-x-auto transition-opacity', res.loading && 'opacity-60')}>
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr className="text-[0.8125rem] text-muted-foreground">
                  {/* A pixel past the edge: on it, a cell sliding under showed through */}
                  <th className="sticky -start-px z-10 bg-card px-4 py-2.5 text-start font-medium sm:px-5">
                    {t('leader.leadersList')}
                  </th>
                  {months.map((m) => (
                    <th
                      key={m}
                      scope="col"
                      data-current={m === currentMonth || undefined}
                      className={cn('px-1 py-2.5 text-center font-medium', m === currentMonth && 'text-foreground')}
                    >
                      <span className="relative">
                        {fmtDueMonth(m, lng)}
                        {m === currentMonth && <span className="absolute -end-2 top-0 size-1.5 rounded-full bg-sun" />}
                      </span>
                    </th>
                  ))}
                  <th className="px-4 py-2.5 text-end font-medium whitespace-nowrap sm:px-5">{t('dues.paidMonths')}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((l) => (
                  <tr key={l.id} className="group">
                    <th
                      scope="row"
                      className={cn(ROW_LINE, 'sticky -start-px z-10 bg-card ps-4 pe-2 text-start font-normal before:start-4 sm:ps-5 sm:before:start-5')}
                    >
                      {/* A whole name, on two lines if it takes them: on a phone the face would
                          leave it a third of the column */}
                      <Link
                        to={`/leaders/${l.id}`}
                        className="focus-ring flex min-h-13 w-28 items-center gap-3 rounded-md py-1.5 hover:text-primary sm:w-auto sm:min-w-44"
                      >
                        <Avatar photo={l.photo} name={avatarName(l)} className="size-9 max-sm:hidden" />
                        <span className="min-w-0">
                          <bdi className="block text-[0.9375rem] font-medium leading-snug [overflow-wrap:anywhere] sm:text-sm">
                            {memberName(l)}
                          </bdi>
                          {l.status !== 'active' && (
                            <span className="block text-[0.8125rem] text-muted-foreground">{t('leader.statusInactive')}</span>
                          )}
                        </span>
                      </Link>
                    </th>
                    {months.map((m) => (
                      <td key={m} className={cn(ROW_LINE, 'px-1')}>
                        <div className="flex justify-center">
                          <DueCell
                            month={m}
                            paid={l.paid[m]}
                            owed={owedMonths.includes(m) && l.status === 'active'}
                            editable
                            onToggle={() => toggle(l, m)}
                            lng={lng}
                            t={t}
                            name={memberName(l)}
                          />
                        </div>
                      </td>
                    ))}
                    <td className={cn(ROW_LINE, 'whitespace-nowrap px-4 text-end tabular-nums before:end-4 sm:px-5 sm:before:end-5')}>
                      <span className="text-[0.9375rem] font-semibold sm:text-sm">{l.paidCount}/12</span>
                      {l.late > 0 ? (
                        <span className="block text-[0.8125rem] text-muted-foreground">
                          {t('dues.lateCount', {
                            count: l.late,
                            amount: fmtAmount(owedMonths.filter((m) => !l.paid[m]).reduce((s, m) => s + rateOf(m), 0)),
                          })}
                        </span>
                      ) : (
                        <span className="block text-[0.8125rem] font-medium text-success">{t('dues.ok')}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="mt-3 space-y-2 border-t border-border px-4 pt-4 sm:px-5">
          <DuesLegend t={t} />
          <p className="text-[0.8125rem] leading-snug text-muted-foreground">{t('dues.tapHint')}</p>
        </div>
      </Card>
    </div>
  );
}

/**
 * The dues of one قائد: what he has paid, what he still owes, and the 12 months of the
 * year picked. `endpoint` is '/me/dues' on his own home page, `/leaders/:id/dues`
 * on a profile. Only who holds leaders.dues can tick a month.
 */
export function LeaderDuesCard({ endpoint, compact = false }) {
  const { t } = useTranslation();
  return (
    <DuesCard
      endpoint={endpoint}
      title={t(compact ? 'dues.mine' : 'dues.title')}
      writeUrl={(data, month) => `/leaders/${data.leader_id}/dues/${month}`}
    />
  );
}

/**
 * A قائد's monthly dues, read from `endpoint`: paid so far, still owed, and the 12 months
 * of the year picked, each a tap away from paid or not. `writeUrl(data, month)` is where
 * a tap is saved. `bare`: no card and no heading, inside something that has them.
 */
export function DuesCard({ endpoint, title, writeUrl, bare = false }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const [year, setYear] = useState('');
  const res = useFetch(`${endpoint}${year ? `?year=${encodeURIComponent(year)}` : ''}`);
  const data = res.data;
  if (res.error)
    return <ErrorState message={t('error.loadFailed')} onRetry={res.reload} retryLabel={t('error.retry')} />;
  if (res.loading && !data) return <Skeleton className="h-72 rounded-2xl" />;
  // Account not tied to a قائد: nothing to show on the home page
  if (!data) return null;

  async function toggle(month) {
    const was = data.paid[month] || null;
    if (was && !(await confirmUnpay(confirm, t, i18n.language, month, was))) return;
    const set = (p, sum) =>
      res.setData((d) => ({ ...d, paid: { ...d.paid, [month]: p || undefined }, summary: sum || d.summary }));
    set(was ? null : { amount: data.month_rates?.[month] ?? data.monthly, recorded_by: null });
    try {
      const r = await api.put(writeUrl(data, month), { paid: !was });
      set(r.paid, r.summary);
    } catch (err) {
      set(was);
      toast.error(err.message);
    }
  }

  return <DuesBody data={data} title={title} bare={bare} onYear={setYear} onCell={data.can_edit ? toggle : null} />;
}

/**
 * One person's monthly dues as read from the server — a قائد's or an عنصر's: paid so
 * far, still owed, and the 12 months of the year, each a tap (`onCell(month)`) away
 * from whatever the caller does with it; no `onCell`, the months only read. `selected`:
 * the month picked, where months are picked rather than ticked. `children` come under
 * the heading. `bare`: no card and no heading, inside a dialog that has them.
 */
export function DuesBody({ data, title, bare = false, onYear, onCell = null, selected, children }) {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const { months, monthly, current_month: currentMonth, paid, summary } = data;
  // An عنصر no longer active is asked only for the months up to his archiving (G1),
  // and an exempted month for nothing: the server says which months are owed
  const inactive = data.active === false;
  const owed = data.owed_months ?? (inactive ? [] : dueMonths(months, currentMonth, data.start_month));
  const personal = data.personal_rate;
  // A month paid in part is not paid yet
  const paidCount = months.filter((m) => paid[m] && paid[m].full !== false).length;
  const paidThisYear = months.reduce((n, m) => n + (paid[m]?.amount || 0), 0);
  const unpaid = summary.unpaid_months;
  // The months below are boxes already: the two figures over them stand bare
  const plain = 'bg-transparent p-0 sm:p-0';

  const Wrapper = bare ? 'div' : Card;
  return (
    <Wrapper className={cn('space-y-5', !bare && 'p-4 sm:p-5')}>
      {/* The text wraps before the year picker leaves its line */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {!bare && <CardTitle>{title}</CardTitle>}
          <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
            <MetaParts
              parts={[
                personal?.amount === 0
                  ? t('arrears.exemptShort')
                  : t(personal ? 'arrears.personalShort' : 'dues.monthlyShort', { amount: fmtAmount(monthly) }),
                // An عنصر who joined later owes from his own first month
                data.member_id && !inactive && t('dues.since', { month: monthLabel(data.start_month, lng) }),
              ]}
            />
          </p>
        </div>
        <DuesYearSelect years={data.years} value={data.year} onChange={onYear} t={t} />
      </div>
      {inactive && (
        <p className="text-sm text-muted-foreground">
          {data.archived_month && summary.owed_total > 0
            ? t('arrears.archivedOwes', { month: monthLabel(data.archived_month, lng) })
            : t('dues.inactive')}
        </p>
      )}
      {children}

      {/* Ce que le قائد cherche d'abord : a-t-il encore quelque chose à payer ? */}
      <div className="grid max-w-xl grid-cols-2 gap-x-6">
        <Figure
          className={plain}
          label={t('dues.paidIn', { year: data.year })}
          value={fmtAmount(paidThisYear)}
          context={<MetaParts parts={[`${paidCount}/12`, t('dues.paidTotal', { amount: fmtAmount(summary.paid_total) })]} />}
        />
        <Figure
          className={plain}
          label={t('dues.stillOwed')}
          value={
            <span className={summary.owed_total > 0 ? 'text-destructive' : 'text-success'}>
              {summary.owed_total > 0 ? fmtAmount(summary.owed_total) : t('dues.ok')}
            </span>
          }
          context={
            unpaid.length > 0
              ? t('dues.monthsUnpaid', { count: unpaid.length })
              : t('dues.nothingOwed', { month: monthLabel(currentMonth, lng) })
          }
        />
      </div>

      {/* As many across as the card or the dialog holds, the names of the months whole */}
      <div className="@container space-y-3">
        <ul className="grid grid-cols-4 gap-2 @md:grid-cols-6 @4xl:grid-cols-12">
          {months.map((m) => (
            <li key={m}>
              <DueCell
                month={m}
                paid={paid[m]}
                owed={owed.includes(m)}
                editable={!!onCell}
                onToggle={() => onCell(m)}
                lng={lng}
                t={t}
                name=""
                selected={selected === undefined ? undefined : selected === m}
                tile
                current={m === currentMonth}
              />
            </li>
          ))}
        </ul>
        <DuesLegend partial={!!data.member_id} t={t} />
      </div>

      {unpaid.length > 0 && (
        <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
          <span className="font-medium text-foreground">{t('dues.unpaidList')}</span> {dueMonthsText(unpaid, lng, 'long')}
        </p>
      )}
    </Wrapper>
  );
}
