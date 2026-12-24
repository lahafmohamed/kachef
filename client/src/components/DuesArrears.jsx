import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useFetch } from '../hooks';
import { branchName, fmtAmount, fmtDate, fmtPhone, memberName } from '../utils';
import { parentPhones } from '../lib/campFile';
import { dueMonthsText } from './LeaderDues';
import { telHref, waHref } from './MemberParts';
import { arrearsMonths, groupArrears } from '../lib/arrears';
import ExportPdfButton from './ExportPdfButton';
import FilterSelect from './FilterSelect';
import {
  Button,
  Card,
  CardTitle,
  cn,
  EmptyState,
  ErrorState,
  ITEM_LINE,
  MetaParts,
  SheetTabs,
  Skeleton,
  IconCalendarCheck,
  IconChevronDown,
  IconPhone,
  IconWhatsApp,
} from './ui';

/**
 * The WhatsApp reminder to an عنصر's family: his first name, the months he owes and what
 * they come to — the same message here and on his profile. `r`: { first_name, months,
 * owed }. null without a number.
 */
export function duesReminderHref(t, lng, phone, r) {
  if (!phone || !r.months.length) return null;
  const text = t('arrears.waReminder', {
    name: r.first_name || memberName(r),
    months: arrearsMonths(r.months, lng),
    count: r.months.length,
    amount: fmtAmount(r.owed),
  });
  return `${waHref(phone)}?text=${encodeURIComponent(text)}`;
}

/** The family's WhatsApp, a 44px square like the call button beside it. */
export function WhatsAppSquare({ href, label, className }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
      className={cn(
        'focus-ring inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-whatsapp transition-colors hover:bg-whatsapp/10',
        className
      )}
    >
      <IconWhatsApp className="h-4 w-4" />
    </a>
  );
}

// A فرقة shows its five biggest debts first; the rest is a tap away
const FOLD = 5;

const rowLines = '[--line-start:1rem] sm:[--line-start:1.25rem]';

/**
 * Who owes, how much, for which months; the line leads to his months, and at its end his
 * parents are one tap away. Everybody here is late: what he owes stays in ink, or the
 * whole list would be red.
 */
function ArrearsRow({ r, t, lng }) {
  const phone = parentPhones(r)[0];
  return (
    <li className={cn(ITEM_LINE, 'flex items-center gap-1 pe-1.5 sm:pe-2.5')}>
      <Link
        to={`/members/${r.id}?tab=dues`}
        className="focus-ring group flex min-h-15 min-w-0 flex-1 items-center gap-3 py-2.5 ps-4 transition-colors focus-visible:[outline-offset:-2px]! sm:ps-5"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] group-hover:text-primary sm:text-[0.9375rem]">
            <bdi>{memberName(r)}</bdi>
          </span>
          <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">
            <MetaParts
              parts={[
                t('arrears.monthsChip', { count: r.months.length }),
                dueMonthsText(r.months, lng, 'short'),
                r.group_name,
                r.last_paid_on ? t('arrears.lastPaid', { date: fmtDate(r.last_paid_on) }) : t('arrears.neverPaid'),
              ]}
            />
          </span>
        </span>
        <span className="shrink-0 text-[0.9375rem] font-semibold tabular-nums">{fmtAmount(r.owed)}</span>
      </Link>
      {/* Its width is kept without a number too: every amount ends on the same edge */}
      <span className="flex w-22 shrink-0">
        {phone && (
          <>
            <a
              href={telHref(phone.number)}
              aria-label={t('arrears.callParent', { name: memberName(r), number: fmtPhone(phone.number) })}
              title={fmtPhone(phone.number)}
              className="focus-ring inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-primary transition-colors hover:bg-accent"
            >
              <IconPhone />
            </a>
            <WhatsAppSquare
              href={duesReminderHref(t, lng, phone.number, r)}
              label={t('arrears.remindParent', { name: memberName(r), number: fmtPhone(phone.number) })}
            />
          </>
        )}
      </span>
    </li>
  );
}

function ArrearsGroup({ g, t, lng }) {
  const [all, setAll] = useState(false);
  const shown = all ? g.rows : g.rows.slice(0, FOLD);
  return (
    <section aria-label={branchName(g, lng)}>
      {/* Its name stays in view while its عناصر go by */}
      <div className="sticky top-0 z-10 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 bg-card px-4 pt-5 pb-1 sm:px-5">
        <h3 className="text-sm font-semibold">
          <bdi>{branchName(g, lng)}</bdi>
        </h3>
        <p className="text-[0.8125rem] tabular-nums text-muted-foreground">
          {t('arrears.groupLine', { count: g.rows.length, amount: fmtAmount(g.amount) })}
        </p>
      </div>
      <ul className={rowLines}>
        {shown.map((r) => (
          <ArrearsRow key={r.id} r={r} t={t} lng={lng} />
        ))}
      </ul>
      {g.rows.length > FOLD && (
        <Button
          variant="ghost"
          size="sm"
          className="mx-1 text-primary sm:mx-2"
          onClick={() => setAll(!all)}
          aria-expanded={all}
        >
          {all ? t('arrears.showLess') : t('arrears.showAll', { count: g.rows.length - FOLD })}
        </Button>
      )}
    </section>
  );
}

