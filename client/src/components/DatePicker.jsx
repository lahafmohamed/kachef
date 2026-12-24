import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Popover, PopoverContent, PopoverTrigger } from './shadcn/popover';
import { Button, IconCalendar, IconX, Select, Skeleton, cn, fieldBase } from './ui';
import { monthNames, toDate, toISO } from '../lib/date';
import { fmtDate } from '../utils';

const CalendarPanel = lazy(() => import('./CalendarPanel'));

// Read as a title, opened as a list
const headingSelect =
  'w-auto shrink-0 gap-1 border-transparent bg-transparent px-2.5 text-[1.0625rem] font-semibold tracking-[-0.012em] hover:border-transparent hover:bg-accent focus-visible:border-transparent sm:h-9 sm:text-[0.9375rem]';

/**
 * Single date field: shadcn Popover + react-day-picker, with month/year
 * dropdowns because birth dates are decades back and arrow-stepping is cruel.
 *
 * Speaks the native input API — `value` is an ISO date ('' = empty) and
 * `onChange` gets `{ target: { value } }` — so it drops into existing forms.
 * `min` / `max`: the first and the last day that can be chosen, ISO dates too.
 */
export default function DatePicker({
  id,
  name,
  value,
  onChange,
  required,
  disabled,
  className,
  clearable = true,
  fromYear,
  toYear,
  min,
  max,
  ...props
}) {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const thisYear = new Date().getFullYear();
  const minDay = toDate(min);
  const maxDay = toDate(max);
  const first = Math.max(fromYear ?? thisYear - 90, minDay?.getFullYear() ?? 0);
  const last = Math.min(toYear ?? thisYear + 5, maxDay?.getFullYear() ?? 9999);
  const startMonth = new Date(first, minDay?.getFullYear() === first ? minDay.getMonth() : 0, 1);
  const endMonth = new Date(last, maxDay?.getFullYear() === last ? maxDay.getMonth() : 11, 1);
  const within = (d) => (d < startMonth ? startMonth : d > endMonth ? endMonth : d);
  const today = toISO(new Date());

  const selected = toDate(value);
  const [month, setMonth] = useState(() => selected || within(new Date()));
  // Follow the field when it is set from outside (edit form loading a record)
  useEffect(() => {
    const d = toDate(value);
    if (d) setMonth(d);
  }, [value]);

  const emit = (iso) => {
    triggerRef.current?.removeAttribute('aria-invalid');
    onChange?.({ target: { value: iso, name, id } });
  };
  const months = monthNames(isAr, 'long');
  const years = Array.from({ length: last - first + 1 }, (_, i) => last - i);

  /* The month/year listboxes portal outside the popover, so their clicks read as
     "outside" and would close it. Keep the popover open for those. */
  function keepOpenForSelect(e) {
    const target = e.detail?.originalEvent?.target ?? e.target;
    if (target instanceof Element && target.closest('[data-radix-select-viewport]')) e.preventDefault();
  }

  function pick(d) {
    if (!d) return;
    emit(toISO(d));
    setOpen(false);
  }

  return (
    <div className={cn('relative', className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            ref={triggerRef}
            type="button"
            id={id}
            disabled={disabled}
            className={cn(
              fieldBase,
              'items-center justify-between gap-2 text-start',
              clearable && value && !disabled && 'pe-14',
              !value && 'text-muted-foreground'
            )}
            {...props}
          >
            <span className="flex min-w-0 items-center gap-2">
              <IconCalendar className="text-muted-foreground" />
              <span className="truncate" dir={value ? 'ltr' : undefined}>
                {value ? fmtDate(value) : t('common.pickDate')}
              </span>
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          aria-label={t('common.pickDate')}
          onPointerDownOutside={keepOpenForSelect}
          onFocusOutside={keepOpenForSelect}
          onInteractOutside={keepOpenForSelect}
        >
          {/* The month and the year are the calendar's own heading; its two arrows come and sit
              at the end of this row (nav, below) */}
          <div className="flex pe-22 sm:pe-18">
            <Select
              value={String(month.getMonth())}
              onChange={(e) => setMonth(within(new Date(month.getFullYear(), Number(e.target.value), 1)))}
              aria-label={t('common.month')}
              className={cn(headingSelect, '[&_.truncate]:first-letter:uppercase')}
            >
              {months.map((m, i) => (
                <option
                  key={m}
                  value={i}
                  disabled={new Date(month.getFullYear(), i, 1) < startMonth || new Date(month.getFullYear(), i, 1) > endMonth}
                >
                  {m}
                </option>
              ))}
            </Select>
            <Select
              value={String(month.getFullYear())}
              onChange={(e) => setMonth(within(new Date(Number(e.target.value), month.getMonth(), 1)))}
              aria-label={t('common.year')}
              className={headingSelect}
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          </div>
          <Suspense fallback={<Skeleton className="mt-2 h-72 w-full min-w-70" />}>
            <CalendarPanel
              mode="single"
              isAr={isAr}
              month={month}
              onMonthChange={setMonth}
              selected={selected}
              onSelect={pick}
              startMonth={startMonth}
              endMonth={endMonth}
              disabled={[minDay && { before: minDay }, maxDay && { after: maxDay }].filter(Boolean)}
              classNames={{ month_caption: 'sr-only', nav: 'absolute end-0 bottom-full flex' }}
            />
          </Suspense>
          <div className="flex justify-between gap-2 pt-1.5">
            <Button
              variant="ghost"
              size="sm"
              className="text-primary"
              disabled={(minDay && today < toISO(minDay)) || (maxDay && today > toISO(maxDay)) || false}
              onClick={() => pick(new Date())}
            >
              {t('common.today')}
            </Button>
            {clearable && value && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  emit('');
                  setOpen(false);
                }}
              >
                {t('common.clear')}
              </Button>
            )}
          </div>
        </PopoverContent>
      </Popover>
      {clearable && value && !disabled && (
        <button
          type="button"
          aria-label={t('common.clear')}
          // The ::before takes the hit area to 44px on phones, over the field's edge
          className="focus-ring absolute end-0.5 top-0.5 flex h-10 w-10 items-center justify-center rounded-md text-muted-foreground before:absolute before:-inset-0.5 before:content-[''] hover:text-foreground sm:top-1 sm:h-8 sm:w-10 sm:before:content-none"
          onClick={() => {
            emit('');
            triggerRef.current?.focus();
          }}
        >
          <IconX />
        </button>
      )}

      {/* Keeps native form validation working — the trigger is a button, not a field */}
      {required && (
        <input
          tabIndex={-1}
          required
          disabled={disabled}
          aria-hidden="true"
          onInvalid={(e) => {
            e.preventDefault();
            const firstInvalid = e.currentTarget.form?.querySelector('input:invalid, select:invalid, textarea:invalid');
            if (firstInvalid && firstInvalid !== e.currentTarget) return;
            triggerRef.current?.focus();
            triggerRef.current?.setAttribute('aria-invalid', 'true');
            setOpen(true);
          }}
          value={value || ''}
          onChange={() => {}}
          className="pointer-events-none absolute bottom-0 start-3 h-0 w-0 opacity-0"
        />
      )}
    </div>
  );
}
