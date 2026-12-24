import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fmtDate } from '../utils';
import { IconWhatsApp, cn } from './ui';

/** Présence tone — the same 75 / 50 thresholds in the list and on the profile. */
export const rateTone = (rate) =>
  rate == null ? null : rate >= 75 ? 'success' : rate >= 50 ? 'warning' : 'destructive';

// Spelled out so Tailwind sees every class
const TONE_TEXT = { success: 'text-success', warning: 'text-warning', destructive: 'text-destructive' };

/**
 * dir="ltr" isolates the figure: after Arabic letters, bidi reads the digits as an
 * Arabic number and the «%» drifts to their left («%35»).
 */
export function RateValue({ rate, className }) {
  if (rate == null) return <span className={cn('text-muted-foreground', className)}>—</span>;
  return (
    <span dir="ltr" className={cn('font-semibold tabular-nums', TONE_TEXT[rateTone(rate)], className)}>
      {rate}%
    </span>
  );
}

// A row of small lights: lit = present, out = absent, a hollow ring = excused. Told apart
// by how dark they are and by their shape, so greyscale and colour-blind eyes read them.
const MARK = {
  present: 'rounded-full bg-primary',
  absent: 'rounded-full bg-[#cfdadd] dark:bg-[#33454e]',
  excused: 'rounded-full ring-[1.5px] ring-inset ring-primary',
};
const MARK_SIZE = { sm: 'size-[7px]', md: 'size-2.5' };
const STATUS_KEY = { present: 'session.present', absent: 'session.absent', excused: 'session.excused' };

/**
 * The last activities as a row of marks — the columns of the paper register.
 * `recent` comes newest first and is drawn oldest first, so the newest mark sits
 * at the reading end (right in French, left in Arabic) and a run of absences
 * reads as the trailing rings.
 */
export function AttendanceStrip({ recent, size = 'sm', className }) {
  const { t } = useTranslation();
  if (!recent?.length) return null;
  const n = (s) => recent.filter((r) => r.status === s).length;
  const summary = [
    n('present') && t('member.presentN', { count: n('present') }),
    n('absent') && t('member.absentN', { count: n('absent') }),
    n('excused') && t('member.excusedN', { count: n('excused') }),
  ]
    .filter(Boolean)
    .join(t('member.listSep'));
  return (
    <span
      role="img"
      aria-label={t('member.recentAria', { count: recent.length, summary })}
      title={recent.map((r) => `${fmtDate(r.date)} · ${t(STATUS_KEY[r.status])}`).join('\n')}
      className={cn('inline-flex items-center gap-1', className)}
    >
      {[...recent].reverse().map((r, i) => (
        <span key={i} className={cn('shrink-0', MARK_SIZE[size], MARK[r.status])} />
      ))}
    </span>
  );
}

/** L'identifiant à vie (E-0042, K-001), toujours de gauche à droite, même dans une page arabe. */
export function CodeTag({ code, className }) {
  const { t } = useTranslation();
  if (!code) return null;
  return (
    <bdi
      dir="ltr"
      title={t('common.code')}
      className={cn('text-xs tabular-nums text-muted-foreground', className)}
    >
      {code}
    </bdi>
  );
}

/** Every number in a phone field — a cell sometimes holds two ("0708904643/0708904644", or glued). */
export function phoneNumbers(value) {
  if (!value) return [];
  return String(value)
    .split(/\s*[/,;]\s*/)
    .flatMap((n) => {
      const digits = n.replace(/[\s.-]/g, '');
      return /^(\d{10}){2,}$/.test(digits) ? digits.match(/\d{10}/g) : [n.trim()];
    })
    .filter(Boolean);
}

export const telHref = (n) => `tel:${String(n).replace(/[^\d+]/g, '')}`;

/**
 * WhatsApp chat link. wa.me wants the full international number: a +/00 prefix is
 * already international, a bare 10-digit number is Ivorian (+225, leading 0 kept).
 */
export function waHref(n) {
  const s = String(n).trim();
  let digits = s.replace(/\D/g, '');
  if (s.startsWith('+')) {
    // already international
  } else if (digits.startsWith('00')) digits = digits.slice(2);
  else if (digits.length === 10) digits = `225${digits}`;
  return `https://wa.me/${digits}`;
}

/** Square companion to a call tile: same height, opens the chat in WhatsApp. */
export function WhatsAppTile({ href, label }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
      className="focus-ring flex min-h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-field text-whatsapp transition-colors hover:bg-whatsapp/15"
    >
      <IconWhatsApp className="h-5 w-5" />
    </a>
  );
}

