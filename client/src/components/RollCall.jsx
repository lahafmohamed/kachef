import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { avatarName, fmtAmount, memberName } from '../utils';
import AmountInput from './AmountInput';
import { ABSENCE_REASONS } from './Followup';
import { DuesChip } from './MemberDues';
import {
  Avatar,
  Badge,
  Button,
  cn,
  Dialog,
  Label,
  SegmentedControl,
  Select,
  IconAlert,
  IconArrow,
  IconCalendar,
  IconCheck,
  IconCoins,
  IconMore,
  IconSearch,
  IconX,
} from './ui';

/*
 * The roll call as it is really taken: everyone starts absent, and the قائد taps who is
 * here. One tap a child, anywhere on the line; the rest — excused, a reason, money — is
 * behind the line's own button, so sixty lines stay sixty names.
 */

export const MEMBER_STATUSES = [
  { value: 'present', key: 'session.present', tone: 'primary', badge: 'default' },
  { value: 'absent', key: 'session.absent', tone: 'destructive-soft', badge: 'destructive' },
  { value: 'excused', key: 'session.excused', tone: 'warning-soft', badge: 'warning' },
];

/** How far the call is: the sun crossing the day. */
export function DayBar({ value, label, className }) {
  const pct = Math.max(0, Math.min(100, value || 0));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn('relative mx-1 h-1 rounded-full bg-foreground/10', className)}
    >
      <span
        className="absolute inset-y-0 start-0 rounded-full bg-linear-to-r from-sun/25 to-sun transition-[width] duration-400 ease-(--ease-out-soft) rtl:bg-linear-to-l"
        style={{ width: `${pct}%` }}
      />
      <span
        className="absolute top-1/2 size-4 -translate-y-1/2 rounded-full bg-[radial-gradient(circle_at_38%_32%,#ffe2a0,var(--sun)_62%)] shadow-[0_0_0_4px_color-mix(in_oklab,var(--sun)_22%,transparent),0_2px_6px_rgb(190_110_10/0.35)] transition-[inset-inline-start] duration-400 ease-(--ease-out-soft)"
        style={{ insetInlineStart: `calc(${pct}% - 0.5rem)` }}
      />
    </div>
  );
}

/**
 * The round tick at the end of a line. The word is on the line's button. `blank`: nobody
 * said anything about this child yet — a dotted ring, where an absent one's is whole.
 */
export function PresenceTick({ on, blank = false, className }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative grid size-7.5 shrink-0 place-items-center rounded-full transition-shadow',
        !on && (blank ? 'border-2 border-dotted border-muted-foreground/60' : 'ring-[1.5px] ring-inset ring-input'),
        className
      )}
    >
      <span className={cn('absolute inset-0 rounded-full bg-primary transition-transform duration-200 ease-(--ease-out-soft)', !on && 'scale-0')} />
      <IconCheck
        strokeWidth={2.6}
        className={cn('relative size-4.5 text-primary-foreground transition-opacity duration-150', on ? 'opacity-100' : 'opacity-0')}
      />
    </span>
  );
}

/**
 * One child. `can`: { mark, pay, money, dues } — what this account may do or see here.
 * Tapping turns «here» on, and off again back to absent, where everyone starts.
 * `showDues`: the list is narrowed to unpaid dues, so every line says its own.
 * The line lays itself out for the width of its list, which is the `@container`.
 */
