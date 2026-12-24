/**
 * shadcn/ui Calendar — react-day-picker v10 styled with this project's tokens.
 * Range selection, RTL aware, and localised through a date-fns locale.
 * Its days are those of the calendar page (DayCell): the chosen one in ink, today in lagoon
 * under its small sun, Saturday a little more present.
 */
import { DayPicker } from 'react-day-picker';
import { cn } from '../../lib/utils';

// The library says «left» for the previous month in Arabic too, where it is on the right
function NavChevron({ orientation, className, ...props }) {
  const d = orientation === 'left' ? 'M19 12H5m7 7-7-7 7-7' : 'M5 12h14m-7-7 7 7-7 7';
  return (
    <svg
      className={cn('h-4 w-4 rtl:rotate-180', className)}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d={d} />
    </svg>
  );
}

// 44px under a thumb, 36px where a pointer aims; the caption row matches
const navButton =
  'focus-ring inline-flex h-11 w-11 sm:h-9 sm:w-9 cursor-pointer items-center justify-center rounded-lg text-foreground ' +
  'transition-colors hover:bg-accent aria-disabled:pointer-events-none aria-disabled:opacity-40';

export function Calendar({ className, classNames, showOutsideDays = true, ...props }) {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn('select-none', className)}
      components={{ Chevron: NavChevron }}
      modifiers={{ saturday: { dayOfWeek: [6] } }}
      modifiersClassNames={{ saturday: '[&:not([data-selected])]:rounded-lg [&:not([data-selected])]:bg-field [&>button]:font-semibold' }}
      classNames={{
        months: 'flex flex-col gap-4 sm:flex-row',
        month: 'w-full space-y-1',
        month_caption: 'flex h-11 items-center ps-2.5 sm:h-9',
        caption_label: 'text-[1.0625rem] font-semibold tracking-[-0.012em] first-letter:uppercase',
        nav: 'absolute end-0 top-0 flex',
        button_previous: navButton,
        button_next: navButton,
        month_grid: 'w-full border-collapse',
        weekdays: 'flex',
        // 44px under a thumb: seven of them and the panel's padding fit a 360px phone. In a
        // wider panel they share the room, so the grid ends under the arrows
        weekday:
          'flex h-7 min-w-11 flex-1 items-center justify-center text-xs font-normal text-muted-foreground sm:min-w-10 ' +
          'ltr:nth-6:font-semibold ltr:nth-6:text-foreground rtl:first:font-semibold rtl:first:text-foreground',
        week: 'mt-0.5 flex w-full',
        day: 'relative min-w-11 flex-1 p-0 text-center text-base sm:min-w-10 sm:text-[0.9375rem]',
        day_button:
          'focus-ring relative inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-lg font-medium tabular-nums ' +
          'transition-colors hover:bg-accent sm:h-10',
        today:
          '[&>button]:font-semibold [&:not([data-selected])>button]:bg-primary [&:not([data-selected])>button]:text-primary-foreground ' +
          '[&>button]:after:absolute [&>button]:after:end-1 [&>button]:after:top-1 [&>button]:after:size-1.5 ' +
          '[&>button]:after:rounded-full [&>button]:after:bg-sun [&>button]:after:content-[""]',
        outside: '[&>button]:font-normal [&>button]:text-muted-foreground',
        disabled: 'pointer-events-none opacity-40',
        hidden: 'invisible',
        // Range: the ends in ink, the days between them on one soft band
        selected:
          '[&:not(.range-middle)>button]:bg-foreground [&:not(.range-middle)>button]:font-semibold [&:not(.range-middle)>button]:text-background',
        range_middle: 'range-middle bg-accent [&>button]:rounded-none',
        range_start: 'rounded-s-lg bg-accent',
        range_end: 'rounded-e-lg bg-accent',
        root: 'relative',
        ...classNames,
      }}
      {...props}
    />
  );
}
