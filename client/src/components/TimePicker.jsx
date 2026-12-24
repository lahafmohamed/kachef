import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Popover, PopoverContent, PopoverTrigger } from './shadcn/popover';
import { Button, IconClock, IconX, cn, fieldBase } from './ui';

const pad = (n) => String(n).padStart(2, '0');

/**
 * Time field: shadcn Popover with two scroll columns (hours / minutes).
 * Two columns of buttons rather than nested listboxes — one tap per unit and
 * nothing portals on top of the popover.
 *
 * Speaks the native input API — `value` is 'HH:MM' ('' = empty) and `onChange`
 * gets `{ target: { value } }`.
 */
export default function TimePicker({
  id,
  name,
  value,
  onChange,
  required,
  disabled,
  className,
  minuteStep = 5,
  ...props
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);

  const current = value ? String(value).slice(0, 5) : '';
  const [h, m] = current ? current.split(':') : ['', ''];

  const hours = Array.from({ length: 24 }, (_, i) => pad(i));
  const minutes = Array.from({ length: Math.ceil(60 / minuteStep) }, (_, i) => pad(i * minuteStep));
  // An odd minute coming from the server still needs a row of its own
  if (m && !minutes.includes(m)) minutes.push(m);
  minutes.sort();

  const emit = (v) => {
    triggerRef.current?.removeAttribute('aria-invalid');
    onChange?.({ target: { value: v, name, id } });
  };
  const setHour = (nh) => emit(`${nh}:${m || '00'}`);
  const setMinute = (nm) => emit(`${h || '00'}:${nm}`);

  const column = (items, selectedValue, onPick, label) => (
    // relative: the cells' offsetTop is measured from here when the panel opens. The height
    // cuts a cell in two, which says that the list goes on.
    <div
      className="no-scrollbar relative flex h-60.5 flex-col overflow-y-auto overscroll-contain sm:h-50"
      role="group"
      aria-label={label}
    >
      {items.map((v, index) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === selectedValue}
          tabIndex={v === (selectedValue || items[0]) ? 0 : -1}
          onKeyDown={(e) => {
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
            e.preventDefault();
            const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
            onPick(items[next]);
            e.currentTarget.parentElement.children[next]?.focus();
          }}
          onClick={() => onPick(v)}
          className={cn(
            // 44px under a thumb, the compact 36px where a pointer aims
            'focus-ring flex h-11 w-18 shrink-0 cursor-pointer items-center justify-center rounded-lg text-base font-medium tabular-nums transition-colors focus-visible:[outline-offset:-2px]! sm:h-9 sm:w-16 sm:text-[0.9375rem]',
            v === selectedValue ? 'bg-foreground font-semibold text-background' : 'hover:bg-accent'
          )}
        >
          {v}
        </button>
      ))}
    </div>
  );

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
              current && !disabled && 'pe-14',
              !current && 'text-muted-foreground'
            )}
            {...props}
          >
            <span className="flex min-w-0 items-center gap-2">
              <IconClock className="text-muted-foreground" />
              <span className="truncate tabular-nums" dir={current ? 'ltr' : undefined}>
                {current || t('common.pickTime')}
              </span>
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          aria-label={t('common.pickTime')}
          // Both columns open on the time already set: an evening hour used to mean
          // scrolling down from 00 every time. Scrolled inside each column only,
          // so the page and the panel stay where they are.
          onOpenAutoFocus={(e) => {
            const panel = e.currentTarget;
            requestAnimationFrame(() => {
              panel?.querySelectorAll('[role="group"]').forEach((col) => {
                const sel = col.querySelector('[aria-pressed="true"]');
                if (sel) col.scrollTop = sel.offsetTop - (col.clientHeight - sel.offsetHeight) / 2;
              });
            });
          }}
        >
          <div className="grid grid-cols-2 gap-x-1.5">
            <span aria-hidden="true" className="pb-1 text-center text-xs text-muted-foreground">
              {t('common.hour')}
            </span>
            <span aria-hidden="true" className="pb-1 text-center text-xs text-muted-foreground">
              {t('common.minute')}
            </span>
            {column(hours, h, setHour, t('common.hour'))}
            {column(minutes, m, setMinute, t('common.minute'))}
          </div>
          <div className="pt-1.5">
            <Button variant="secondary" size="sm" className="w-full" onClick={() => setOpen(false)}>
              {t('common.done')}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {current && !disabled && (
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
          value={current}
          onChange={() => {}}
          className="pointer-events-none absolute bottom-0 start-3 h-0 w-0 opacity-0"
        />
      )}
    </div>
  );
}
