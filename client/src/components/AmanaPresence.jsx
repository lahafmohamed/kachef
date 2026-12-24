import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { useFetch } from '../hooks';
import { displayError } from '../lib/errors';
import { fmtLongDate, gendered } from '../lib/meetings';
import { avatarName, fmtDate, memberName } from '../utils';
import DatePicker from './DatePicker';
import ExportPdfButton from './ExportPdfButton';
import { ByYear } from './Followup';
import { RateValue } from './MemberParts';
import { DayBar, PresenceTick } from './RollCall';
import {
  Avatar,
  Button,
  DayMark,
  Dialog,
  EmptyState,
  ErrorState,
  ITEM_LINE,
  MetaParts,
  SegmentedControl,
  Select,
  Sep,
  Skeleton,
  cn,
  useConfirm,
  useToast,
  IconBack,
  IconCalendar,
  IconCheck,
  IconCheckAll,
  IconLock,
  IconMore,
  IconTrash,
} from './ui';

/*
 * حضور الأمانة. The team of an أمانة — its أمين and his مساعدون — runs no نشاط: it goes
 * along with the فرق on Saturdays. Its أمين takes the team's présence here, one sheet a
 * day: a button on the line of its name in the التشكيلة, then a dialog with the team's
 * figures and past sheets, or one sheet to mark — with the gesture of the roll call.
 */

// The server's lists (AMANA_ROLL_REASONS); the wording is سجل المتابعة's
export const AMANA_ROLL_REASONS = ['work', 'illness', 'travel', 'study', 'family', 'other'];

const STATUSES = [
  { value: 'present', key: 'session.present', tone: 'primary' },
  { value: 'absent', key: 'session.absent', tone: 'destructive-soft' },
  { value: 'excused', key: 'session.excused', tone: 'warning-soft' },
];

// Refusals the chef can put right himself
const ERRORS = {
  roll_finalized: 'amanaRoll.errFinalized',
  empty_team: 'amanaRoll.errEmptyTeam',
  future_date: 'amanaRoll.errFuture',
  invalid_date: 'amanaRoll.errFuture',
  unmarked_left: 'amanaRoll.finalizeHint',
};
const errText = (t, err) => (ERRORS[err?.code] ? t(ERRORS[err.code]) : displayError(err));

const rateOf = (present, marked) => (marked ? Math.round((present / marked) * 100) : null);

/**
 * At the end of an أمانة's name (`title`) in the التشكيلة: its team's présence over the
 * year, and the way to the sheet. For the أمين himself, before today's sheet exists, the
 * button is the day's task. `quiet`: another action is already the page's filled one.
 */
export function AmanaPresenceButton({ title, summary, mine, quiet, onOpen }) {
  const { t } = useTranslation();
  const takenToday = !!summary?.today_id;
  // Several of these on the page: each says aloud whose présence it is
  const whose = <span className="sr-only"> — {title}</span>;
  // The year so far: the team's rate, over how many days
  const soFar = summary?.rolls > 0 && (
    <>
      <RateValue rate={rateOf(summary.present, summary.marked)} /><Sep />{t('amanaRoll.days', { count: summary.rolls })}
    </>
  );
  if (mine && !takenToday)
    return (
      <span className="flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-1">
        {soFar && <span className="text-[0.8125rem] text-muted-foreground">{soFar}</span>}
        <Button variant={quiet ? 'outline' : 'default'} size="sm" onClick={onOpen} className="shrink-0">
          <IconCheck />
          {t('amanaRoll.take')}
          {whose}
        </Button>
      </span>
    );
  return (
    <button
      type="button"
      onClick={onOpen}
      title={t(summary?.rolls ? 'amanaRoll.open' : 'amanaRoll.none')}
      // The ::before gives the line a whole thumb without making it taller
      className="focus-ring relative -me-2.5 inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[0.8125rem] text-muted-foreground transition-colors before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-[''] hover:bg-accent"
    >
      <span>
        <span className="font-medium text-primary">{t('leader.colPresence')}</span>
        {soFar && <> {soFar}</>}
        {whose}
      </span>
      {takenToday && (
        <span className="text-success">
          <IconCheck className="size-3.5" />
          <span className="sr-only">{t('amanaRoll.takenToday')}</span>
        </span>
      )}
    </button>
  );
}