export function RollRow({ m, can, mark, setPaid, fee, duesMonth, showDues: allDues = false, onDues, onMore, threshold = 3, onTapped }) {
  const { t } = useTranslation();
  // Tapping anywhere closes an amount being typed: that tap is spent on it, and must not
  // also mark the child it falls on
  const leavingField = useRef(false);
  const name = memberName(m);
  const here = m.status === 'present';
  const excused = m.status === 'excused';
  const late = m.dues?.late.length || 0;
  const streak = m.consecutive_absences >= threshold ? m.consecutive_absences : 0;
  // Money is taken from who came: on the other lines it waits behind the button
  const paid = m.paid !== null && m.paid !== undefined;
  const showFee = can.money && (paid || (here && fee > 0));
  const showDues = m.dues && (here || m.dues.month || allDues);
  const word = t(MEMBER_STATUSES.find((s) => s.value === m.status)?.key || 'session.unmarked');
  const alarm = streak > 0 ? t('member.consecutiveAbsences', { count: streak }) : null;
  const reason = m.reason ? t('followup.reasonShown', { reason: t(`followup.reason.${m.reason}`) }) : null;
  return (
    <li className="group/row relative flex min-h-14.5 items-center gap-3 px-4 py-1.5 before:absolute before:inset-e-4 before:top-0 before:inset-s-17 before:h-px before:bg-border first:before:hidden sm:px-5 sm:before:inset-e-5 sm:before:inset-s-18">
      {can.mark && (
        <button
          type="button"
          aria-pressed={here}
          aria-label={[name, word, reason, alarm].filter(Boolean).join(', ')}
          onPointerDown={() => {
            leavingField.current = !!document.activeElement?.closest('[data-inline-field]');
          }}
          onClick={(e) => {
            // detail 0: pressed from the keyboard, with no tap before it
            const spent = leavingField.current && e.detail > 0;
            leavingField.current = false;
            if (spent) return;
            mark(m.id, here ? 'absent' : 'present');
            onTapped?.(m.id);
          }}
          className="focus-ring absolute inset-x-1 inset-y-0.5 cursor-pointer rounded-xl transition-colors active:bg-field pointer-fine:hover:bg-accent/50"
        />
      )}
      {/* The face lights up when its child is here */}
      <Avatar
        photo={m.photo}
        name={avatarName(m)}
        className={cn('pointer-events-none relative transition-[background-color,color,filter] duration-200', !here && (m.photo ? 'opacity-70 grayscale' : 'bg-field text-muted-foreground'))}
      />
      <div className="pointer-events-none relative flex min-w-0 flex-1 flex-col @xl:flex-row @xl:items-center @xl:gap-3">
        <div className="min-w-0 @xl:flex-1">
          <span aria-hidden={can.mark || undefined} className="block text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] sm:text-base">
            <bdi>{name}</bdi>
          </span>
          {(alarm || reason) && (
            <span aria-hidden={can.mark || undefined} className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[0.8125rem] leading-snug">
              {alarm && (
                <span className="inline-flex items-center gap-1 font-medium text-destructive">
                  <IconAlert className="size-3.5" />
                  {alarm}
                </span>
              )}
              {reason && <span className="text-muted-foreground">{reason}</span>}
            </span>
          )}
        </div>
        {(showFee || showDues) && (
          // Around the two buttons the tap still falls through to the line. Only what is paid
          // has a fill, the rest starts where the name does; each keeps its width either way,
          // so paying one never moves the other. In Arabic a long month still fits beside «لم
          // يدفع» on a 360px phone, and a short one («آب») stays 44px wide to touch
          <div className="mt-1 flex flex-wrap items-center gap-1.5 @xl:mt-0 @xl:shrink-0">
            {showFee && (
              <div className="flex min-w-23 *:pointer-events-auto @xl:min-w-25.5 rtl:@max-xl:min-w-20">
                {can.pay ? (
                  <PaidCell m={m} fee={fee} onSave={(v) => setPaid(m.id, v)} />
                ) : (
                  <Badge variant={paid ? 'success' : 'outline'} className={cn(!paid && 'bg-transparent @max-xl:ps-0')}>
                    <IconCoins className="size-3" />
                    {paid ? fmtAmount(m.paid) : t('session.notPaid')}
                  </Badge>
                )}
              </div>
            )}
            {showDues && (
              <div
                className={cn(
                  'flex *:pointer-events-auto empty:hidden @xl:min-w-24 rtl:@xl:min-w-31',
                  !m.dues.month?.full && '*:bg-transparent @max-xl:*:min-w-11 @max-xl:*:justify-start @max-xl:*:px-0 @max-xl:*:hover:bg-transparent'
                )}
              >
                <DuesChip m={m} month={duesMonth} editable={can.dues} onOpen={() => onDues(m.id)} late={late} />
              </div>
            )}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={() => onMore(m.id)}
        aria-haspopup="dialog"
        aria-label={t('session.rollMore', { name })}
        title={t('session.rollMore', { name })}
        className="focus-ring relative -mx-1 flex h-11 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
      >
        <IconMore className="size-5" />
      </button>
      {excused ? (
        <span aria-hidden={can.mark || undefined} className="pointer-events-none relative rounded-full bg-warning-soft px-3 py-1.5 text-[0.8125rem] font-semibold leading-tight text-warning">
          {t('session.excusedShort')}
        </span>
      ) : can.mark || here ? (
        <PresenceTick on={here} blank={!m.status} className="pointer-events-none" />
      ) : (
        <span className="text-[0.8125rem] text-muted-foreground">{word}</span>
      )}
      {!can.mark && here && <span className="sr-only">{word}</span>}
    </li>
  );
}

/** Everything about one child in this نشاط, besides «here»: excused, the reason, the money, the file. */
export function RollSheet({ m, onClose, can, mark, setPaid, setReason, reasonEditable, fee, duesMonth, duesLabel, onDues, threshold = 3, where }) {
  const { t } = useTranslation();
  const away = m?.status === 'absent' || m?.status === 'excused';
  const late = m?.dues?.late.length || 0;
  const word = m && MEMBER_STATUSES.find((s) => s.value === m.status);
  return (
    <Dialog open={!!m} onClose={onClose} title={m ? <bdi>{memberName(m)}</bdi> : ''} description={where} size="sm" autoFocus={false} guard={false}>
      {m && (
        <div className="space-y-5">
          {(m.consecutive_absences >= threshold || late > 0) && (
            <div className="flex flex-wrap gap-1.5">
              {m.consecutive_absences >= threshold && (
                <Badge variant="destructive">
                  <IconAlert className="size-3" />
                  {t('member.consecutiveAbsences', { count: m.consecutive_absences })}
                </Badge>
              )}
              {late > 0 && (
                <Badge variant="warning">
                  <IconCalendar className="size-3" />
                  {t('session.duesLate', { count: late })}
                </Badge>
              )}
            </div>
          )}
          {can.mark ? (
            <SegmentedControl
              className="flex w-full"
              label={memberName(m)}
              value={m.status}
              onChange={(v) => mark(m.id, v)}
              options={MEMBER_STATUSES.map((s) => ({ ...s, label: t(s.key) }))}
            />
          ) : (
            <Badge variant={word?.badge || 'outline'} className="px-3 py-1 text-sm">
              {t(word?.key || 'session.unmarked')}
            </Badge>
          )}
          {away &&
            (reasonEditable ? (
              <div className="space-y-1.5">
                <Label htmlFor="roll-reason">{t('followup.reasonLabel')}</Label>
                <Select id="roll-reason" value={m.reason || ''} onChange={(e) => setReason(m.id, e.target.value || null)}>
                  <option value="">{t('followup.reasonNone')}</option>
                  {ABSENCE_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {t(`followup.reason.${r}`)}
                    </option>
                  ))}
                </Select>
              </div>
            ) : (
              m.reason && <p className="text-sm text-muted-foreground">{t('followup.reasonShown', { reason: t(`followup.reason.${m.reason}`) })}</p>
            ))}
          {(can.money || m.dues) && (
            <dl className="divide-y divide-border rounded-xl bg-field px-3.5 text-sm">
              {can.money && (
                <div className="flex min-h-13 items-center justify-between gap-3">
                  <dt>{t('session.subscriptions')}</dt>
                  <dd>
                    {can.pay ? (
                      <PaidCell m={m} fee={fee} onSave={(v) => setPaid(m.id, v)} named />
                    ) : (
                      <span className="font-semibold tabular-nums">{m.paid == null ? t('session.notPaid') : fmtAmount(m.paid)}</span>
                    )}
                  </dd>
                </div>
              )}
              {m.dues && (
                <div className="flex min-h-13 items-center justify-between gap-3">
                  <dt className="min-w-0">{duesLabel}</dt>
                  <dd>
                    <DuesChip m={m} month={duesMonth} editable={can.dues} onOpen={() => onDues(m.id)} />
                  </dd>
                </div>
              )}
            </dl>
          )}
          <Link
            to={`/members/${m.id}`}
            className="focus-ring flex min-h-12 items-center justify-between gap-3 rounded-xl bg-field px-3.5 text-sm font-semibold transition-colors hover:bg-secondary"
          >
            {t('session.openFile')}
            <IconArrow className="text-muted-foreground rtl:-scale-x-100" />
          </Link>
        </div>
      )}
    </Dialog>
  );
}

