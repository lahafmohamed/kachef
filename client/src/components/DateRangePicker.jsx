import { lazy, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Popover, PopoverContent, PopoverTrigger } from './shadcn/popover';
import { Button, IconArrow, IconCalendar, IconX, Skeleton, cn } from './ui';
import { fmtDate } from '../utils';
import { monthEnd, monthNames as monthNamesFor, monthStart, toDate, toISO } from '../lib/date';

const CalendarPanel = lazy(() => import('./CalendarPanel'));

function shiftDays(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d;
}

/**
 * Range date filter: shadcn Popover + react-day-picker range calendar,
 * with quick presets because "last 7 / 30 days" is what leaders actually want.
 *
 * @param value {{from: string, to: string}} ISO dates ('' = open ended)
 * @param onChange called with the same shape
 */
export default function DateRangePicker({ value, onChange, className, block = false }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const isAr = i18n.language === 'ar';
  // Year the month grid is showing — starts on the year already filtered, else this one
  const [year, setYear] = useState(() =>
    value.from ? Number(value.from.slice(0, 4)) : new Date().getFullYear()
  );

  const selected = { from: toDate(value.from), to: toDate(value.to) };
  const hasRange = !!(value.from || value.to);

  function apply(range) {
    onChange({ from: toISO(range?.from), to: toISO(range?.to) });
  }

  function preset(from, to) {
    onChange({ from: toISO(from), to: toISO(to) });
    setOpen(false);
  }

  const label = !hasRange
    ? t('session.anyDate')
    : value.from && value.to
      ? `${fmtDate(value.from)} – ${fmtDate(value.to)}`
      : value.from
        ? `${t('session.dateFrom')} ${fmtDate(value.from)}`
        : `${t('session.dateTo')} ${fmtDate(value.to)}`;

  const monthNames = monthNamesFor(isAr);

  const presets = [
    { key: 'last7', from: shiftDays(-6), to: new Date() },
    { key: 'last30', from: shiftDays(-29), to: new Date() },
    {
      key: 'thisMonth',
      from: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
      to: new Date(),
    },
  ];

  return (
    <div className={cn('flex items-center gap-1', className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          {/* A filter among the others (FilterSelect): it floats on the ground, and takes the
              edge of a field in a window (index.css, --float-edge) */}
          <button
            type="button"
            className={cn(
              'focus-ring flex h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-(color:--float-edge,transparent) bg-card px-3.5 text-sm shadow-[var(--float-lift,var(--shadow-sm))] transition-colors hover:bg-accent/40 sm:h-10',
              // block: fills its column at every width (a form grid), not only on phones
              !block && 'sm:w-auto',
              !hasRange && 'text-muted-foreground'
            )}
            aria-label={`${t('session.dateRange')}: ${label}`}
          >
            <IconCalendar className="shrink-0 text-muted-foreground" />
            <span className="truncate" dir={hasRange ? 'ltr' : undefined}>
              {label}
            </span>
          </button>
        </PopoverTrigger>
        {/* Wide enough, and the buttons tight enough, for the three presets to hold on one line */}
        <PopoverContent aria-label={t('session.dateRange')} className="w-83">
          <div className="flex flex-wrap gap-1">
            {presets.map((p) => (
              <Button key={p.key} variant="secondary" size="sm" className="px-2.5 sm:px-2.5" onClick={() => preset(p.from, p.to)}>
                {t(`session.${p.key}`)}
              </Button>
            ))}
            {hasRange && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  onChange({ from: '', to: '' });
                  setOpen(false);
                }}
              >
                {t('session.anyDate')}
              </Button>
            )}
          </div>
          {/* Month picker — "show me every نشاط of June" is one click, not two dates */}
          <div className="pt-2">
            <div className="flex items-center justify-between gap-2 ps-2.5">
              <span className="text-[0.8125rem] font-medium text-muted-foreground">{t('session.byMonth')}</span>
              <div className="flex items-center">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setYear((y) => y - 1)}
                  aria-label={t('session.previousYear')}
                >
                  <IconArrow className="rotate-180 rtl:rotate-0" />
                </Button>
                <span className="text-[0.9375rem] font-semibold tabular-nums" dir="ltr">
                  {year}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setYear((y) => y + 1)}
                  aria-label={t('session.nextYear')}
                >
                  <IconArrow className="rtl:rotate-180" />
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {Array.from({ length: 12 }, (_, m) => {
                const from = toISO(monthStart(year, m));
                const to = toISO(monthEnd(year, m));
                const active = value.from === from && value.to === to;
                return (
                  // Same month as in the annual plan: ink once chosen, a small sun on this one
                  <button
                    key={m}
                    type="button"
                    className={cn(
                      'focus-ring flex h-11 cursor-pointer items-center justify-center rounded-lg px-1 text-[0.8125rem] font-medium transition-colors sm:h-9',
                      active ? 'bg-foreground text-background' : 'hover:bg-accent'
                    )}
                    aria-pressed={active}
                    onClick={() => preset(monthStart(year, m), monthEnd(year, m))}
                  >
                    <span className="relative">
                      {monthNames[m]}
                      {from.slice(0, 7) === toISO(new Date()).slice(0, 7) && (
                        <span aria-hidden="true" className="absolute -end-2 top-0 size-1.5 rounded-full bg-sun" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="mt-2 border-t border-border pt-1.5">
            <Suspense fallback={<Skeleton className="mt-2 h-72 w-full" />}>
              <CalendarPanel
                mode="range"
                isAr={isAr}
                defaultMonth={selected.from || new Date()}
                selected={hasRange ? selected : undefined}
                onSelect={apply}
              />
            </Suspense>
          </div>
        </PopoverContent>
      </Popover>

      {hasRange && (
        <Button
          variant="ghost"
          size="icon"
          onClick={() => onChange({ from: '', to: '' })}
          aria-label={t('common.clear')}
        >
          <IconX />
        </Button>
      )}
    </div>
  );
}