/** «3 présences · 1 absence»: what a sheet holds, the empty counts left out */
function Tally({ r, t }) {
  return (
    <MetaParts
      parts={[
        t('member.presentN', { count: r.present }),
        r.absent > 0 && t('member.absentN', { count: r.absent }),
        r.excused > 0 && t('member.excusedN', { count: r.excused }),
      ]}
    />
  );
}

const FACE_LINES = '-mx-4 [--line-start:4.25rem] sm:-mx-5 sm:[--line-start:4.5rem]';

/** Who, on a line of the register: the name, and under it the مسؤولية in the التشكيلة. */
function Who({ p, title, children }) {
  return (
    <div className="pointer-events-none relative min-w-0 flex-1">
      <span className="block text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] sm:text-[0.9375rem]">
        <bdi>{memberName(p)}</bdi>
      </span>
      <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">
        <MetaParts parts={[title, children]} />
      </span>
    </div>
  );
}

/**
 * One قائد of the sheet. A tap anywhere on the line marks him here, a second one absent;
 * excused and the reason wait behind the line's own button. Unlike the roll call of a
 * نشاط nobody starts absent: the empty ring says he is still to mark.
 */
function RegisterLine({ e, title, editable, expanded, onExpand, mark, t }) {
  const name = memberName(e);
  const here = e.status === 'present';
  const away = e.status === 'absent' || e.status === 'excused';
  const word = t(STATUSES.find((s) => s.value === e.status)?.key || 'session.unmarked');
  return (
    <li className={ITEM_LINE}>
      <div className="relative flex min-h-14.5 items-center gap-3 px-4 py-1.5 sm:px-5">
        {editable && (
          <button
            type="button"
            aria-pressed={here}
            aria-label={`${name}, ${word}`}
            onClick={() => mark({ status: here ? 'absent' : 'present' })}
            className="focus-ring absolute inset-x-1 inset-y-0.5 cursor-pointer rounded-xl transition-colors active:bg-field pointer-fine:hover:bg-accent/50"
          />
        )}
        <Avatar
          photo={e.photo}
          name={avatarName(e)}
          className={cn(
            'pointer-events-none relative transition-[background-color,color,filter] duration-200',
            !here && (e.photo ? 'opacity-70 grayscale' : 'bg-field text-muted-foreground')
          )}
        />
        <Who p={e} title={title}>
          {away && e.reason && t('followup.reasonShown', { reason: t(`followup.reason.${e.reason}`) })}
        </Who>
        {editable && (
          <button
            type="button"
            onClick={onExpand}
            aria-expanded={expanded}
            aria-label={`${t('leader.colPresence')} — ${name}`}
            title={`${t('leader.colPresence')} — ${name}`}
            className="focus-ring relative -mx-1 flex h-11 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <IconMore className="size-5" />
          </button>
        )}
        {away ? (
          <span
            aria-hidden={editable || undefined}
            className={cn(
              'pointer-events-none relative rounded-full px-3 py-1.5 text-[0.8125rem] font-semibold leading-tight',
              e.status === 'excused' ? 'bg-warning-soft text-warning' : 'bg-destructive-soft text-destructive'
            )}
          >
            {t(e.status === 'excused' ? 'session.excusedShort' : 'session.absent')}
          </span>
        ) : editable || here ? (
          <PresenceTick on={here} className="pointer-events-none" />
        ) : (
          <span className="text-[0.8125rem] text-muted-foreground">{word}</span>
        )}
        {!editable && here && <span className="sr-only">{word}</span>}
      </div>
      {editable && expanded && (
        <div className="space-y-2.5 px-4 pt-1 pb-3.5 sm:ps-18 sm:pe-5">
          <SegmentedControl
            className="flex w-full"
            label={name}
            value={e.status}
            onChange={(status) => mark({ status })}
            options={STATUSES.map((s) => ({ ...s, label: t(s.key) }))}
          />
          {away && (
            <Select
              aria-label={`${t('followup.reasonLabel')} — ${name}`}
              value={e.reason || ''}
              onChange={(ev) => mark({ reason: ev.target.value || null })}
            >
              <option value="">
                {t('followup.reasonLabel')} : {t('followup.reasonNone')}
              </option>
              {AMANA_ROLL_REASONS.map((r) => (
                <option key={r} value={r}>
                  {t(`followup.reason.${r}`)}
                </option>
              ))}
            </Select>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * One team's présence: its figures and past sheets, or one sheet to mark. `titles`:
 * each قائد's مسؤولية in the التشكيلة (leader_id → title), shown under his name.
 * `canTake`: this account takes the team's présence (its أمين, a delegate, the admin).
 */
export function AmanaPresenceDialog({ root, titles, canTake, open, onClose, onChanged }) {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const toast = useToast();
  const confirm = useConfirm();
  const list = useFetch(root ? `/amanat/${root.id}/rolls` : null, { skip: !open || !root });
  // The sheet on screen; null = the overview
  const [roll, setRoll] = useState(null);
  // The line whose three states and reason are open (leader_id)
  const [expanded, setExpanded] = useState(null);
  const [busy, setBusy] = useState(false);
  const [otherDay, setOtherDay] = useState(false);
  const [day, setDay] = useState('');
  // Taps land faster than answers: only the answer to the latest one is kept
  const seq = useRef(0);

  // Each opening starts from the overview
  useEffect(() => {
    if (!open) return;
    setRoll(null);
    setOtherDay(false);
    setDay('');
  }, [open, root?.id]);
  // Another sheet, or this one validated: no line is left open
  useEffect(() => setExpanded(null), [roll?.id, roll?.finalized_at]);
  // From a line at the foot of the past sheets to that sheet, and back: each opens on its top
  const topRef = useRef(null);
  useEffect(() => {
    topRef.current?.scrollIntoView({ block: 'start' });
  }, [roll?.id]);

  if (!root) return <Dialog open={false} onClose={onClose} title="" />;

  function changed() {
    list.reload({ quiet: true });
    onChanged?.();
  }

  async function run(fn) {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast.error(errText(t, err));
    } finally {
      setBusy(false);
    }
  }

  const openRoll = (id) => run(async () => setRoll(await api.get(`/amana-rolls/${id}`)));

  // Today's sheet, or a day gone by: the server hands back the one that exists
  const takeDay = (date) =>
    run(async () => {
      setRoll(await api.post(`/amanat/${root.id}/rolls`, date ? { date } : {}));
      setOtherDay(false);
      setDay('');
      changed();
    });

  // The screen goes first, the server follows; a refusal reloads the sheet as it is
  async function mark(rows) {
    const id = roll.id;
    const n = ++seq.current;
    setRoll((r) => ({
      ...r,
      entries: r.entries.map((e) => {
        const x = rows.find((y) => y.leader_id === e.leader_id);
        if (!x) return e;
        const status = x.status ?? e.status;
        const away = status === 'absent' || status === 'excused';
        return { ...e, status, reason: away ? (x.reason !== undefined ? x.reason : e.reason) : null };
      }),
    }));
    try {
      const next = await api.put(`/amana-rolls/${id}`, { entries: rows });
      if (n === seq.current) setRoll(next);
      changed();
    } catch (err) {
      toast.error(errText(t, err));
      try {
        if (n === seq.current) setRoll(await api.get(`/amana-rolls/${id}`));
      } catch {
        // the toast already says it; the next tap tries again
      }
    }
  }

  const finalize = () =>
    run(async () => {
      setRoll(await api.post(`/amana-rolls/${roll.id}/finalize`, {}));
      toast.success(t('amanaRoll.finalizedToast'));
      changed();
    });

  const reopen = () =>
    run(async () => {
      setRoll(await api.post(`/amana-rolls/${roll.id}/reopen`, {}));
      toast.success(t('amanaRoll.reopenedToast'));
      changed();
    });

  async function remove() {
    const ok = await confirm({
      title: t('amanaRoll.deleteTitle'),
      message: t('amanaRoll.deleteConfirm', { date: fmtLongDate(roll.date, lng) }),
      confirmLabel: t('common.delete'),
    });
    if (!ok) return;
    run(async () => {
      await api.del(`/amana-rolls/${roll.id}`);
      setRoll(null);
      toast.success(t('amanaRoll.deletedToast'));
      changed();
    });
  }

  const titleOf = (id) => titles?.get(id) || t('amanaRoll.formerMember');

  // ---------- One sheet ----------
  if (roll) {
    const editable = roll.can_take && !roll.finalized_at;
    const total = roll.entries.length;
    const count = (st) => roll.entries.filter((e) => e.status === st).length;
    const unmarked = roll.entries.filter((e) => e.status === 'unmarked');
    const marked = total - unmarked.length;
    const footer = roll.finalized_at ? (
      <div className="space-y-2.5 sm:flex sm:items-center sm:justify-between sm:gap-3 sm:space-y-0">
        <p className="flex min-w-0 items-center gap-2 text-[0.8125rem] leading-snug text-muted-foreground">
          <IconLock className="size-4 shrink-0" />
          <span className="min-w-0">
            {t('amanaRoll.finalizedBy', { by: roll.finalized_by, date: fmtDate(roll.finalized_at.slice(0, 10)) })}
          </span>
        </p>
        {roll.can_take && (
          <Button variant="outline" loading={busy} onClick={reopen} className="max-sm:w-full">
            {t('session.reopen')}
          </Button>
        )}
      </div>
    ) : editable ? (
      <div className="space-y-2.5">
        {unmarked.length > 0 && (
          <p className="text-[0.8125rem] leading-snug text-muted-foreground">{gendered(t, 'amanaRoll.finalizeHint', root.section)}</p>
        )}
        <div className="flex items-center gap-2">
          <Button
            variant="destructive-ghost"
            onClick={remove}
            // While a deletion or validation runs: a second tap would delete a sheet already gone
            disabled={busy}
            aria-label={t('amanaRoll.deleteTitle')}
            className="me-auto"
          >
            <IconTrash />
            {t('common.delete')}
          </Button>
          <Button loading={busy} disabled={unmarked.length > 0} onClick={finalize} className="max-sm:flex-1">
            <IconLock />
            {t('session.finalize')}
          </Button>
        </div>
      </div>
    ) : null;

    return (
      <Dialog
        open={open}
        onClose={onClose}
        title={fmtLongDate(roll.date, lng)}
        description={root.title}
        autoFocus={false}
        footer={footer}
      >
        <div ref={topRef} className="-ms-2.5 -mt-3 mb-1.5 scroll-mt-5">
          <Button variant="ghost" size="sm" onClick={() => setRoll(null)}>
            <IconBack className="rtl:rotate-180" />
            {t('amanaRoll.back')}
          </Button>
        </div>

        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <p className="text-[1.0625rem] font-semibold tabular-nums">{t('session.marked', { marked, total })}</p>
          <p className="text-[0.8125rem] tabular-nums text-muted-foreground">
            <Tally r={{ present: count('present'), absent: count('absent'), excused: count('excused') }} t={t} />
          </p>
        </div>
        <DayBar value={total ? (100 * marked) / total : 0} label={t('session.attendance')} className="mt-3.5" />

        {editable && unmarked.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            className="mt-5"
            onClick={() => mark(unmarked.map((e) => ({ leader_id: e.leader_id, status: 'present' })))}
          >
            <IconCheckAll />
            {t('session.markRestPresent', { count: unmarked.length })}
          </Button>
        )}

        <ul className={cn(FACE_LINES, 'mt-4')}>
          {roll.entries.map((e) => (
            <RegisterLine
              key={e.leader_id}
              e={e}
              title={titleOf(e.leader_id)}
              editable={editable}
              expanded={expanded === e.leader_id}
              onExpand={() => setExpanded((id) => (id === e.leader_id ? null : e.leader_id))}
              mark={(patch) => mark([{ leader_id: e.leader_id, ...patch }])}
              t={t}
            />
          ))}
        </ul>
      </Dialog>
    );
  }

  // ---------- The overview ----------
  const data = list.data;
  const rolls = data?.rolls || [];
  const members = data?.members || [];
  const todayRoll = data ? rolls.find((r) => r.date === data.today) : null;
  const thisYear = new Date().getFullYear();

  let body;
  if (list.error)
    body = <ErrorState message={t('error.loadFailed')} onRetry={list.reload} retryLabel={t('error.retry')} />;
  else if (!data)
    body = (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-11 w-full rounded-xl" />
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-12 w-full rounded-xl" />
        ))}
      </div>
    );
  else
    body = (
      <div ref={topRef} className="scroll-mt-5 space-y-6">
        {canTake ? (
          <div className="space-y-2">
            <div className="grid grid-cols-1 gap-2 sm:flex">
              <Button
                className="sm:flex-1"
                loading={busy && !otherDay}
                disabled={members.length === 0}
                onClick={() => (todayRoll ? openRoll(todayRoll.id) : takeDay(null))}
              >
                <IconCheck />
                {todayRoll ? t('amanaRoll.openToday') : t('amanaRoll.takeToday')}
              </Button>
              {!otherDay && (
                <Button variant="ghost" onClick={() => setOtherDay(true)}>
                  <IconCalendar />
                  {t('amanaRoll.otherDay')}
                </Button>
              )}
            </div>
            {otherDay && (
              <div className="space-y-2 rounded-xl bg-field p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <DatePicker
                    value={day}
                    onChange={(e) => setDay(e.target.value)}
                    clearable={false}
                    toYear={thisYear}
                    aria-label={t('amanaRoll.otherDay')}
                    className="min-w-0 flex-1"
                  />
                  <Button variant="outline" disabled={!day} loading={busy} onClick={() => takeDay(day)}>
                    {t('amanaRoll.openDay')}
                  </Button>
                </div>
                <p className="text-[0.8125rem] leading-snug text-muted-foreground">{t('amanaRoll.otherDayHint')}</p>
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{gendered(t, 'amanaRoll.readOnly', root.section)}</p>
        )}

        <section aria-labelledby="amana-team" className="space-y-1">
          <h3 id="amana-team" className="text-[1.0625rem] font-semibold">
            {t('amanaRoll.team')}
          </h3>
          {members.length === 0 ? (
            <p className="text-sm text-muted-foreground">{gendered(t, 'amanaRoll.errEmptyTeam', root.section)}</p>
          ) : (
            <ul className={FACE_LINES}>
              {members.map((m) => {
                const done = m.present + m.absent + m.excused;
                return (
                  <li key={m.leader_id} className={cn(ITEM_LINE, 'flex min-h-14.5 items-center gap-3 px-4 py-2 sm:px-5')}>
                    <Avatar photo={m.photo} name={avatarName(m)} />
                    <Who p={m} title={m.role ? titles?.get(m.leader_id) : t('amanaRoll.formerMember')} />
                    <div className="shrink-0 text-end leading-tight">
                      <RateValue rate={rateOf(m.present, done)} className="text-[0.9375rem]" />
                      {done > 0 && (
                        <p className="mt-0.5 text-[0.8125rem] tabular-nums text-muted-foreground">
                          {t('member.presentOf', { present: m.present, total: done })}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-labelledby="amana-history" className="space-y-1">
          <div className="flex min-h-10 items-center justify-between gap-3">
            <h3 id="amana-history" className="text-[1.0625rem] font-semibold">
              {t('amanaRoll.history')}
              {rolls.length > 0 && (
                <span className="ms-2 text-[0.8125rem] font-normal tabular-nums text-muted-foreground">{rolls.length}</span>
              )}
            </h3>
            {rolls.length > 0 && <ExportPdfButton kind="amana-presence" id={root.id} compact />}
          </div>
          {rolls.length === 0 ? (
            <EmptyState icon={<IconCalendar className="h-6 w-6" />} title={t('amanaRoll.emptyTitle')} className="py-8">
              {gendered(t, 'amanaRoll.emptyHint', root.section)}
            </EmptyState>
          ) : (
            <div className="-mx-4 sm:-mx-5">
              <ByYear rows={rolls}>
                {(r) => (
                  <li key={r.id} className={ITEM_LINE}>
                    <button
                      type="button"
                      onClick={() => openRoll(r.id)}
                      disabled={busy}
                      className="focus-ring flex min-h-15 w-full cursor-pointer items-center gap-3 px-4 py-2 text-start transition-colors hover:bg-accent/40 disabled:cursor-wait sm:px-5"
                    >
                      <DayMark iso={r.date} sub="month" />
                      <span className="min-w-0 flex-1 text-[0.9375rem] font-medium leading-snug">
                        <Tally r={r} t={t} />
                      </span>
                      {r.finalized_at ? (
                        <span className="inline-flex shrink-0 items-center gap-1.5 text-[0.8125rem] text-muted-foreground">
                          <IconLock className="size-3.5" />
                          {t('amanaRoll.validated')}
                        </span>
                      ) : r.unmarked > 0 ? (
                        <span className="shrink-0 text-[0.8125rem] font-semibold text-warning">
                          {t('session.tallyUnmarked')} <span className="tabular-nums">{r.unmarked}</span>
                        </span>
                      ) : (
                        // Everyone marked, not validated yet: the last step is still to do
                        <span className="shrink-0 text-[0.8125rem] font-semibold">{t('amanaRoll.toValidate')}</span>
                      )}
                    </button>
                  </li>
                )}
              </ByYear>
            </div>
          )}
        </section>
      </div>
    );

  return (
    <Dialog open={open} onClose={onClose} title={t('amanaRoll.title')} description={root.title} autoFocus={false}>
      {body}
    </Dialog>
  );
}
