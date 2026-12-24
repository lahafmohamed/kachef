import { displayError } from '../lib/errors';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { usePerms } from '../auth';
import { useFetch, useUrlFilters } from '../hooks';
import { useSection } from '../section';
import { fmtAmount, fmtDate, todayISO } from '../utils';
import {
  FLOWS,
  INCOME_SOURCES,
  OUT_FIGURES,
  PERIODS,
  bookBalanceOn,
  boxName,
  fmtMonth,
  ledgerView,
  boxPeriodLabel,
  periodRange,
  resultTone,
  rowText,
  sessionMeta,
} from '../lib/treasury';
import { signed } from '../lib/events';
import AmountInput from '../components/AmountInput';
import DatePicker from '../components/DatePicker';
import ExportPdfButton from '../components/ExportPdfButton';
import DuesArrearsCard from '../components/DuesArrears';
import TreasuryEntryDialog from '../components/TreasuryEntryDialog';
import {
  Button,
  Card,
  CardTitle,
  cn,
  DayMark,
  DetailSheet,
  Dialog,
  EmptyState,
  ErrorState,
  HeaderAction,
  Input,
  ITEM_LINE,
  Label,
  MetaParts,
  PageHeader,
  Select,
  Sep,
  SheetTabs,
  Skeleton,
  useConfirm,
  useToast,
  IconChevronDown,
  IconHandHeart,
  IconInbox,
  IconPencil,
  IconPlus,
  IconScale,
  IconTransfer,
  IconTrash,
  IconWallet,
} from '../components/ui';

// A deficit carries its sign: «−2 500» reads as one with or without colour
const money = (n) => (n < 0 ? `−${fmtAmount(-n)}` : fmtAmount(n));

const chipClass = (on) =>
  cn(
    'focus-ring flex min-h-14 shrink-0 snap-start cursor-pointer flex-col justify-center gap-0.5 whitespace-nowrap rounded-xl px-3.5 text-start transition-[color,background-color,scale] duration-150 active:scale-[0.97]',
    on ? 'bg-foreground text-background' : 'bg-card/70 hover:bg-card'
  );

/** One caisse in the switcher — or all of them: whose it is, what is in it, what it still owes. */
function BoxChip({ label, balance, owed, selected, onSelect, t }) {
  return (
    <button type="button" aria-pressed={selected} onClick={onSelect} className={chipClass(selected)}>
      <bdi className="text-[0.9375rem] font-semibold leading-snug">{label}</bdi>
      <span className={cn('text-[0.8125rem] leading-snug tabular-nums', !selected && 'text-muted-foreground')}>
        {balance === null ? (
          t('treasury.boxNotOpen')
        ) : (
          <span dir="ltr" className={cn(!selected && balance < 0 && 'text-destructive')}>
            {money(balance)}
          </span>
        )}
        {owed > 0 && (
          <>
            <Sep />
            <bdi className={cn('font-medium', !selected && 'text-warning')}>
              {t('treasury.owedSummary', { amount: fmtAmount(owed) })}
            </bdi>
          </>
        )}
      </span>
    </button>
  );
}

/**
 * The caisses to choose from, laid out as the فرق are on their own page: all of them
 * together, then the open ones — قسم by قسم when there are several — and those nobody has
 * opened yet folded at the end. Slides under the thumb on a phone, wraps from tablet up.
 */
