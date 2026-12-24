import { createContext, useContext, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { displayError } from '../lib/errors';
import { useAuth, usePerms } from '../auth';
import { useFetch } from '../hooks';
import { fmtDate } from '../utils';
import { evalText, fmtScore, gradeOf, groupByAxis, scaleKey, SCALE, scoreTone } from '../lib/evaluations';
import {
  Avatar,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  cn,
  EmptyState,
  ErrorState,
  Figure,
  Figures,
  IconTile,
  ITEM_LINE,
  Label,
  Sep,
  Skeleton,
  Textarea,
  useConfirm,
  useToast,
  IconCheck,
  IconChevronDown,
  IconClock,
  IconPencil,
  IconStar,
  IconTrash,
} from './ui';

const TEXT_MAX = 2000;
// Evaluators shown before «show all»: a camp can have sixty قادة, a نشاط has a few
const EVALUATORS_SHOWN = 12;

// Marks are read in ink; only a weak one takes a colour, since it is the one to talk about
const markInk = (v) => (v != null && v < 2.5 ? scoreTone(v).text : 'text-foreground');

// What is being evaluated: a نشاط («session») or a camp or course («event», with its kind).
// The wording follows it: eval.event.formTitle_course, then eval.event.formTitle, then
// eval.formTitle — a نشاط reads the plain eval.* keys.
const EvalScope = createContext({ scope: 'session', kind: undefined });

function useEvalT() {
  const { t } = useTranslation();
  const { scope, kind } = useContext(EvalScope);
  return (key, opts) => t([`eval.${scope}.${key}`, `eval.${key}`], kind ? { context: kind, ...opts } : opts);
}

// What the page's header and tab show, rebuilt from a fresh evaluation payload
export function evalSummary(p) {
  const done = p.participants.filter((x) => x.done).length;
  return {
    count: p.results ? p.results.count : done,
    participants: p.participants.length,
    average: p.results ? p.results.average : null,
    can_evaluate: p.can_evaluate,
    expected: p.expected,
    done: !!p.mine,
    open: p.open,
  };
}

// tt: the scope's own wording (useEvalT)
const evalError = (tt, err) =>
  ({
    eval_empty: tt('errorEmpty'),
    eval_not_open: tt('errorNotOpen'),
    not_a_participant: tt('errorNotParticipant'),
    no_eval_form: tt('noFormTitle'),
  })[err.message] || displayError(err);

/**
 * Tab «التقييم» of a نشاط. Each قائد who led it rates it on the form the admin chose
 * for its kind — 1 to 5 per مؤشر, plus open questions — and everyone who can see the
 * نشاط reads the averages. A قائد who has not rated it yet sees the form first and the
 * results only once his own marks are in. The admin may rate any نشاط too, on demand.
 */
export default function SessionEvaluation({ session, onChange }) {
  return (
    <EvalScope.Provider value={{ scope: 'session', kind: undefined }}>
      <Evaluation path={`/sessions/${session.id}`} date={session.date} onChange={onChange} />
    </EvalScope.Provider>
  );
}

/**
 * The same tab for a camp or a course: rated by its قائد, its الهيئة القيادية and the قادة
 * who took part, from its last day on.
 */
export function EventEvaluation({ event, onChange }) {
  return (
    <EvalScope.Provider value={{ scope: 'event', kind: event.kind }}>
      <Evaluation path={`/events/${event.id}`} date={event.end_date} onChange={onChange} />
    </EvalScope.Provider>
  );
}

function Evaluation({ path, date, onChange }) {
  const { t } = useTranslation();
  const tt = useEvalT();
  const toast = useToast();
  const confirm = useConfirm();
  const isAdmin = useAuth().user?.role === 'admin';
  // Deleting a قائد's evaluation: the admin, or who was given evaluations.delete
  const canDelete = usePerms().has('evaluations.delete');
  const { data, setData, loading, error, reload } = useFetch(`${path}/evaluation`);
  const [editing, setEditing] = useState(false);

  function apply(payload) {
    setData(payload);
    setEditing(false);
    onChange?.(evalSummary(payload));
  }

  async function withdraw() {
    if (
      !(await confirm({
        title: t('eval.withdraw'),
        message: t('eval.withdrawConfirm'),
        confirmLabel: t('eval.withdraw'),
      }))
    )
      return;
    try {
      apply(await api.del(`${path}/evaluation`));
      toast.success(t('eval.withdrawn'));
    } catch (err) {
      // The error itself, not its text: a lost connection then says so
      toast.error(err);
    }
  }

  async function removeOne(e) {
    if (
      !(await confirm({
        title: t('common.delete'),
        message: t('eval.deleteConfirm', { name: e.leader_name }),
        confirmLabel: t('common.delete'),
      }))
    )
      return;
    try {
      apply(await api.del(`${path}/evaluations/${e.id}`));
      toast.success(t('eval.deleted'));
    } catch (err) {
      toast.error(err);
    }
  }

  if (loading)
    return (
      <Card>
        <CardContent className="space-y-3 p-4 sm:p-5">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </CardContent>
      </Card>
    );
  if (error) return <ErrorState message={t('error.loadFailed')} onRetry={reload} retryLabel={t('error.retry')} />;

  if (!data.form)
    return (
      <Card>
        <EmptyState icon={<IconStar className="h-6 w-6" />} title={tt('noFormTitle')}>
          {isAdmin ? (
            <>
              {t('eval.noFormAdmin')}{' '}
              <Link to="/settings" className="focus-ring rounded font-medium text-primary hover:underline">
                {t('nav.settings')}
              </Link>
            </>
          ) : (
            t('eval.noFormHint')
          )}
        </EmptyState>
      </Card>
    );

  // A قائد who led it gets the form straight away; the admin, who may rate any نشاط
  // without being expected to, reads the results first and opens the form on demand
  const showForm = data.can_evaluate && (editing || (!data.mine && data.expected));
  const offer = data.can_evaluate && !data.mine && !data.expected && !editing;
  return (
    <>
      {!data.open && (
        <Card>
          <CardContent className="flex items-center gap-3 p-4 text-[0.9375rem] sm:p-5 sm:text-sm">
            <IconTile tint={3}>
              <IconClock />
            </IconTile>
            <span className="min-w-0">{tt('notOpen', { date: fmtDate(date) })}</span>
          </CardContent>
        </Card>
      )}

      {showForm && (
        <EvaluationForm
          form={data.form}
          mine={data.mine}
          path={path}
          onSaved={apply}
          onCancel={data.mine || !data.expected ? () => setEditing(false) : null}
        />
      )}

      <ResultFigures data={data} />

      {data.mine && !showForm && <MineCard mine={data.mine} onEdit={() => setEditing(true)} onWithdraw={withdraw} />}

      {offer && (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 sm:p-5">
            <div className="flex min-w-0 grow basis-60 items-center gap-3">
              <IconTile tint={1}>
                <IconStar />
              </IconTile>
              <p className="min-w-0 text-[0.9375rem] leading-snug sm:text-sm">{tt('adminOffer')}</p>
            </div>
            <Button variant="outline" onClick={() => setEditing(true)} className="w-full sm:w-auto">
              {t('eval.start')}
            </Button>
          </CardContent>
        </Card>
      )}

      <ResultsCard data={data} />

      {data.results?.by_leader?.length > 0 && (
        <ByLeaderCard form={data.form} list={data.results.by_leader} onDelete={canDelete ? removeOne : null} />
      )}
    </>
  );
}

/** «1 ضعيف · 2 مقبول · …» once at the top of the form, so each row can show numbers only. */
function ScaleLegend() {
  const { t } = useTranslation();
  return (
    <p className="flex flex-wrap gap-x-3 gap-y-1 text-[0.8125rem] text-muted-foreground">
      {SCALE.map((n) => (
        <span key={n} className="whitespace-nowrap">
          <span className="font-semibold tabular-nums text-foreground">{n}</span> {t(scaleKey(n))}
        </span>
      ))}
    </p>
  );
}

function EvaluationForm({ form, mine, path, onSaved, onCancel }) {
  const { t, i18n } = useTranslation();
  const tt = useEvalT();
  const lng = i18n.language;
  const toast = useToast();
  // Archived items stay in the results of the أنشطة that answered them, never in a new form
  const live = form.items.filter((it) => !it.archived);
  const [answers, setAnswers] = useState(() =>
    Object.fromEntries(
      live
        .filter((it) => it.type !== 'axis')
        .map((it) => {
          const a = mine?.answers?.[it.id];
          return [it.id, it.type === 'score' ? (a?.score ?? null) : (a?.text ?? '')];
        })
    )
  );
  const [saving, setSaving] = useState(false);
  const scoreItems = live.filter((it) => it.type === 'score');
  const scored = scoreItems.filter((it) => answers[it.id] !== null).length;
  const docked = !!onCancel || Object.values(answers).some(Boolean);
  const set = (id, v) => setAnswers((a) => ({ ...a, [id]: v }));

  async function save(e) {
    e.preventDefault();
    if (!scored) {
      toast.error(t('eval.errorEmpty'));
      return;
    }
    setSaving(true);
    try {
      const payload = await api.put(`${path}/evaluation`, {
        answers: live
          .filter((it) => it.type !== 'axis')
          .map((it) =>
            it.type === 'score' ? { item_id: it.id, score: answers[it.id] } : { item_id: it.id, text: answers[it.id] }
          ),
      });
      toast.success(t(mine ? 'eval.updated' : 'eval.saved'));
      onSaved(payload);
    } catch (err) {
      toast.error(evalError(tt, err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader className="gap-1.5">
        <CardTitle>{mine ? t('eval.editTitle') : tt('formTitle')}</CardTitle>
        <CardDescription>
          {t('eval.formIntro')} <bdi className="font-medium text-foreground">{evalText(form, 'name', lng)}</bdi>
        </CardDescription>
        <ScaleLegend />
      </CardHeader>
      <form onSubmit={save}>
        {groupByAxis(live).map((g, gi) => (
          <section key={g.axis?.id ?? `g${gi}`} aria-labelledby={g.axis ? `eval-axis-${g.axis.id}` : undefined}>
            {g.axis && (
              <h3 id={`eval-axis-${g.axis.id}`} className="px-4 pt-6 pb-0.5 text-sm font-semibold sm:px-5">
                <bdi>{evalText(g.axis, 'label', lng)}</bdi>
              </h3>
            )}
            <ul className="[--line-start:1rem] sm:[--line-start:1.25rem]">
              {g.items.map((it) =>
                it.type === 'score' ? (
                  <ScoreRow key={it.id} item={it} value={answers[it.id]} onChange={(v) => set(it.id, v)} />
                ) : (
                  <li key={it.id} className={cn(ITEM_LINE, 'space-y-2 px-4 py-4 sm:px-5')}>
                    <Label htmlFor={`eval-text-${it.id}`} className="text-[0.9375rem] font-normal">
                      <bdi>{evalText(it, 'label', lng)}</bdi>
                    </Label>
                    <Textarea
                      id={`eval-text-${it.id}`}
                      dir="auto"
                      rows={2}
                      maxLength={TEXT_MAX}
                      value={answers[it.id]}
                      onChange={(e) => set(it.id, e.target.value)}
                      placeholder={t('eval.textPlaceholder')}
                    />
                  </li>
                )
              )}
            </ul>
          </section>
        ))}
        {/* Thirteen indicators push Save a few screens down: on a phone its bar takes the tab
            bar's place, as the call's does (data-dock in index.css), once there is something
            to save or to cancel — a قائد who only came to look keeps his tabs. One line
            there, so the count shrinks to «2/13» and says the rest to screen readers, and
            the button keeps its verb alone */}
        <div
          data-dock={docked ? '' : undefined}
          className={cn(
            'pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] lg:static lg:p-0',
            !docked && 'max-lg:hidden'
          )}
        >
          <div aria-hidden="true" className="absolute inset-x-0 -top-6 bottom-0 -z-10 bg-linear-to-t from-(--bar-fade) from-55% to-transparent lg:hidden" />
          <div className="pointer-events-auto mx-auto flex max-w-md items-center gap-2 rounded-[1.5rem] bg-card p-2 ps-4 shadow-lg ring-1 ring-border/80 sm:max-w-2xl lg:max-w-none lg:rounded-none lg:bg-transparent lg:p-5 lg:pt-3 lg:shadow-none lg:ring-0">
            <div className="me-auto min-w-11 space-y-1.5 pe-1 sm:min-w-56" role="status">
              <p className="text-[0.8125rem] leading-none tabular-nums">
                <span aria-hidden="true" className="font-semibold sm:hidden" dir="ltr">
                  {scored}/{scoreItems.length}
                </span>
                <span className="text-muted-foreground max-sm:sr-only">
                  {t('eval.progress', { done: scored, total: scoreItems.length })}
                </span>
              </p>
              <span aria-hidden="true" className="block h-1 overflow-hidden rounded-full bg-foreground/10">
                <span
                  className="block h-full rounded-full bg-sun transition-[width] duration-200"
                  style={{ width: `${(100 * scored) / (scoreItems.length || 1)}%` }}
                />
              </span>
            </div>
            {onCancel && (
              <Button type="button" variant="ghost" className="max-sm:px-3" onClick={onCancel}>
                {t('common.cancel')}
              </Button>
            )}
            <Button type="submit" loading={saving} disabled={!scored} className="max-sm:flex-1 max-sm:px-3">
              <span className="sm:hidden">{t('common.save')}</span>
              <span className="max-sm:hidden">{t(mine ? 'eval.saveChanges' : 'eval.save')}</span>
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}

/**
 * One مؤشر: its wording, the word of the mark given, and 1–5 wide enough for a thumb, the
 * chosen one in ink. Tapping the mark again takes it back — «no opinion» on something that
 * did not happen in this نشاط.
 */
function ScoreRow({ item, value, onChange }) {
  const { t, i18n } = useTranslation();
  const label = evalText(item, 'label', i18n.language);
  const word = value ? t(scaleKey(value)) : t('eval.notRated');
  return (
    <li className={cn(ITEM_LINE, 'flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:gap-5 sm:px-5 sm:py-3')}>
      <div className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
        <p className="text-[0.9375rem] leading-snug">
          <bdi>{label}</bdi>
        </p>
        <span
          className={cn('shrink-0 text-[0.8125rem] sm:w-20 sm:text-end', value ? 'font-semibold' : 'text-muted-foreground')}
          aria-hidden="true"
        >
          {word}
        </span>
      </div>
      <div role="group" aria-label={label} className="grid grid-cols-5 gap-1.5 sm:flex">
        {SCALE.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={n === value}
            onClick={() => onChange(n === value ? null : n)}
            className={cn(
              'focus-ring h-12 cursor-pointer rounded-xl text-base font-semibold tabular-nums transition-[color,background-color,scale] duration-150 active:scale-[0.97] sm:h-10 sm:w-12 sm:text-sm',
              n === value ? 'bg-foreground text-background' : 'bg-field text-muted-foreground hover:bg-secondary hover:text-foreground'
            )}
          >
            {n}
            <span className="sr-only"> — {t(scaleKey(n))}</span>
          </button>
        ))}
      </div>
    </li>
  );
}

function MineCard({ mine, onEdit, onWithdraw }) {
  const { t, i18n } = useTranslation();
  const tt = useEvalT();
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 sm:p-5">
        {/* basis-60: on a phone the buttons go under the sentence instead of
            squeezing it to one word per line */}
        <div className="flex min-w-0 grow basis-60 items-center gap-3">
          <IconTile tint={2}>
            <IconCheck />
          </IconTile>
          <div className="min-w-0">
            <p className="text-[1.0625rem] leading-snug font-medium sm:text-[0.9375rem]">{tt('mineDone')}</p>
            <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
              {t('eval.mineMeta', { date: fmtDate(mine.updated_at) })}{' '}
              <span dir="ltr" className="font-medium tabular-nums text-foreground">
                {fmtScore(mine.average, i18n.language)}/5
              </span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={onEdit}>
            <IconPencil />
            {t('eval.edit')}
          </Button>
          <Button
            variant="destructive-ghost"
            size="sm"
            onClick={onWithdraw}
            aria-label={t('eval.withdraw')}
            className="w-11 px-0 sm:w-auto sm:px-3"
          >
            <IconTrash />
            <span className="sr-only sm:not-sr-only">{t('eval.withdraw')}</span>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

const hasFigures = (r) => !!r?.count && r.average !== null;

/** What everyone comes for: the average and its word, then how many قادة it stands on. */
function ResultFigures({ data }) {
  const { t, i18n } = useTranslation();
  const r = data.results;
  if (!hasFigures(r)) return null;
  const done = data.participants.filter((p) => p.done).length;
  return (
    <Figures>
      <Figure
        label={t('eval.resultsTitle')}
        // The number reads left-to-right on an Arabic screen too
        value={
          <span dir="ltr">
            {fmtScore(r.average, i18n.language)}
            <span className="text-base font-medium tracking-normal text-muted-foreground"> /5</span>
          </span>
        }
        context={<span className={cn('font-medium', markInk(r.average))}>{t(scaleKey(gradeOf(r.average)))}</span>}
      />
      <Figure
        label={t('eval.evaluators')}
        value={done}
        unit={t('session.ofTotal', { total: data.participants.length })}
      />
    </Figures>
  );
}

// `counted`: the figures above already say how many
function Participants({ list, counted }) {
  const { t } = useTranslation();
  const tt = useEvalT();
  const [all, setAll] = useState(false);
  const done = list.filter((p) => p.done).length;
  if (list.length === 0) return <p className="text-sm text-muted-foreground">{tt('noParticipants')}</p>;
  // Those who rated first. A long list (a camp's or a course's قادة) shows a dozen until
  // asked — a few more never hide behind a button
  const long = list.length > EVALUATORS_SHOWN + 3;
  const ordered = [...list.filter((p) => p.done), ...list.filter((p) => !p.done)];
  const shown = long && !all ? ordered.slice(0, EVALUATORS_SHOWN) : ordered;
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold tabular-nums">
        {counted ? t('eval.evaluators') : t('eval.participation', { done, total: list.length })}
      </h3>
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[0.8125rem]">
        {shown.map((p, i) => (
          <li
            key={p.leader_id ?? `x${i}`}
            className={cn('inline-flex items-center gap-1.5', !p.done && 'text-muted-foreground')}
          >
            {p.done ? <IconCheck className="size-3.5 text-success" /> : <IconClock className="size-3.5" />}
            <bdi>{p.name}</bdi>
            <span className="sr-only">— {t(p.done ? 'eval.didEvaluate' : 'eval.notYet')}</span>
          </li>
        ))}
        {shown.length < ordered.length && (
          <li>
            <button
              type="button"
              onClick={() => setAll(true)}
              className="focus-ring inline-flex min-h-11 cursor-pointer items-center rounded font-medium text-primary hover:underline sm:min-h-0"
            >
              {t('eval.showAllEvaluators', { count: ordered.length - shown.length })}
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

function ResultsCard({ data }) {
  const { t, i18n } = useTranslation();
  const tt = useEvalT();
  const lng = i18n.language;
  const r = data.results;
  const stat = (id) => r?.items.find((x) => x.item_id === id);
  const groups = groupByAxis(data.form.items)
    .map((g) => ({ ...g, items: g.items.filter((it) => it.type === 'score' && stat(it.id)?.count > 0) }))
    .filter((g) => g.items.length > 0);
  const texts = data.form.items.filter((it) => it.type === 'text' && stat(it.id)?.texts?.length > 0);
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('eval.resultsTitle')}</CardTitle>
        <CardDescription>
          <bdi>{evalText(data.form, 'name', lng)}</bdi>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <Participants list={data.participants} counted={hasFigures(r)} />

        {data.results_forbidden || data.results_hidden ? (
          <p className="rounded-xl bg-field px-4 py-3 text-sm text-muted-foreground">
            {/* No right to the results at all, or not before one's own marks */}
            {t(data.results_forbidden ? 'eval.resultsForbidden' : 'eval.hiddenUntilYours')}
          </p>
        ) : !r?.count ? (
          <p className="text-sm text-muted-foreground">{t('eval.noneYet')}</p>
        ) : (
          <>
            {groups.map((g, gi) => {
              const axisAvg = mean(g.items.map((it) => stat(it.id).average));
              return (
                <section key={g.axis?.id ?? `g${gi}`} className="space-y-1">
                  {g.axis && (
                    <div className="flex items-baseline justify-between gap-3">
                      <h3 className="text-sm font-semibold">
                        <bdi>{evalText(g.axis, 'label', lng)}</bdi>
                      </h3>
                      <span className="text-[0.8125rem] tabular-nums text-muted-foreground">{fmtScore(axisAvg, lng)}</span>
                    </div>
                  )}
                  <ul>
                    {g.items.map((it) => (
                      <ResultRow key={it.id} item={it} stat={stat(it.id)} total={r.count} />
                    ))}
                  </ul>
                </section>
              );
            })}

            {texts.length > 0 && (
              <section className="space-y-6">
                {texts.map((it) => (
                  <div key={it.id} className="space-y-2">
                    <h3 className="text-sm font-semibold">
                      <bdi>{evalText(it, 'label', lng)}</bdi>
                    </h3>
                    <ul className="divide-y divide-border rounded-xl bg-field px-4">
                      {stat(it.id).texts.map((x, i) => (
                        <li key={i} className="py-3 text-sm">
                          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                            <bdi>{x.text}</bdi>
                          </p>
                          {x.leader_name && (
                            <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
                              <bdi>{x.leader_name}</bdi>
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </section>
            )}
          </>
        )}

        {!data.can_evaluate && data.open && !data.mine && (
          <p className="text-[0.8125rem] text-muted-foreground">{tt('whoEvaluates')}</p>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * One مؤشر's average: the wording, then a bar on a phone (the number beside the
 * wording), or wording | bar | number on one line from sm up. One colour for every bar:
 * their lengths are what is compared.
 */
function ResultRow({ item, stat, total }) {
  const { t, i18n } = useTranslation();
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_12rem_2.5rem] sm:gap-x-5">
      <p className="text-[0.9375rem] leading-snug sm:text-sm">
        <bdi>{evalText(item, 'label', i18n.language)}</bdi>
        {!!item.archived && (
          <span className="text-[0.8125rem] text-muted-foreground"><Sep />{t('eval.archivedItem')}</span>
        )}
      </p>
      <span className={cn('text-end text-sm font-semibold tabular-nums sm:col-start-3 sm:row-start-1', markInk(stat.average))}>
        {fmtScore(stat.average, i18n.language)}
      </span>
      <div className="col-span-2 flex items-center gap-2 sm:col-span-1 sm:col-start-2 sm:row-start-1">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/10" aria-hidden="true">
          <div className="h-full rounded-full bg-primary" style={{ width: `${(stat.average / 5) * 100}%` }} />
        </div>
        {/* Some left it blank: say on how many marks the average stands */}
        {stat.count < total && (
          <span className="text-xs text-muted-foreground tabular-nums">{t('eval.answeredBy', { count: stat.count })}</span>
        )}
      </div>
    </li>
  );
}

/** Each قائد's own marks, named (evaluations.details), with a way to delete one (evaluations.delete). */
function ByLeaderCard({ form, list, onDelete }) {
  const { t } = useTranslation();
  return (
    <Card className="pb-2">
      <CardHeader className="pb-1.5 sm:pb-1.5">
        <CardTitle>{t('eval.byLeader')}</CardTitle>
        <CardDescription>{t('eval.byLeaderHint')}</CardDescription>
      </CardHeader>
      <ul className="[--line-start:4.25rem] sm:[--line-start:4.5rem]">
        {list.map((e) => (
          <ByLeaderRow key={e.id} e={e} form={form} onDelete={onDelete && (() => onDelete(e))} />
        ))}
      </ul>
    </Card>
  );
}

function ByLeaderRow({ e, form, onDelete }) {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const [open, setOpen] = useState(false);
  const answered = form.items.filter((it) => it.type !== 'axis' && e.answers[it.id]);
  return (
    <li className={ITEM_LINE}>
      <div className="flex min-h-15 items-center gap-1 px-4 py-2 sm:px-5">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="focus-ring flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg text-start"
        >
          <Avatar name={e.leader_name} />
          <span className="min-w-0 flex-1">
            <span className="block text-[1.0625rem] leading-snug font-medium sm:text-[0.9375rem]">
              <bdi>{e.leader_name}</bdi>
            </span>
            <span className="mt-0.5 block text-[0.8125rem] tabular-nums text-muted-foreground">{fmtDate(e.updated_at)}</span>
          </span>
          <span dir="ltr" className={cn('text-sm font-semibold tabular-nums', markInk(e.average))}>
            {fmtScore(e.average, lng)}
            <span className="font-normal text-muted-foreground">/5</span>
          </span>
          <IconChevronDown
            className={cn('text-muted-foreground transition-[rotate] duration-200', open && 'rotate-180')}
          />
        </button>
        {onDelete && (
          <Button
            variant="destructive-ghost"
            size="icon"
            onClick={onDelete}
            aria-label={`${t('common.delete')} — ${e.leader_name}`}
          >
            <IconTrash />
          </Button>
        )}
      </div>
      {open && (
        <ul className="mx-4 mb-3 space-y-2.5 rounded-xl bg-field px-4 py-3.5 sm:mx-5">
          {answered.map((it) => {
            const a = e.answers[it.id];
            return (
              <li key={it.id} className="flex items-baseline justify-between gap-4 text-sm">
                <span className="min-w-0 text-muted-foreground">
                  <bdi>{evalText(it, 'label', lng)}</bdi>
                </span>
                {it.type === 'score' ? (
                  <span className={cn('shrink-0 font-medium tabular-nums', markInk(a.score))}>
                    {a.score}<Sep />{t(scaleKey(a.score))}
                  </span>
                ) : (
                  <span className="max-w-[60%] whitespace-pre-wrap text-end [overflow-wrap:anywhere]">
                    <bdi>{a.text}</bdi>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}