/**
 * خانة الاشتراك: زرّ يعرض المبلغ المدفوع، و ضغطه يفتح حقل رقم لتعديله.
 *
 * الضغطة الأولى تملأ الحقل بأجرة النشاط (sessions.fee) فالأغلب يدفعها كاملة و لا
 * يبقى إلا التأكيد؛ و من دفع مبلغًا آخر يكتبه. إفراغ الحقل يعيده «لم يدفع».
 */
function PaidCell({ m, fee, onSave, named = false }) {
  const { t } = useTranslation();
  const paid = m.paid !== null && m.paid !== undefined;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  // الهروب (Escape) يغلق الحقل بلا حفظ — و إغلاقه يطلق blur، فيُتخطّى مرّة واحدة
  const skipCommit = useRef(false);

  function open() {
    // A field given up with Escape leaves without a blur: this one starts afresh
    skipCommit.current = false;
    setValue(paid ? String(m.paid) : fee !== null && fee !== undefined ? String(fee) : '');
    setEditing(true);
  }

  function commit() {
    setEditing(false);
    const raw = value.trim();
    const next = raw === '' ? null : Number(raw);
    // رقم غير صالح: يُترك المبلغ كما كان بدل كتابة NaN
    if (raw !== '' && (!Number.isFinite(next) || next < 0)) return;
    if ((paid ? m.paid : null) === next) return;
    onSave(next);
  }

  if (editing)
    return (
      <AmountInput
        autoFocus
        data-inline-field=""
        className="h-11 w-28 text-center sm:h-9"
        aria-label={t('session.subscriptionOf', { name: memberName(m) })}
        placeholder={t('session.notPaid')}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => {
          if (skipCommit.current) {
            skipCommit.current = false;
            return;
          }
          commit();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            // Answered here: neither the window around it nor the browser (useBackDismiss)
            // may take it as a request to close
            e.stopPropagation();
            e.preventDefault();
            skipCommit.current = true;
            setEditing(false);
          }
        }}
      />
    );

  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={open}
      className={cn(
        'relative h-8 gap-1.5 rounded-md px-2.5 tabular-nums before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[""] sm:h-8 sm:before:content-none',
        named ? 'bg-card' : !paid && 'bg-transparent hover:text-foreground @max-xl:ps-0 @max-xl:hover:bg-transparent',
        paid ? 'bg-success-soft text-success hover:bg-success-soft' : 'text-muted-foreground'
      )}
      aria-label={t('session.subscriptionOf', { name: memberName(m) })}
    >
      <IconCoins className="size-3.5" />
      {paid ? fmtAmount(m.paid) : t('session.notPaid')}
    </Button>
  );
}

