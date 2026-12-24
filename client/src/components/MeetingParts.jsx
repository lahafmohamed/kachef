import { Fragment } from 'react';
import { fmtDate } from '../utils';
import { gendered, isOverdue } from '../lib/meetings';
import { cn, Sep, IconCheck, IconX } from './ui';

/**
 * The round tick of a decision: empty while it is to be done, filled once done, crossed
 * once dropped. A button for whoever may write — tapping it ticks the decision off or
 * opens it again — a plain mark for everyone else. 44px of target on phones.
 */
export function DecisionCheck({ status, onToggle, label, busy = false }) {
  const done = status === 'done';
  const dropped = status === 'dropped';
  // Drawn as the tick of the roll call (PresenceTick), a size smaller
  const mark = (
    <span
      className={cn(
        'relative grid size-6 place-items-center rounded-full transition-[box-shadow,color] duration-150',
        done
          ? 'text-primary-foreground'
          : dropped
            ? 'bg-field text-muted-foreground'
            : 'text-transparent ring-[1.5px] ring-inset ring-input group-hover:text-primary group-hover:ring-primary'
      )}
    >
      <span
        className={cn(
          'absolute inset-0 rounded-full bg-primary transition-transform duration-200 ease-(--ease-out-soft)',
          !done && 'scale-0'
        )}
      />
      {dropped ? <IconX className="relative size-3.5" strokeWidth={2.6} /> : <IconCheck className="relative size-3.5" strokeWidth={2.6} />}
    </span>
  );
  if (!onToggle || dropped)
    return (
      <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center sm:h-9 sm:w-9">
        {mark}
      </span>
    );
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={label}
      disabled={busy}
      onClick={onToggle}
      className="focus-ring group flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full transition-[scale] duration-150 active:scale-[0.92] disabled:cursor-wait sm:h-9 sm:w-9"
    >
      {mark}
    </button>
  );
}

// The dated facts: short, and never split («Avant / le 26/10/2026») even on a phone
const WHOLE_FACTS = new Set(['due', 'done', 'dropped']);

/**
 * Who carries a decision out and by when — the deadline in red once passed while it is
 * still to do — or the day it was done or dropped. `extra`: more facts after those (the
 * meeting it came from, on the follow-up list). Each fact stays whole when the line wraps;
 * on a phone a name or an extra may still wrap within itself, a date never does.
 */
export function DecisionMeta({ d, t, today, extra = [] }) {
  const late = isOverdue(d, today);
  const facts = [
    d.owner && (
      <span key="owner" className="font-medium text-foreground">
        {d.owner}
      </span>
    ),
    d.status === 'open' && d.due_date && (
      <span key="due" className={cn('tabular-nums', late && 'font-semibold text-destructive')}>
        {late ? t('meeting.overdueSince', { date: fmtDate(d.due_date) }) : t('meeting.dueBy', { date: fmtDate(d.due_date) })}
      </span>
    ),
    d.status === 'done' && d.status_at && (
      <span key="done" className="tabular-nums">
        {t('meeting.doneOn', { date: fmtDate(d.status_at) })}
      </span>
    ),
    d.status === 'dropped' && (
      <span key="dropped">{d.status_at ? t('meeting.droppedOn', { date: fmtDate(d.status_at) }) : t('meeting.status_dropped')}</span>
    ),
    ...extra,
  ].filter(Boolean);
  if (!facts.length) return null;
  return (
    <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
      {facts.map((f, i) => (
        <Fragment key={i}>
          {i > 0 && <Sep />}
          <bdi className={cn('whitespace-nowrap', !WHOLE_FACTS.has(f.key) && 'max-sm:whitespace-normal')}>{f}</bdi>
        </Fragment>
      ))}
    </p>
  );
}

/**
 * «6 présents · 1 absent · 2 excusés · 1 invité» — counts that are 0 stay out, but the
 * présents. In the feminine for قسم الفتيات.
 */
export function attendanceLine(c, t, section) {
  return [
    gendered(t, 'meeting.presentCount', section, { count: c.present }),
    c.absent > 0 && gendered(t, 'meeting.absentCount', section, { count: c.absent }),
    c.excused > 0 && gendered(t, 'meeting.excusedCount', section, { count: c.excused }),
    c.guests > 0 && t('meeting.guestCount', { count: c.guests }),
  ].filter(Boolean);
}