function BoxSwitcher({ held, balanceOf, total, owed, value, onSelect, t, lng }) {
  const row = useRef(null);
  const [unfolded, setUnfolded] = useState(false);
  // Over a period, a caisse opened after it is one more that was not open
  const isOpen = (b) => !!b.start && balanceOf(b) !== null;
  const opened = held.filter(isOpen);
  const closed = held.filter((b) => !isOpen(b));
  // The caisse on screen is never the one that is hidden: a فرقة's page links to its own
  const forced = closed.some((b) => b.key === value);
  const manySections = new Set(held.map((b) => b.section)).size > 1;

  // Opened on a caisse further along the row (from a فرقة's page): brought into view
  // sideways only, never dragging the page down to it
  useEffect(() => {
    const el = row.current?.querySelector('[aria-pressed="true"]');
    const box = el?.getBoundingClientRect();
    if (box && box.top >= 0 && box.bottom <= window.innerHeight)
      el.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [value]);

  const chips = (list) =>
    [...new Set(list.map((b) => b.section))].map((section) => (
      <div key={section} role="group" aria-label={manySections ? t(`section.${section}`) : undefined} className="shrink-0 sm:shrink">
        {manySections && (
          // Stays at the edge while its caisses slide by: gone, it left a gap no one could explain
          <p aria-hidden="true" className="sticky start-(--gutter) mb-1.5 w-fit px-0.5 text-xs text-muted-foreground sm:static">
            {t(`section.${section}`)}
          </p>
        )}
        <div className="flex gap-2 sm:flex-wrap">
          {list
            .filter((b) => b.section === section)
            .map((b) => (
              <BoxChip
                key={b.key}
                // Its قسم is written over the row: «Groupe» is enough here
                label={boxName(b, t, lng, { short: true })}
                balance={isOpen(b) ? balanceOf(b) : null}
                owed={b.owed}
                selected={b.key === value}
                onSelect={() => onSelect(b.key)}
                t={t}
              />
            ))}
        </div>
      </div>
    ));

  return (
    // The scroll padding keeps the snap off the gutter: snapped to the bare edge, the
    // first chip sat flush against the screen
    <div
      ref={row}
      role="group"
      aria-label={t('treasury.title')}
      className="no-scrollbar relative -mx-(--gutter) flex snap-x scroll-px-(--gutter) items-end gap-x-4 gap-y-3 overflow-x-auto px-(--gutter) py-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
    >
      <BoxChip
        label={t('treasury.allBoxes')}
        balance={total}
        owed={owed}
        selected={!value}
        onSelect={() => onSelect('')}
        t={t}
      />
      {chips(opened)}
      {closed.length > 0 && !forced && (
        <button
          type="button"
          aria-expanded={unfolded}
          onClick={() => setUnfolded((v) => !v)}
          className={cn(chipClass(false), 'text-muted-foreground')}
        >
          <span className="text-[0.9375rem] font-medium leading-snug">{t('treasury.boxesNotOpen')}</span>
          <span className="flex items-center gap-1 text-[0.8125rem] leading-snug tabular-nums">
            {closed.length}
            <IconChevronDown className={cn('size-3.5 transition-transform duration-200', unfolded && 'rotate-180')} />
          </span>
        </button>
      )}
      {(unfolded || forced) && chips(closed)}
    </div>
  );
}

// A line under the balance that the أمين المال can tap to correct a box's opening
const lineButton =
  'focus-ring -mx-2 inline-flex min-h-11 items-center rounded-lg px-2 text-start transition-colors hover:bg-card/60 hover:text-foreground sm:min-h-8';

/**
 * What the page is opened for: the one number, what the caisse on screen — or all of them
 * together — holds now. Large and alone on the sky; beside it, the أمين المال balances it
 * against a count, and under it only what explains it: a deficit, what is still owed, when
 * and with how much one caisse started.
 * Over a period (fig.period, G2): what it held at its end, and what it held when it began.
 */
function Balance({ fig, box, name, canCount, onOpening, onCount, t }) {
  const period = fig.period;
  // The debts are today's: beside the balance of a period ended before, they would mislead
  const showOwed = fig.owed > 0 && (!period || period.closingDate === todayISO());
  const start = box?.start;
  const startText =
    start &&
    (!period || period.started) &&
    (start.inherited
      ? t('treasury.startedWithGroup', { date: fmtDate(start.date) })
      : t('treasury.openedOn', { date: fmtDate(start.date), amount: fmtAmount(start.amount) }));
  return (
    <section className="text-[0.8125rem] leading-snug">
      {/* A long balance pushes the button under it rather than past the page */}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <p className="text-[0.9375rem] text-muted-foreground">
            {[period ? t('treasury.balanceOn', { date: fmtDate(period.closingDate) }) : t('treasury.balance'), name]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {/* Alone in its size: figures of their own width, or a «1» would stand off the edge */}
          <p
            className={cn(
              'mt-1.5 text-[3rem] font-semibold leading-none tracking-[-0.035em] proportional-nums sm:text-[3.75rem]',
              fig.balance < 0 && 'text-destructive'
            )}
          >
            <span dir="ltr">{money(fig.balance)}</span>
          </p>
        </div>
        {canCount && (
          <Button size="sm" variant="outline" onClick={() => onCount(box)} className="shrink-0">
            <IconScale />
            {t('treasury.countAction')}
          </Button>
        )}
      </div>
      <div className="space-y-1 not-empty:mt-2.5">
        {fig.balance < 0 && <p className="font-semibold text-destructive">{t('treasury.deficit')}</p>}
        {showOwed && (
          <p className="font-semibold text-warning">
            <MetaParts
              parts={[
                t('treasury.owedSummary', { amount: fmtAmount(fig.owed) }),
                // A deficit's «−» isolated left-to-right: in Arabic it would otherwise trail the figure
                t('treasury.afterOwed', { amount: `\u2066${money(fig.balance - fig.owed)}\u2069` }),
              ]}
            />
          </p>
        )}
        {/* The period begun with the caisse already open: what it held the evening before */}
        {period && !period.started && period.openingDate && (
          <p className="text-muted-foreground">
            {t('treasury.openingOn', { date: fmtDate(period.openingDate) })}{' '}
            <span dir="ltr" className="font-medium tabular-nums text-foreground">
              {money(period.opening)}
            </span>
          </p>
        )}
        {startText &&
          (canCount && !period ? (
            <button
              type="button"
              onClick={() => onOpening(box)}
              aria-label={`${t('treasury.editOpening')} — ${startText}`}
              className={cn(lineButton, 'text-muted-foreground')}
            >
              <span>
                {startText}{' '}
                {start.inherited ? (
                  <span className="font-medium whitespace-nowrap text-primary">{t('treasury.setOwnCount')}</span>
                ) : (
                  <IconPencil className="ms-0.5 inline size-3.5 align-[-0.125em]" />
                )}
              </span>
            </button>
          ) : (
            <p className="text-muted-foreground">{startText}</p>
          ))}
      </div>
    </section>
  );
}

/** What came in, or what went out: the total, then each source of it on its own line. */
function FlowColumn({ label, total, items, empty }) {
  return (
    <section>
      <div className="flex items-baseline justify-between gap-3 text-[1.0625rem] font-semibold">
        <h2>{label}</h2>
        <p className="shrink-0 tabular-nums">{fmtAmount(total)}</p>
      </div>
      {items.length === 0 ? (
        <p className="mt-1.5 text-[0.8125rem] text-muted-foreground">{empty}</p>
      ) : (
        <dl className="mt-2 space-y-2 text-[0.9375rem] leading-snug sm:text-sm">
          {items.map((i) => (
            <div key={i.key} className="flex items-baseline justify-between gap-3">
              <dt className="min-w-0 text-muted-foreground">{i.label}</dt>
              <dd className="shrink-0 font-medium tabular-nums">{fmtAmount(i.amount)}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

/**
 * The period the page reads (G2), kept in its address: everything since the opening, this
 * month, the one before, the scout year, or two dates. It is the title of the figures and
 * of the movements under it; beside it, the days it covers.
 */
function PeriodTitle({ period, from, to, patch, t }) {
  const pick = (v) => patch({ period: v, ...(v === 'dates' ? {} : { from: '', to: '' }) });
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-1.5">
        <Select
          value={period}
          onChange={(e) => pick(e.target.value)}
          aria-label={t('treasury.period')}
          className="-ms-2.5 w-auto gap-1 border-transparent bg-transparent px-2.5 font-semibold hover:border-transparent hover:bg-accent/60 sm:h-9"
        >
          <option value="">{t('treasury.sinceOpening')}</option>
          <option value="month">{t('treasury.periodMonth')}</option>
          <option value="prev">{t('treasury.periodPrev')}</option>
          <option value="year">{t('treasury.periodYear')}</option>
          <option value="dates">{t('treasury.periodDates')}</option>
        </Select>
        {period && period !== 'dates' && (
          <p className="text-[0.8125rem] text-muted-foreground">{boxPeriodLabel({ from, to }, t)}</p>
        )}
      </div>
      {period === 'dates' && (
        <div className="mt-2 mb-6 grid grid-cols-2 gap-x-3 sm:max-w-md">
          <div className="space-y-1.5">
            <Label htmlFor="tr_from">{t('treasury.periodFrom')}</Label>
            <DatePicker id="tr_from" value={from} onChange={(e) => patch({ from: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tr_to">{t('treasury.periodTo')}</Label>
            <DatePicker id="tr_to" value={to} onChange={(e) => patch({ to: e.target.value })} />
          </div>
        </div>
      )}
    </div>
  );
}

const rowClass = 'flex min-h-15 w-full items-center gap-3 px-4 py-2.5 text-start sm:gap-4 sm:px-5';
const rowTap = 'focus-ring cursor-pointer transition-colors hover:bg-accent/40 focus-visible:[outline-offset:-2px]!';
const rowLines = '[--line-start:4.5rem] sm:[--line-start:5rem]';
const rowAmount = 'shrink-0 text-[0.9375rem] font-semibold tabular-nums';
// Where some lines unfold, the others and the month's figures leave room for the chevron: one column of amounts
const chevronPlace = 'pe-11 sm:pe-13';
// A line opened under its نشاط's: no day at its head, the نشاط's says it; its amount stands under the نشاط's
const nestedClass = 'flex min-h-12 w-full items-center gap-3 rounded-xl py-2.5 ps-3.5 pe-7 text-start sm:pe-8';

/** What a line says: its title, then the quiet facts that place it. */
function RowText({ title, meta, nested }) {
  return (
    <span className="min-w-0 flex-1">
      <span
        className={cn(
          'block font-medium leading-snug text-pretty [overflow-wrap:anywhere]',
          nested ? 'text-[0.9375rem] sm:text-sm' : 'text-[1.0625rem] sm:text-[0.9375rem]'
        )}
      >
        {/* «Groupe · Garçons»: the dot goes where the line breaks */}
        <bdi>{(title || '').split(' · ').flatMap((s, i) => (i ? [<Sep key={i} />, s] : s))}</bdi>
      </span>
      {meta.some(Boolean) && (
        <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">
          <MetaParts parts={meta} />
        </span>
      )}
    </span>
  );
}

// All caisses on screen: whose a line is comes first, in ink — it tells two of them apart
const boxPart = (tag) => tag && <span className="font-medium text-foreground">{tag}</span>;

/**
 * One movement: a نشاط's اشتراكات (one line per نشاط), a day of اشتراكات القادة (who
 * paid, how many months), the عناصر' monthly dues taken in a نشاط or on a day outside
 * one, a transfer, money given to or back from a camp, or a line written by hand, or
 * what a count found more or less than the book. What is written here opens for
 * correction; the other lines lead to where they are recorded.
 * `direction` 'move': a transfer between two caisses on screen, which moves nothing.
 * `nested`: one of a نشاط's movements, opened under its line — which already says the
 * day and the نشاط. A مصروف of it still owed is one of them.
 * `repeat`: the second line of a day leaves its place empty.
 * `folds`: other lines of the list unfold, this one leaves room for their chevron.
 */
function JournalRow({ r, t, lng, names, tag, repeat, folds, canEdit, canSessions, canEvents, canDues, canMembers, onEdit, nested = false }) {
  const { title, meta, isIn, move, owed } = rowText(r, { t, lng, names, nested });
  const body = (
    <>
      {!nested && <DayMark iso={r.date} repeat={repeat} className="self-start pt-0.5" />}
      <RowText
        title={title}
        nested={nested}
        meta={[
          boxPart(tag),
          owed && <span className="font-semibold text-warning">{t('treasury.statusOwed')}</span>,
          // The day is at the head of the line: the first fact would repeat it
          ...(nested ? meta : meta.slice(1)),
        ]}
      />
      {/* The sign and the colour of the amount alone say which way it went */}
      <span dir="ltr" className={cn(rowAmount, isIn && 'text-success', (move || owed) && 'text-muted-foreground')}>
        {move ? '' : isIn ? '+' : '−'}
        {fmtAmount(r.amount)}
      </span>
    </>
  );
  const cls = nested ? nestedClass : cn(rowClass, folds && chevronPlace);

  if (['entry', 'transfer', 'count'].includes(r.source) && canEdit)
    return (
      <button
        type="button"
        onClick={() => onEdit(r)}
        aria-label={`${t('common.edit')} — ${title} ${fmtAmount(r.amount)}`}
        className={cn(cls, rowTap)}
      >
        {body}
      </button>
    );
  // A camp's money is written and corrected on its page; dues taken in a نشاط lead to it,
  // those of a single عنصر outside one to his card
  const to =
    r.source === 'event'
      ? r.event_id && canEvents && `/events/${r.event_id}?tab=money`
      : r.source === 'session' || (r.source === 'member_dues' && r.session_id)
        ? canSessions && `/sessions/${r.session_id}`
        : r.source === 'dues'
          ? canDues && '/leaders?tab=dues'
          : r.source === 'member_dues' &&
            r.members.length === 1 &&
            r.members[0].id &&
            canMembers &&
            `/members/${r.members[0].id}?tab=dues`;
  return to ? (
    <Link to={to} className={cn(cls, rowTap)}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/**
 * A نشاط as one line: what it brought in, what it cost and what it left — won, lost or
 * even, as its own page says. Tapped, it opens on its movements — each corrected there
 * like any line, a مصروف still owed among them — and on the way to the نشاط.
 * `flow`: the journal shows only what came in or went out — the نشاط's share of it then.
 */
function SessionRow({ g, flow, t, tag, repeat, canSessions, rowProps }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const tone = resultTone(g.result);
  // Shown its مصاريف only, the sum is what was spent, not a loss: it reads like the
  // journal's other مصاريف, not in the red of a deficit
  const spentOnly = flow === 'out';
  // Without the day, which is at the head of the line, and nothing for a single movement, whose
  // amount already says it; what is still owed, last, in amber
  const facts = flow || g.items.length > 1 ? sessionMeta(g, flow, t).slice(1) : [];
  if (!flow && g.owed > 0)
    facts[facts.length - 1] = <span className="font-medium text-warning">{facts[facts.length - 1]}</span>;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={id}
        className={cn(rowClass, rowTap)}
      >
        <DayMark iso={g.date} repeat={repeat} className="self-start pt-0.5" />
        <RowText title={g.session_title} meta={[boxPart(tag), ...facts]} />
        <span dir="ltr" title={flow ? undefined : t(tone.key)} className={cn(rowAmount, !spentOnly && tone.className)}>
          {signed(g.result)}
        </span>
        {!flow && <span className="sr-only">{t(tone.key)}</span>}
        <IconChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-200', open && 'rotate-180')} />
      </button>
      {open && (
        // Under the title of its نشاط; the hairlines inside then start with its own text
        <div className="ms-(--line-start) me-4 mb-3 sm:me-5">
          <ul id={id} className="rounded-xl bg-field [--line-start:0.875rem]">
            {g.items.map((r) => (
              <li key={r.key} className={ITEM_LINE}>
                <JournalRow r={r} t={t} nested {...rowProps(r)} />
              </li>
            ))}
            {canSessions && (
              <li className={ITEM_LINE}>
                <Link
                  to={`/sessions/${g.session_id}`}
                  className={cn(nestedClass, 'focus-ring text-[0.8125rem] font-semibold text-primary hover:underline focus-visible:[outline-offset:-2px]!')}
                >
                  {t('treasury.openSession')}
                </Link>
              </li>
            )}
          </ul>
        </div>
      )}
    </>
  );
}

/**
 * What is still owed: مصاريف a قائد advanced or a shop gave on credit. They stay out
 * of their caisse until it pays them — the oldest first.
 */
function OwedCard({ owed, total, t, tagOf, canManage, onEdit, onPay }) {
  const thisYear = todayISO().slice(0, 4);
  return (
    <Card className="pb-2">
      <div className="px-4 pt-4 pb-1.5 sm:px-5">
        <div className="flex items-baseline justify-between gap-3">
          <CardTitle>{t('treasury.owedTitle')}</CardTitle>
          <span className="shrink-0 text-[1.0625rem] font-semibold tabular-nums text-warning">{fmtAmount(total)}</span>
        </div>
        <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">{t('treasury.owedSubtitle')}</p>
      </div>
      <ul className={rowLines}>
        {owed.map((x) => {
          const text = (
            <>
              <DayMark iso={x.spent_on} sub="month" className="self-start pt-0.5" />
              <RowText
                title={x.label}
                meta={[
                  boxPart(tagOf(x)),
                  t('treasury.owedRowTo', { name: x.owed_to }),
                  // The day at the head of the line does not say its year
                  x.spent_on.slice(0, 4) !== thisYear && x.spent_on.slice(0, 4),
                  t(`treasury.cat_${x.category}`),
                  x.session_title && t('treasury.forSession', { title: x.session_title }),
                ]}
              />
            </>
          );
          const amount = (
            <span dir="ltr" className={rowAmount}>
              {fmtAmount(x.amount)}
            </span>
          );
          return (
            <li key={x.key} className={cn(ITEM_LINE, 'flex items-center')}>
              {canManage ? (
                <>
                  <button
                    type="button"
                    onClick={() => onEdit(x)}
                    aria-label={`${t('common.edit')} — ${x.label} ${fmtAmount(x.amount)}`}
                    className={cn(rowClass, rowTap, 'min-w-0 flex-1 pe-2 sm:pe-2')}
                  >
                    {text}
                  </button>
                  {/* On a phone the button sits under its amount: beside it, the name of
                      what was bought was left a third of the line */}
                  <div className="flex shrink-0 flex-col items-end gap-1 py-2.5 pe-4 sm:flex-row sm:items-center sm:gap-4 sm:pe-5">
                    {amount}
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => onPay(x)}
                      aria-label={`${t('treasury.pay')} — ${x.label} ${fmtAmount(x.amount)}`}
                    >
                      {t('treasury.pay')}
                    </Button>
                  </div>
                </>
              ) : (
                <div className={rowClass}>
                  {text}
                  {amount}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** What the caisse will hold after, or that it does not hold that much */
function LeftAfter({ after, t }) {
  if (after === null || after === undefined) return null;
  return (
    <p className={cn('text-sm', after < 0 ? 'font-medium text-destructive' : 'text-muted-foreground')}>
      {after < 0 ? t('treasury.boxShort') : t('treasury.leftAfter', { amount: money(after) })}
    </p>
  );
}

/**
 * Paying what is owed, out of its own caisse: the day it left (today unless told
 * otherwise), and what the caisse holds once it has.
 */
function PayDialog({ entry, box, boxLabel, onClose, onSaved, t }) {
  const [date, setDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!entry) return;
    setError(null);
    setDate(todayISO());
  }, [entry]);

  async function save(e) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      onSaved(await api.post(`/treasury/entries/${entry.id}/pay`, { date }), 'treasury.expensePaid');
    } catch (err) {
      setError(displayError(err));
    } finally {
      setSaving(false);
    }
  }

  const openingDate = box?.start?.date;
  return (
    <Dialog
      open={!!entry}
      onClose={onClose}
      title={t('treasury.payTitle')}
      footer={
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="treasury-pay-form" loading={saving}>
            {t('treasury.payConfirm')}
          </Button>
        </div>
      }
    >
      {entry && (
        <form id="treasury-pay-form" onSubmit={save} className="space-y-4">
          <div className="flex items-start justify-between gap-3 rounded-xl bg-field px-4 py-3">
            <div className="min-w-0">
              <p className="font-medium [overflow-wrap:anywhere]">
                <bdi>{entry.label}</bdi>
              </p>
              {/* Whose debt and which caisse, each kept whole — the caisse's own «·» included */}
              <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
                <MetaParts parts={[t('treasury.owedRowTo', { name: entry.owed_to }), boxLabel]} />
              </p>
            </div>
            <p dir="ltr" className="shrink-0 font-semibold tabular-nums">
              {fmtAmount(entry.amount)}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pay_date">{t('treasury.paidOn')}</Label>
            <DatePicker
              id="pay_date"
              required
              clearable={false}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <LeftAfter after={box?.start ? box.balance - entry.amount : null} t={t} />
          {openingDate && date && date < openingDate && (
            <p className="text-sm font-medium text-warning">
              {t('treasury.beforeOpening', { date: fmtDate(openingDate) })}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          )}
        </form>
      )}
    </Dialog>
  );
}

/**
 * Moving money from a caisse the قائد holds to another of its قسم: a فرقة handing the
 * فوج what it collected, the فوج giving a فرقة what it needs. Both caisses change; the
 * total does not.
 */
function TransferDialog({ open, transfer, boxes, defaultFrom, nameOf, onClose, onSaved, t }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [form, setForm] = useState({ from: '', to: '', amount: '', date: '', label: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const held = boxes.filter((b) => b.visible);
  const targetsOf = (fromKey) => {
    const from = boxes.find((b) => b.key === fromKey);
    return from ? boxes.filter((b) => b.section === from.section && b.key !== from.key) : [];
  };

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (transfer) {
      setForm({
        from: transfer.from,
        to: transfer.to,
        amount: String(transfer.amount),
        date: transfer.date,
        label: transfer.label || '',
      });
      return;
    }
    const from = defaultFrom || held[0]?.key || '';
    const targets = targetsOf(from);
    // A فرقة hands its money to the فوج; the فوج gives to a فرقة
    const to = targets.find((b) => !b.branch_id)?.key || targets[0]?.key || '';
    setForm({ from, to, amount: '', date: todayISO(), label: '' });
  }, [open, transfer]); // eslint-disable-line react-hooks/exhaustive-deps -- the boxes on opening

  function setFrom(e) {
    const from = e.target.value;
    setForm((f) => {
      const targets = targetsOf(from);
      return { ...f, from, to: targets.some((b) => b.key === f.to) ? f.to : targets[0]?.key || '' };
    });
  }

  async function save(e) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const body = {
        from: form.from,
        to: form.to,
        amount: Number(form.amount),
        date: form.date,
        label: form.label.trim() || null,
      };
      const res = transfer
        ? await api.put(`/treasury/transfers/${transfer.id}`, body)
        : await api.post('/treasury/transfers', body);
      onSaved(res, transfer ? 'treasury.transferUpdated' : 'treasury.transferAdded');
    } catch (err) {
      setError(displayError(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (
      !(await confirm({
        title: t('treasury.editTransfer'),
        message: t('treasury.deleteTransferConfirm', { amount: fmtAmount(transfer.amount) }),
        confirmLabel: t('common.delete'),
      }))
    )
      return;
    try {
      onSaved(await api.del(`/treasury/transfers/${transfer.id}`), 'treasury.transferDeleted');
    } catch (err) {
      toast.error(displayError(err));
    }
  }

  const from = boxes.find((b) => b.key === form.from);
  // Editing: what the transfer already took out goes back before the new amount leaves
  const back = transfer && transfer.from === form.from && from?.start && transfer.date >= from.start.date ? transfer.amount : 0;
  const after = from?.start && form.amount ? from.balance + back - Number(form.amount) : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t(transfer ? 'treasury.editTransfer' : 'treasury.transferTitle')}
      footer={
        <div className="flex items-center gap-2">
          {transfer && (
            <Button variant="destructive-ghost" className="me-auto -ms-2 max-sm:w-11 max-sm:px-0" onClick={remove}>
              <IconTrash />
              <span className="max-sm:sr-only">{t('common.delete')}</span>
            </Button>
          )}
          <div className="ms-auto flex gap-2">
            <Button variant="outline" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="treasury-transfer-form" loading={saving}>
              {t('common.save')}
            </Button>
          </div>
        </div>
      }
    >
      <form id="treasury-transfer-form" onSubmit={save} className="space-y-4">
        {/* One above the other on a phone: half a sheet cuts «Groupe · Francophones garçons» */}
        <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="tr_from">{t('treasury.transferFrom')}</Label>
            <Select id="tr_from" value={form.from} onChange={setFrom}>
              {held.map((b) => (
                <option key={b.key} value={b.key}>
                  {nameOf(b.key)}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tr_to">{t('treasury.transferTo')}</Label>
            <Select id="tr_to" value={form.to} onChange={set('to')}>
              {targetsOf(form.from).map((b) => (
                <option key={b.key} value={b.key}>
                  {nameOf(b.key)}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="tr_amount">{t('treasury.amount')}</Label>
            <AmountInput
              id="tr_amount"
              required
              value={form.amount}
              onChange={set('amount')}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tr_date">{t('common.date')}</Label>
            <DatePicker id="tr_date" required clearable={false} value={form.date} onChange={set('date')} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="tr_label">{t('treasury.transferNote')}</Label>
          <Input
            id="tr_label"
            maxLength={200}
            autoComplete="off"
            placeholder={t('treasury.transferNoteHint')}
            value={form.label}
            onChange={set('label')}
          />
        </div>
        <LeftAfter after={after} t={t} />
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

/**
 * Opening a caisse, or correcting its opening: the amount counted in it on the morning
 * of a day. Everything recorded from that day on is added to it. A فرقة's caisse that
 * started empty with the فوج's gets its own count here. `box` null: the form asks
 * which caisse.
 */
function OpeningDialog({ open, box, boxes, nameOf, onClose, onSaved, t }) {
  const [form, setForm] = useState({ box: '', amount: '', date: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const held = boxes.filter((b) => b.visible);
  const current = box?.start && !box.start.inherited ? box.start : null;

  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm({
      box: box?.key || held[0]?.key || '',
      amount: current ? String(current.amount) : '',
      date: current?.date || todayISO(),
    });
  }, [open, box]); // eslint-disable-line react-hooks/exhaustive-deps -- the boxes on opening

  async function save(e) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await api.put('/treasury/opening', {
        box: form.box,
        amount: Number(form.amount),
        date: form.date,
      });
      onSaved(res, current ? 'treasury.openingUpdated' : 'treasury.openingSaved');
    } catch (err) {
      setError(displayError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={box ? `${t('treasury.openingTitle')} — ${nameOf(box.key)}` : t('treasury.openingTitle')}
      footer={
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="treasury-opening-form" loading={saving}>
            {t('common.save')}
          </Button>
        </div>
      }
    >
      <form id="treasury-opening-form" onSubmit={save} className="space-y-4">
        {!box && held.length > 1 && (
          <div className="space-y-1.5">
            <Label htmlFor="op_box">{t('treasury.box')}</Label>
            <Select id="op_box" value={form.box} onChange={(e) => setForm((f) => ({ ...f, box: e.target.value }))}>
              {held.map((b) => (
                <option key={b.key} value={b.key}>
                  {nameOf(b.key)}
                </option>
              ))}
            </Select>
          </div>
        )}
        <div className="grid grid-cols-2 gap-x-3 gap-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="op_amount">{t('treasury.openingAmount')}</Label>
            <AmountInput
              id="op_amount"
              required
              value={form.amount}
              onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="op_date">{t('treasury.openingDate')}</Label>
            <DatePicker
              id="op_date"
              required
              clearable={false}
              value={form.date}
              onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
            />
          </div>
        </div>
        <p className="text-[0.8125rem] text-muted-foreground">{t('treasury.openingHint')}</p>
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

/**
 * Balancing a caisse: the amount really in it, counted on a day, against what its lines
 * say it holds by then. The gap is written into the caisse with its reason, so its
 * balance becomes what was counted. `box` null: the form asks which caisse. `count`:
 * a balancing redone — the book is reckoned without it.
 */
function CountDialog({ open, count, box, boxes, rows, nameOf, onClose, onSaved, t }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [form, setForm] = useState({ box: '', counted: '', date: '', reason: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const opened = boxes.filter((b) => b.visible && b.start);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm(
      count
        ? { box: count.box, counted: String(count.counted), date: count.date, reason: count.label || '' }
        : { box: box?.key || opened[0]?.key || '', counted: '', date: todayISO(), reason: '' }
    );
  }, [open, count]); // eslint-disable-line react-hooks/exhaustive-deps -- the boxes on opening

  const target = boxes.find((b) => b.key === form.box);
  const book = bookBalanceOn(target, rows, form.date, count);
  const counted = form.counted === '' ? null : Number(form.counted);
  const gap = book === null || counted === null || !Number.isFinite(counted) ? null : Math.round((counted - book) * 100) / 100;
  const early = target?.start && form.date && form.date < target.start.date;

  async function save(e) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const body = { box: form.box, counted, date: form.date, reason: form.reason.trim() };
      const res = count
        ? await api.put(`/treasury/counts/${count.id}`, body)
        : await api.post('/treasury/counts', body);
      onSaved(res, count ? 'treasury.countUpdated' : 'treasury.countSaved');
    } catch (err) {
      setError(displayError(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (
      !(await confirm({
        title: t('treasury.editCount'),
        message: t('treasury.deleteCountConfirm', { amount: fmtAmount(count.amount) }),
        confirmLabel: t('common.delete'),
      }))
    )
      return;
    try {
      onSaved(await api.del(`/treasury/counts/${count.id}`), 'treasury.countDeleted');
    } catch (err) {
      toast.error(displayError(err));
    }
  }

  const title = count ? t('treasury.editCount') : t('treasury.countTitle');
  const fixed = count || box;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={fixed && target ? `${title} — ${nameOf(target.key)}` : title}
      description={t('treasury.countIntro')}
      footer={
        <div className="flex items-center gap-2">
          {count && (
            <Button variant="destructive-ghost" className="me-auto -ms-2 max-sm:w-11 max-sm:px-0" onClick={remove}>
              <IconTrash />
              <span className="max-sm:sr-only">{t('common.delete')}</span>
            </Button>
          )}
          <div className="ms-auto flex gap-2">
            <Button variant="outline" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="treasury-count-form" loading={saving} disabled={!!early || gap === 0}>
              {count ? t('common.save') : t('treasury.countAction')}
            </Button>
          </div>
        </div>
      }
    >
      <form id="treasury-count-form" onSubmit={save} className="space-y-4">
        {!fixed && opened.length > 1 && (
          <div className="space-y-1.5">
            <Label htmlFor="ct_box">{t('treasury.box')}</Label>
            <Select id="ct_box" value={form.box} onChange={set('box')}>
              {opened.map((b) => (
                <option key={b.key} value={b.key}>
                  {nameOf(b.key)}
                </option>
              ))}
            </Select>
          </div>
        )}
        <div className="grid grid-cols-2 gap-x-3 gap-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ct_amount">{t('treasury.countedAmount')}</Label>
            <AmountInput
              id="ct_amount"
              required
              value={form.counted}
              onChange={set('counted')}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ct_date">{t('treasury.openingDate')}</Label>
            <DatePicker id="ct_date" required clearable={false} value={form.date} onChange={set('date')} />
          </div>
        </div>
        {early ? (
          <p role="alert" className="text-sm font-medium text-warning">
            {t('treasury.countBeforeOpening', { date: fmtDate(target.start.date) })}
          </p>
        ) : (
          book !== null && (
            <dl className="divide-y divide-border rounded-xl bg-field px-4 text-sm">
              <div className="flex items-baseline justify-between gap-3 py-2.5">
                <dt className="text-muted-foreground">{t('treasury.countBook')}</dt>
                <dd dir="ltr" className="font-medium tabular-nums">
                  {money(book)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 py-2.5">
                <dt className="text-muted-foreground">{t('treasury.countCounted')}</dt>
                <dd dir="ltr" className="font-medium tabular-nums">
                  {counted === null ? '—' : fmtAmount(counted)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 py-2.5">
                <dt className="font-medium">{t('treasury.countGap')}</dt>
                <dd
                  className={cn(
                    'font-semibold tabular-nums',
                    gap > 0 && 'text-success',
                    gap < 0 && 'text-destructive'
                  )}
                >
                  {gap === null ? (
                    '—'
                  ) : gap === 0 ? (
                    fmtAmount(0)
                  ) : (
                    <>
                      <span dir="ltr">
                        {gap > 0 ? '+' : '−'}
                        {fmtAmount(Math.abs(gap))}
                      </span>{' '}
                      <span className="font-medium">{t(gap > 0 ? 'treasury.countOver' : 'treasury.countShort')}</span>
                    </>
                  )}
                </dd>
              </div>
            </dl>
          )
        )}
        {gap === 0 && <p className="text-sm font-medium text-success">{t('treasury.countExact')}</p>}
        {gap !== null && gap !== 0 && (
          <p className="text-sm text-muted-foreground">{t('treasury.countAfter', { amount: fmtAmount(counted) })}</p>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="ct_reason">{t('treasury.countReason')}</Label>
          <Input
            id="ct_reason"
            required
            maxLength={200}
            autoComplete="off"
            placeholder={t('treasury.countReasonHint')}
            value={form.reason}
            onChange={set('reason')}
          />
        </div>
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

/** The caisses and the balance, on the sky, while the ledger loads. */
function HeadSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true">
      <div className="flex gap-2 overflow-hidden">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-14 w-26 shrink-0 rounded-xl" />
        ))}
      </div>
      <div className="space-y-2">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-12 w-56 sm:h-15" />
      </div>
    </div>
  );
}

function LedgerSkeleton() {
  return (
    <Card aria-busy="true" className="p-4 sm:p-5">
      <Skeleton className="h-5 w-40" />
      <div className="mt-4 grid gap-x-10 gap-y-6 sm:grid-cols-2">
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="space-y-2.5">
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
          </div>
        ))}
      </div>
    </Card>
  );
}

/**
 * الصناديق: a caisse for the فوج and one for each فرقة. Picked, a caisse says what is in
 * it now, what came in and went out since it was opened, what it still owes, then every
 * movement month by month — «Toutes» puts them together. The أمين المال writes the
 * مصاريف, the تبرعات and the transfers here; اشتراكات الأنشطة go to their فرقة's caisse
 * on their own, اشتراكات القادة to the فوج's, a نشاط's مصاريف from its page.
 */
export default function Treasury() {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const toast = useToast();
  const { has } = usePerms();
  const { section } = useSection();
  const both = !section;
  const ledger = useFetch('/treasury');
  const [sp, patch] = useUrlFilters();
  const flow = FLOWS.includes(sp.get('flow')) ? sp.get('flow') : '';
  // La période (G2) : '' tout depuis l'ouverture ; ?from=&to= ne servent qu'à «Dates»
  const period = PERIODS.includes(sp.get('period')) ? sp.get('period') : '';
  const { from, to } = periodRange(period, todayISO(), { from: sp.get('from') || '', to: sp.get('to') || '' });
  // { direction, entry } while a line is written or corrected
  const [entryDialog, setEntryDialog] = useState(null);
  // { box } while a caisse is opened or its opening corrected (box null: asked)
  const [openingDialog, setOpeningDialog] = useState(null);
  // The owed مصروف being paid
  const [paying, setPaying] = useState(null);
  // { transfer } while one is written or corrected
  const [transferDialog, setTransferDialog] = useState(null);
  // { box, count } while a caisse is balanced (box null: asked) or a balancing redone
  const [countDialog, setCountDialog] = useState(null);

  const data = ledger.data;
  // What this account writes in the caisses, action by action (treasury.entries / transfers / counts)
  const canEntries = !!data?.can_entries;
  const canTransfers = !!data?.can_transfers;
  const canCounts = !!data?.can_counts;
  const canManage = canEntries || canTransfers || canCounts;
  // The caisse on screen: one asked for in the address, else all of them together —
  // or the only one there is; its lines in the direction asked for
  const viewOf = (direction) =>
    ledgerView(data, { box: sp.get('box') || '', flow: direction, from, to, today: todayISO() });
  const { boxes, byKey, held, multi, sel, owed, rows, months, fig, balanceOf } = viewOf(flow);
  const nameOf = (key) => boxName(byKey[key], t, lng, { both });
  const shortOf = (b) => boxName(b, t, lng, { both, short: true });
  const names = {
    short: (key) => shortOf(byKey[key]),
    inline: (key) => boxName(byKey[key], t, lng, { both, inline: true }),
  };
  const anyOpen = held.some((b) => b.start);
  const openings = Object.fromEntries(held.filter((b) => b.start).map((b) => [b.key, b.start.date]));

  // All caisses on screen: each line says whose it is
  const tagOf = (r) => (!sel && multi && r.direction !== 'move' ? shortOf(byKey[r.box]) : null);
  const folds = rows.some((r) => r.source === 'session_group');
  // A transfer is corrected by whoever holds the caisse it left
  const canEditRow = (r) =>
    r.source === 'transfer'
      ? canTransfers && !!byKey[r.from]?.visible
      : r.source === 'count'
        ? canCounts
        : canEntries;
  // Somewhere to send money: another caisse of a held one's قسم
  const canTransfer = held.some((h) => boxes.some((b) => b.section === h.section && b.key !== h.key));
  const writeBox = sel?.key || held.find((b) => b.start)?.key || held[0]?.key;
  // What a journal line needs besides itself, whether on its own or under its نشاط
  const rowProps = (r) => ({
    lng,
    names,
    canEdit: canEditRow(r),
    canSessions: has('sessions.read'),
    canEvents: has('events.read'),
    canDues: has('leaders.dues'),
    canMembers: has('members.read'),
    onEdit: (x) =>
      x.source === 'transfer'
        ? setTransferDialog({ transfer: x })
        : x.source === 'count'
          ? setCountDialog({ box: null, count: x })
          : setEntryDialog({ direction: x.direction, entry: x }),
  });

  const saved = (res, key) => {
    setEntryDialog(null);
    setOpeningDialog(null);
    setPaying(null);
    setTransferDialog(null);
    setCountDialog(null);
    ledger.setData(res);
    toast.success(t(key));
  };

  const loading = ledger.loading || !data;
  // A caisse picked but not opened yet: nothing in it to show
  const shut = !!sel && !sel.start;
  const income = INCOME_SOURCES.map((k) => ({ key: k, label: t(`treasury.in_${k}`), amount: fig?.income[k] })).filter(
    (i) => i.amount > 0
  );
  const spent = OUT_FIGURES.map((k) => ({ key: k, label: t(`treasury.cat_${k}`), amount: fig?.expenses[k] }))
    .filter((i) => i.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  return (
    <div className="space-y-5">
      <PageHeader title={t('treasury.title')} beside>
        {canManage && anyOpen && (
          <>
            {canEntries && (
              <HeaderAction
                icon={<IconHandHeart />}
                label={t('treasury.addIncome')}
                onClick={() => setEntryDialog({ direction: 'in', entry: null })}
              />
            )}
            {canTransfers && canTransfer && (
              <HeaderAction
                icon={<IconTransfer />}
                label={t('treasury.addTransfer')}
                onClick={() => setTransferDialog({ transfer: null })}
              />
            )}
            {/* The one action that keeps its word on a phone, the short one: a «+» alone
                would not say of what. A caisse picked but not yet opened: «Ouvrir la caisse»
                is the filled action */}
            {canEntries && (
              <Button
                variant={shut && canCounts ? 'outline' : 'default'}
                onClick={() => setEntryDialog({ direction: 'out', entry: null })}
                className="max-sm:gap-1.5 max-sm:px-3.5"
              >
                <IconPlus strokeWidth={2.25} />
                <span className="sm:hidden">{t('treasury.addExpenseShort')}</span>
                <span className="hidden sm:inline">{t('treasury.addExpense')}</span>
              </Button>
            )}
          </>
        )}
      </PageHeader>

      {ledger.error ? null : loading ? (
        <HeadSkeleton />
      ) : (
        anyOpen && (
          <>
            {multi && (
              <BoxSwitcher
                held={held}
                balanceOf={balanceOf}
                total={from || to ? held.reduce((n, b) => n + (balanceOf(b) ?? 0), 0) : data.summary.balance}
                owed={data.summary.owed}
                value={sel?.key || ''}
                onSelect={(key) => patch({ box: key })}
                t={t}
                lng={lng}
              />
            )}
            {!shut && (
              <Balance
                fig={fig}
                box={sel}
                // No chips to say whose caisse this is: the only one the قائد holds
                name={!multi && sel ? shortOf(sel) : null}
                canCount={canCounts}
                onOpening={(box) => setOpeningDialog({ box })}
                onCount={(box) => setCountDialog({ box, count: null })}
                t={t}
              />
            )}
          </>
        )
      )}

      <DetailSheet>
        {ledger.error ? (
          <ErrorState message={t('error.loadFailed')} onRetry={ledger.reload} retryLabel={t('error.retry')} />
        ) : loading ? (
          <LedgerSkeleton />
        ) : !anyOpen || shut ? (
          <Card>
            <EmptyState
              icon={<IconWallet className="h-6 w-6" />}
              title={shut ? t('treasury.boxNotOpenTitle', { name: nameOf(sel.key) }) : t('treasury.notOpenTitle')}
              action={
                canCounts && (
                  <Button onClick={() => setOpeningDialog({ box: anyOpen ? sel : null })}>
                    <IconWallet />
                    {t('treasury.openAction')}
                  </Button>
                )
              }
            >
              {t(canCounts ? 'treasury.notOpenHint' : 'treasury.notOpenReadonly')}
            </EmptyState>
          </Card>
        ) : (
          <>
            <Card className="p-4 max-sm:pt-0 sm:p-5 sm:pt-3.5">
              <PeriodTitle period={period} from={from} to={to} patch={patch} t={t} />
              <div className="mt-2 grid gap-x-12 gap-y-7 sm:grid-cols-2">
                <FlowColumn
                  label={t('treasury.income')}
                  total={fig.income.total}
                  items={income}
                  empty={t('treasury.nothingYet')}
                />
                <FlowColumn
                  label={t('treasury.expenses')}
                  total={fig.expenses.total}
                  items={spent}
                  empty={t('treasury.nothingYet')}
                />
              </div>
            </Card>

            {owed.length > 0 && (
              <OwedCard
                owed={owed}
                total={owed.reduce((n, x) => n + x.amount, 0)}
                t={t}
                tagOf={tagOf}
                canManage={canEntries}
                onEdit={(entry) => setEntryDialog({ direction: 'out', entry })}
                onPay={setPaying}
              />
            )}

            <Card className="pb-2">
              <div className="flex items-center justify-between gap-3 px-4 pt-3 sm:px-5">
                <CardTitle>{t('treasury.journal')}</CardTitle>
                {/* The file holds what is on screen: the caisse picked (or all of
                    them) and the direction the journal shows */}
                <ExportPdfButton
                  kind="treasury"
                  id={0}
                  query={new URLSearchParams(
                    Object.entries({ box: sel?.key || '', flow, from, to }).filter(([, v]) => v)
                  ).toString()}
                  compact
                  size="sm"
                  className="shrink-0"
                />
              </div>
              <SheetTabs
                className="pt-0"
                label={t('treasury.journal')}
                value={flow}
                onChange={(v) => patch({ flow: v })}
                options={[
                  { value: '', label: t('treasury.filterAll') },
                  { value: 'in', label: t('treasury.filterIn') },
                  { value: 'out', label: t('treasury.filterOut') },
                ].map((o) => ({ ...o, count: (o.value === flow ? rows : viewOf(o.value).rows).length }))}
              />
              {rows.length === 0 ? (
                <EmptyState
                  icon={<IconInbox className="h-6 w-6" />}
                  title={t(
                    flow === 'in'
                      ? 'treasury.emptyFilterIn'
                      : flow === 'out'
                        ? 'treasury.emptyFilterOut'
                        : from || to
                          ? 'treasury.emptyPeriod'
                          : 'treasury.emptyJournal'
                  )}
                >
                  {!flow && !(from || to) && t('treasury.emptyJournalHint')}
                </EmptyState>
              ) : (
                months.map((m) => (
                  <section key={m.key} aria-label={fmtMonth(m.key, lng)}>
                    {/* Its name stays in view while its lines go by */}
                    <div
                      className={cn(
                        'sticky top-0 z-10 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 bg-card px-4 pt-4 pb-1.5 sm:px-5',
                        folds && chevronPlace
                      )}
                    >
                      <h3 className="text-sm font-semibold">{fmtMonth(m.key, lng)}</h3>
                      <p dir="ltr" className="flex gap-3 text-[0.8125rem] font-medium tabular-nums">
                        {m.in > 0 && <span className="text-success">+{fmtAmount(m.in)}</span>}
                        {m.out > 0 && <span className="text-muted-foreground">−{fmtAmount(m.out)}</span>}
                      </p>
                    </div>
                    <ul className={rowLines}>
                      {m.rows.map((r, i) => {
                        const line = { t, tag: tagOf(r), repeat: i > 0 && m.rows[i - 1].date === r.date };
                        return (
                          <li key={r.key} className={ITEM_LINE}>
                            {r.source === 'session_group' ? (
                              <SessionRow g={r} flow={flow} canSessions={has('sessions.read')} rowProps={rowProps} {...line} />
                            ) : (
                              <JournalRow r={r} folds={folds} {...line} {...rowProps(r)} />
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))
              )}
            </Card>
          </>
        )}

        {/* G1 : cotisations en retard, par فرقة — même calcul que la fiche et la liste */}
        {has('members.dues.read') && <DuesArrearsCard />}
      </DetailSheet>

      {canManage && (
        <>
          <TreasuryEntryDialog
            open={!!entryDialog}
            onClose={() => setEntryDialog(null)}
            direction={entryDialog?.direction || 'out'}
            entry={entryDialog?.entry ?? null}
            endpoint="/treasury/entries"
            openings={openings}
            boxes={held}
            defaultBox={writeBox}
            bothSections={both}
            onSaved={saved}
          />
          <PayDialog
            entry={paying}
            box={paying ? byKey[paying.box] : null}
            boxLabel={paying ? names.short(paying.box) : ''}
            onClose={() => setPaying(null)}
            onSaved={saved}
            t={t}
          />
          <TransferDialog
            open={!!transferDialog}
            transfer={transferDialog?.transfer ?? null}
            boxes={boxes}
            defaultFrom={sel?.key}
            nameOf={names.short}
            onClose={() => setTransferDialog(null)}
            onSaved={saved}
            t={t}
          />
          <CountDialog
            open={!!countDialog}
            count={countDialog?.count ?? null}
            box={countDialog?.box ?? null}
            boxes={boxes}
            rows={data?.rows || []}
            nameOf={names.short}
            onClose={() => setCountDialog(null)}
            onSaved={saved}
            t={t}
          />
          <OpeningDialog
            open={!!openingDialog}
            box={openingDialog?.box ?? null}
            boxes={boxes}
            nameOf={names.short}
            onClose={() => setOpeningDialog(null)}
            onSaved={saved}
            t={t}
          />
        </>
      )}
    </div>
  );
}