/**
 * Cotisations en retard (G1), par فرقة: who owes which months, how much, when he last
 * paid, and his parents' number one tap away — the treasurer's calling sheet, exported
 * as PDF or Excel. The عناصر archived with a debt stay below, folded: their debt no
 * longer disappears with them.
 */
export default function DuesArrearsCard() {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const [branch, setBranch] = useState('');
  const [year, setYear] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  // '' : en retard (un mois passé non réglé) ; '1' : aussi qui ne doit que ce mois-ci
  const [current, setCurrent] = useState('');
  const query = new URLSearchParams(Object.entries({ year, current }).filter(([, v]) => v)).toString();
  const res = useFetch(`/member-dues/arrears${query ? `?${query}` : ''}`);
  const data = res.data;

  if (res.error)
    return <ErrorState message={t('error.loadFailed')} onRetry={res.reload} retryLabel={t('error.retry')} />;
  if (res.loading && !data)
    return (
      <Card aria-busy="true" className="space-y-5 p-4 sm:p-5">
        <Skeleton className="h-5 w-48" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        ))}
      </Card>
    );

  const allGroups = groupArrears(data.members);
  const keep = (r) => !branch || String(r.branch_id) === branch;
  const groups = allGroups.filter((g) => !branch || String(g.id) === branch);
  const rows = data.members.filter(keep);
  const archived = data.archived.filter(keep);
  const amount = rows.reduce((n, r) => n + r.owed, 0);
  const archivedAmount = archived.reduce((n, r) => n + r.owed, 0);
  const first = 2026;
  const last = Number(data.current_month.slice(0, 4));
  const years = Array.from({ length: last - first + 1 }, (_, i) => String(last - i));
  // Branch choices: every فرقة with a debt, active or archived
  const choices = [
    ...new Map(
      [...data.members, ...data.archived].map((r) => [
        r.branch_id,
        { id: r.branch_id, name_fr: r.branch_name_fr, name_ar: r.branch_name_ar },
      ])
    ).values(),
  ];

  return (
    <Card className="pb-2">
      <div className="flex items-start justify-between gap-3 px-4 pt-3 sm:px-5">
        <div className="min-w-0 pt-2 sm:pt-1.5">
          <CardTitle>{t('arrears.title')}</CardTitle>
          <p className="mt-0.5 text-[0.8125rem] tabular-nums text-muted-foreground">
            {rows.length
              ? t('arrears.summary', { count: rows.length, amount: fmtAmount(amount) })
              : t('arrears.noneShort')}
          </p>
        </div>
        <ExportPdfButton
          kind="dues-arrears"
          id={branch || 0}
          query={query}
          compact
          size="sm"
          className="shrink-0"
        />
      </div>
      <div className="sm:flex sm:items-center sm:gap-3 sm:pe-5">
        <SheetTabs
          className="pt-1 sm:min-w-0 sm:flex-1"
          label={t('arrears.title')}
          value={current}
          onChange={setCurrent}
          options={[
            { value: '', label: t('arrears.filterLate') },
            { value: '1', label: t('arrears.filterAllOwed') },
          ]}
        />
        {(choices.length > 1 || years.length > 1) && (
          <div className="flex gap-2 px-4 pt-1.5 sm:px-0">
            {choices.length > 1 && (
              <FilterSelect
                ariaLabel={t('member.branch')}
                value={branch}
                onChange={setBranch}
                allLabel={t('arrears.allBranches')}
                options={choices.map((g) => ({ value: String(g.id), label: branchName(g, lng) }))}
                className="min-w-0 flex-1 sm:h-9 sm:w-52 sm:flex-none"
              />
            )}
            {years.length > 1 && (
              <FilterSelect
                ariaLabel={t('dues.year')}
                value={year}
                onChange={setYear}
                allLabel={t('arrears.allYears')}
                options={years.map((y) => ({ value: y, label: y }))}
                className="w-40 shrink-0 sm:h-9"
              />
            )}
          </div>
        )}
      </div>
      <div className={cn('transition-opacity', res.loading && 'opacity-60')}>
        {rows.length === 0 ? (
          <EmptyState icon={<IconCalendarCheck className="h-6 w-6" />} title={t('arrears.none')}>
            {t('arrears.noneHint', { amount: fmtAmount(data.rate) })}
          </EmptyState>
        ) : (
          groups.map((g) => <ArrearsGroup key={g.id} g={g} t={t} lng={lng} />)
        )}
      </div>
      {archived.length > 0 && (
        <div className="mt-3 border-t border-border pt-2">
          <button
            type="button"
            aria-expanded={showArchived}
            onClick={() => setShowArchived(!showArchived)}
            className="focus-ring flex min-h-15 w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-start transition-colors hover:bg-accent/40 focus-visible:[outline-offset:-2px]! sm:px-5"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[0.9375rem] font-medium leading-snug">{t('arrears.archivedTitle')}</span>
              <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">
                {t('arrears.archivedLine', { count: archived.length, amount: fmtAmount(archivedAmount) })}
              </span>
            </span>
            <IconChevronDown
              className={cn('shrink-0 text-muted-foreground transition-transform duration-200', showArchived && 'rotate-180')}
            />
          </button>
          {showArchived && (
            <ul className={rowLines}>
              {archived.map((r) => (
                <ArrearsRow key={r.id} r={r} t={t} lng={lng} />
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}