/** Who can be called about this person, in the order a قائد tries them. */
export function contactsOf(m) {
  if (m.kind === 'leader') {
    const numbers = phoneNumbers(m.phone);
    return numbers.length ? [{ who: 'self', numbers }] : [];
  }
  return [
    ['father', m.father_phone],
    ['mother', m.mother_phone],
    ['self', m.member_phone],
  ]
    .map(([who, v]) => ({ who, numbers: phoneNumbers(v) }))
    .filter((c) => c.numbers.length);
}

const CALL_KEY = {
  father: 'dashboard.followup.callFather',
  mother: 'dashboard.followup.callMother',
  self: 'dashboard.followup.callSelf',
};
const WHO_KEY = { father: 'member.fatherShort', mother: 'member.motherShort', self: 'dashboard.followup.self' };
export const callLabel = (t, who, name) => t(CALL_KEY[who], { name });
export const whoLabel = (t, who) => t(WHO_KEY[who]);

/**
 * Underlined tabs with roving focus (arrows follow the reading direction).
 * Scrolls sideways on phones rather than wrapping, and keeps the chosen tab in view.
 * Under the app bar (phones, tablets) a tap on a tab brings the top of its panel on
 * screen: below a profile's figures the row sits at the fold, where switching tabs
 * changed nothing the eye could see. The row also sticks there, unless `sticky` is
 * off — for a row whose parent ends before its panel, where it could only stick
 * for a moment.
 */