/**
 * How much of the page's bottom the phone keyboard covers. It does not resize the page
 * (iPhone always, Android by default), so a bar fixed to the bottom would sit under it.
 */
function useKeyboardLift() {
  const [lift, setLift] = useState(0);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return undefined;
    const fit = () => {
      const covered = document.documentElement.clientHeight - view.height - view.offsetTop;
      // Under 120px it is the address bar; zoomed in, the visible part says nothing
      setLift(covered > 120 && Math.abs(view.scale - 1) < 0.05 ? Math.round(covered) : 0);
    };
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => {
      view.removeEventListener('resize', fit);
      view.removeEventListener('scroll', fit);
    };
  }, []);
  return lift;
}

/**
 * The phone's bar while a call is open: a name to find, and the way to close the call. It
 * takes the tab bar's place (index.css), so the thumb has one bar, not two.
 */
export function RollDock({ query, onQuery, placeholder, children }) {
  const { t } = useTranslation();
  const lift = useKeyboardLift();
  return (
    <div
      data-dock=""
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] lg:hidden"
      style={lift ? { bottom: lift, paddingBottom: '0.5rem' } : undefined}
    >
      <div aria-hidden="true" className="absolute inset-x-0 -top-6 bottom-0 -z-10 bg-linear-to-t from-(--bar-fade) from-55% to-transparent" />
      <div className="pointer-events-auto mx-auto flex max-w-md gap-2 rounded-[1.5rem] bg-card p-2 shadow-lg ring-1 ring-border/80">
        <div className="relative min-w-0 flex-1">
          <IconSearch className="pointer-events-none absolute start-3.5 top-1/2 size-[1.125rem] -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            enterKeyHint="search"
            autoComplete="off"
            className={cn(
              'focus-ring h-12 w-full rounded-2xl bg-field ps-10.5 text-ellipsis placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden',
              query ? 'pe-11' : 'pe-3'
            )}
          />
          {query && (
            <button
              type="button"
              onClick={() => onQuery('')}
              aria-label={t('common.clear')}
              className="focus-ring absolute inset-e-0.5 top-0.5 flex size-11 items-center justify-center rounded-xl text-muted-foreground"
            >
              <IconX />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}