export function UnderlineTabs({ items, value, onChange, label, idPrefix, panelId, className, sticky = true }) {
  const refs = useRef({});
  const anchorRef = useRef(null);
  const picked = useRef(false);

  // The underline is one line that travels from tab to tab. Its place is read off the
  // chosen tab, again whenever the row changes size (a count arriving, a font, a turned
  // phone). `ready` comes a frame later: the first placement is not a journey.
  const listRef = useRef(null);
  const [line, setLine] = useState(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const place = () => {
      const el = refs.current[value];
      setLine((l) =>
        !el ? null : l && l.x === el.offsetLeft && l.w === el.offsetWidth ? l : { x: el.offsetLeft, w: el.offsetWidth }
      );
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(listRef.current);
    for (const el of Object.values(refs.current)) if (el) watch.observe(el);
    return () => watch.disconnect();
  }, [value, items.length]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  // The new panel comes in from the side its tab is on. On the panel itself, found by the
  // id the tabs already announce, so every page with tabs has it without a line of its own.
  const shown = useRef(value);
  useLayoutEffect(() => {
    const ids = items.map((x) => x.id);
    const step = Math.sign(ids.indexOf(value) - ids.indexOf(shown.current));
    shown.current = value;
    if (!step) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dir = document.documentElement.dir === 'rtl' ? -1 : 1;
    document.getElementById(panelId)?.animate?.(
      [
        { opacity: 0, transform: calm ? 'none' : `translateX(${step * dir * 16}px)` },
        { opacity: 1, transform: 'none' },
      ],
      { duration: calm ? 120 : 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps -- only a change of tab

  // Sideways only: a tab row below the fold must not drag the page down to itself.
  // Re-run when tabs arrive, then when their counts do — both can push the chosen one out.
  useEffect(() => {
    const el = refs.current[value];
    const box = el?.parentElement?.getBoundingClientRect();
    if (box && box.top >= 0 && box.bottom <= window.innerHeight)
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [value, items.length, items[0]?.count == null]);

  // After a tap (never on mount or a programmatic change), once the new panel is
  // laid out: a row low on the screen, or scrolled past over a long panel, is lined
  // up with the top of the phone's screen so the panel reads from its start. From lg up
  // the page stays put.
  useEffect(() => {
    if (!picked.current) return;
    picked.current = false;
    if (window.matchMedia('(min-width: 1024px)').matches) return;
    const under = 0;
    const top = anchorRef.current.getBoundingClientRect().top;
    if (top < under - 1 || top > window.innerHeight * 0.45)
      window.scrollTo({ top: window.scrollY + top - under });
  }, [value]);

  // Its ground comes only once the page slides under it: at rest, over the sky, it showed as
  // a flat band. The margin is where the row sticks (the notch counted), a pixel more
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (!sticky) return;
    const top = Math.round(parseFloat(getComputedStyle(listRef.current).top) || 0) + 1;
    const watch = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < top), {
      rootMargin: `-${top}px 0px 0px 0px`,
    });
    watch.observe(anchorRef.current);
    return () => watch.disconnect();
  }, [sticky]);

  function pick(id) {
    picked.current = true;
    onChange(id);
  }

  function onKeyDown(e) {
    const rtl = document.documentElement.dir === 'rtl';
    const ids = items.map((x) => x.id);
    const i = ids.indexOf(value);
    const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[e.key];
    let next = null;
    if (step) next = ids[(i + step + ids.length) % ids.length];
    else if (e.key === 'Home') next = ids[0];
    else if (e.key === 'End') next = ids[ids.length - 1];
    if (next == null) return;
    e.preventDefault();
    pick(next);
    refs.current[next]?.focus();
  }

  return (
    <>
      {/* Where the row sits in the flow: once stuck, the row itself can no longer
          say. Out of flow, so the parent's space-y gaps stay as they were. */}
      <div ref={anchorRef} aria-hidden="true" className="absolute" />
      <div
        ref={listRef}
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        className={cn(
          'relative',
          // The base line is an inset shadow, not a border the tabs overlap with -mb-px:
          // that pixel hung below the row and made it scroll up and down by one
          // scroll-px: the chosen tab stops short of the edge, so the next one shows it is there
          'no-scrollbar -mx-4 flex scroll-px-10 gap-1 overflow-x-auto px-4 shadow-[inset_0_-1px_0_var(--border)] sm:mx-0 sm:px-0',
          // The panel under it fills the screen (index.css), so any tab can bring the row
          // up here.
          sticky &&
            'max-lg:sticky max-lg:top-[calc(var(--header-h)+env(safe-area-inset-top,0px))] max-lg:z-20',
          stuck && 'max-lg:bg-(--tabs-ground,var(--background))',
          className
        )}
      >
        {items.map((x) => {
          const on = x.id === value;
          return (
            <button
              key={x.id}
              ref={(el) => (refs.current[x.id] = el)}
              type="button"
              role="tab"
              id={`${idPrefix}-${x.id}`}
              aria-selected={on}
              aria-controls={panelId}
              tabIndex={on ? 0 : -1}
              onClick={() => pick(x.id)}
              className={cn(
                'focus-ring inline-flex min-h-12 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-t-lg border-b-2 px-2.5 text-[0.9375rem] font-medium transition-colors sm:px-3 sm:text-sm',
                // The tab keeps its own line until the travelling one is placed
                on && !line ? 'border-foreground' : 'border-transparent',
                on ? 'font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {x.label}
              {x.count != null && (
                <span
                  className="text-[0.8125rem] font-medium tabular-nums"
                >
                  {x.count}
                </span>
              )}
            </button>
          );
        })}
        {line && (
          <span
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute bottom-0 left-0 h-0.5 w-px origin-left bg-foreground',
              ready && 'transition-transform duration-300 ease-(--ease-out-soft) motion-reduce:transition-none'
            )}
            style={{ transform: `translateX(${line.x}px) scaleX(${line.w})` }}
          />
        )}
      </div>
    </>
  );
}

/** Label over value; a field nobody filled in says so instead of vanishing. */
export function Fact({ label, children }) {
  const empty = children == null || children === '' || children === false;
  return (
    <div className="min-w-0">
      <dt className="text-[0.8125rem] text-muted-foreground">{label}</dt>
      <dd className={cn('mt-0.5 text-[0.9375rem] leading-snug break-words', empty ? 'text-muted-foreground' : 'font-medium')}>
        {empty ? '—' : children}
      </dd>
    </div>
  );
}

// A group of the file, told from the next one by air alone. From tablet up its name stands
// in the margin: the facts then share the width instead of floating across it
export function FileGroup({ title, children }) {
  return (
    <section className="gap-x-6 px-4 py-3.5 sm:grid sm:grid-cols-[11rem_minmax(0,1fr)] sm:px-5 sm:py-4">
      <h3 className="mb-3 text-[1.0625rem] font-semibold leading-snug sm:mb-0 sm:text-[0.9375rem]">{title}</h3>
      {children}
    </section>
  );
}

// Two columns from the phone up: short facts one under the other made a phone scroll
// a whole screen per group; a long address wraps inside its column
export function FactGroup({ title, children }) {
  return (
    <FileGroup title={title}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:gap-x-6">{children}</dl>
    </FileGroup>
  );
}
