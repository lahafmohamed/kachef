import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { displayError } from '../lib/errors';
import { useFetch } from '../hooks';
import { EVAL_KIND_GROUPS, EVAL_KIND_KEYS, EVENT_EVAL_KINDS, evalText, groupByAxis } from '../lib/evaluations';
import {
  AddLine,
  Button,
  CardContent,
  ChoiceChip,
  cn,
  Dialog,
  ENTRY_LINE,
  ENTRY_TAP,
  ErrorState,
  IconChevronDown,
  IconClipboard,
  IconLink,
  IconPlus,
  IconTent,
  IconTile,
  IconTrash,
  Input,
  ITEM_LINE,
  Label,
  MetaParts,
  Select,
  Skeleton,
  useConfirm,
  useToast,
} from './ui';

// A kind's name standing alone: «Autre» must say it is a camp's, not a séance's
const kindName = (t, kind) =>
  EVENT_EVAL_KINDS.includes(kind)
    ? t('eval.eventKindLabel', { kind: t(EVAL_KIND_KEYS[kind]) })
    : t(EVAL_KIND_KEYS[kind]);

/** «Séances évaluées : 3 · Camps et formations : 1», or «Pas encore utilisée». */
function usageText(t, f) {
  const parts = [];
  if (f.sessions) parts.push(t('eval.usedIn', { count: f.sessions }));
  if (f.events) parts.push(t('eval.usedInEvents', { count: f.events }));
  return parts.length ? parts.join(' · ') : t('eval.unused');
}

const ITEM_TYPES = ['axis', 'score', 'text'];
const TYPE_KEYS = { axis: 'eval.typeAxis', score: 'eval.typeScore', text: 'eval.typeText' };

let tmpKey = 0;
const nextKey = () => `n${++tmpKey}`;

// A form or a preset as the editor holds it: every row keyed, so React keeps a row's
// inputs with it when it moves up or down
const toDraft = (src, { id = null, preset = null, kinds = [] } = {}) => ({
  id,
  preset,
  name_ar: src.name_ar || '',
  name_fr: src.name_fr || '',
  kinds,
  items: src.items.map((it) => ({
    key: it.id ? `i${it.id}` : nextKey(),
    id: it.id ?? null,
    type: it.type,
    label_ar: it.label_ar || '',
    label_fr: it.label_fr || '',
    answered: it.answered || 0,
  })),
});

const errorText = (t, err) =>
  ({
    eval_needs_score: t('eval.errorNeedsScore'),
    eval_item_type_locked: t('eval.errorTypeLocked'),
    'invalid name': t('eval.errorName'),
    'invalid item label': t('eval.errorLabel'),
  })[err.message] || displayError(err);

/**
 * Paramètres → «Grilles d'évaluation». The admin decides what the قادة rate a نشاط on:
 * a ready form from منتدى مهدي الكشفي, adjusted or not, or one of his own; and which
 * form each kind of نشاط uses (one per kind).
 */
export default function EvalFormsPanel() {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const toast = useToast();
  const confirm = useConfirm();
  const { data, setData, loading, error, reload } = useFetch('/eval-forms');
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState(null);

  async function remove(f) {
    const name = evalText(f, 'name', lng);
    if (
      !(await confirm({
        title: t('common.delete'),
        message: f.evaluations ? t('eval.deleteFormUsed', { name }) : t('eval.deleteFormConfirm', { name }),
        confirmLabel: t('common.delete'),
      }))
    )
      return;
    try {
      const res = await api.del(`/eval-forms/${f.id}`);
      setData(res);
      toast.success(t(res.archived ? 'eval.formArchived' : 'eval.formDeleted'));
    } catch (err) {
      // The error itself, not its text: a lost connection then says so
      toast.error(err);
    }
  }

  if (loading)
    return (
      <CardContent className="space-y-3">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-20 w-full" />
      </CardContent>
    );
  if (error)
    return (
      <CardContent>
        <ErrorState message={t('error.loadFailed')} onRetry={reload} retryLabel={t('error.retry')} />
      </CardContent>
    );

  const formOfKind = (kind) => data.forms.find((f) => f.kinds.includes(kind));
  return (
    <CardContent className="space-y-5">
      <p className="text-sm text-muted-foreground">{t('eval.settingsHint')}</p>

      {/* Which form each kind of نشاط, then of camp and course, is rated with, at a glance */}
      <section aria-labelledby="eval-kinds" className="space-y-2.5">
        <h3 id="eval-kinds" className="text-sm font-semibold">
          {t('eval.kindsTitle')}
        </h3>
        <div className="space-y-4 rounded-xl bg-field px-4 pt-3.5 pb-1.5">
          {EVAL_KIND_GROUPS.map((g) => (
            <section key={g.key} aria-labelledby={`eval-kinds-${g.key}`}>
              <h4 id={`eval-kinds-${g.key}`} className="text-[0.8125rem] font-medium text-muted-foreground">
                {t(g.title)}
              </h4>
              <dl className="divide-y divide-border text-sm">
                {g.kinds.map((kind) => {
                  const f = formOfKind(kind);
                  return (
                    <div key={kind} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-4 py-2.5">
                      <dt>{t(EVAL_KIND_KEYS[kind])}</dt>
                      <dd className={f ? 'font-medium' : 'text-muted-foreground'}>
                        {f ? <bdi>{evalText(f, 'name', lng)}</bdi> : t('eval.noEval')}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </section>
          ))}
        </div>
      </section>

      {/* A form opens for correction from its line, and adding one is a line like the others.
          What it is used for is in the block above: said again only when it is for nothing */}
      <ul className="-mx-4 [--line-start:4.375rem] sm:-mx-5 sm:[--line-start:4.625rem]">
        {data.forms.map((f) => {
          const name = evalText(f, 'name', lng);
          const scores = f.items.filter((it) => it.type === 'score').length;
          const texts = f.items.filter((it) => it.type === 'text').length;
          const forEventsOnly = f.kinds.length > 0 && f.kinds.every((k) => EVENT_EVAL_KINDS.includes(k));
          return (
            <li key={f.id} className={cn(ITEM_LINE, 'flex items-center pe-1.5 sm:pe-2.5')}>
              <button
                type="button"
                onClick={() => setDraft(toDraft(f, { id: f.id, preset: f.preset, kinds: f.kinds }))}
                aria-label={`${t('common.edit')} — ${name}`}
                aria-describedby={`eval-form-${f.id}`}
                className={cn(ENTRY_LINE, ENTRY_TAP)}
              >
                <IconTile tint={forEventsOnly ? 4 : 3}>{forEventsOnly ? <IconTent /> : <IconClipboard />}</IconTile>
                <span className="min-w-0 flex-1">
                  <span className="block text-[1.0625rem] leading-snug font-medium sm:text-[0.9375rem]">
                    <bdi>{name}</bdi>
                  </span>
                  <span
                    id={`eval-form-${f.id}`}
                    className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground"
                  >
                    <MetaParts
                      parts={[
                        !f.kinds.length && <span className="font-medium text-foreground">{t('eval.noKind')}</span>,
                        <>{t('eval.formCounts', { scores, texts })}</>,
                        usageText(t, f),
                        f.preset && t('eval.fromPreset'),
                      ]}
                    />
                  </span>
                </span>
              </button>
              <Button
                variant="destructive-ghost"
                size="icon"
                onClick={() => remove(f)}
                aria-label={`${t('common.delete')} — ${name}`}
                className="shrink-0"
              >
                <IconTrash />
              </Button>
            </li>
          );
        })}
        <AddLine onClick={() => setPicking(true)}>{t('eval.addForm')}</AddLine>
      </ul>

      <PresetPicker
        open={picking}
        presets={data.presets}
        onClose={() => setPicking(false)}
        onPick={(p) => {
          setPicking(false);
          setDraft(toDraft(p, { preset: p.key }));
        }}
        onBlank={() => {
          setPicking(false);
          setDraft(toDraft({ items: [{ type: 'score' }] }));
        }}
      />

      <FormEditor
        draft={draft}
        forms={data.forms}
        onClose={() => setDraft(null)}
        onSaved={(res) => {
          setData(res);
          setDraft(null);
          toast.success(t('eval.formSaved'));
        }}
      />
    </CardContent>
  );
}

/**
 * The presets, those written for a نشاط, then those for camps and courses. Each unfolds
 * into its indicators and its source on montadamahdi.net.
 */
function PresetPicker({ open, presets, onClose, onPick, onBlank }) {
  const { t } = useTranslation();
  const groups = EVAL_KIND_GROUPS.map((g) => ({
    ...g,
    presets: presets.filter((p) => (p.target || 'session') === g.key),
  })).filter((g) => g.presets.length > 0);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('eval.pickTitle')}
      description={t('eval.pickHint')}
      size="lg"
      autoFocus={false}
      footer={
        <div className="flex items-center justify-between gap-2">
          <Button variant="outline" onClick={onBlank}>
            <IconPlus />
            {t('eval.blankForm')}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        {groups.map((g) => (
          <section key={g.key} aria-labelledby={`eval-presets-${g.key}`}>
            <h3 id={`eval-presets-${g.key}`} className="text-base font-semibold">
              {t(g.title)}
            </h3>
            <ul className="divide-y divide-border">
              {g.presets.map((p) => (
                <PresetOption key={p.key} preset={p} onPick={() => onPick(p)} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}

function PresetOption({ preset, onPick }) {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const [open, setOpen] = useState(false);
  const listId = useId();
  const scores = preset.items.filter((it) => it.type === 'score').length;
  const texts = preset.items.filter((it) => it.type === 'text').length;
  return (
    <li className="pt-3 pb-1">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[1.0625rem] leading-snug font-medium sm:text-[0.9375rem]">
            <bdi>{evalText(preset, 'name', lng)}</bdi>
          </p>
          <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">{t('eval.formCounts', { scores, texts })}</p>
        </div>
        {/* Outline: a list of ten filled buttons would compete with each other */}
        <Button size="sm" variant="outline" onClick={onPick} className="shrink-0">
          {t('eval.usePreset')}
        </Button>
      </div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
        className="focus-ring inline-flex min-h-11 cursor-pointer items-center gap-1 rounded text-[0.8125rem] font-medium text-primary sm:min-h-9"
      >
        {t(open ? 'eval.hidePreview' : 'eval.previewItems')}
        <IconChevronDown className={cn('size-4 transition-[rotate] duration-200', open && 'rotate-180')} />
      </button>
      {open && (
        <div id={listId} className="mb-3 space-y-3 rounded-xl bg-field px-4 pt-3.5 pb-1.5 text-sm">
          {groupByAxis(preset.items).map((g, gi) => (
            <div key={gi} className="space-y-1">
              {g.axis && (
                <p className="font-semibold">
                  <bdi>{evalText(g.axis, 'label', lng)}</bdi>
                </p>
              )}
              <ul className="space-y-1 text-muted-foreground">
                {g.items.map((it, i) => (
                  <li key={i}>
                    <bdi>{evalText(it, 'label', lng)}</bdi>
                    {it.type === 'text' && <span> — {t('eval.typeText')}</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <a
            href={preset.source.url}
            target="_blank"
            rel="noreferrer"
            className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded text-[0.8125rem] text-muted-foreground underline-offset-2 hover:text-primary hover:underline sm:min-h-9"
          >
            <IconLink className="size-4 shrink-0" />
            {/* One run of text: a long title wraps as a sentence instead of leaving
                «Source» and its colon on lines of their own */}
            <span>
              {t('eval.source')} <bdi>{preset.source.title}</bdi>
            </span>
          </a>
        </div>
      )}
    </li>
  );
}

function FormEditor({ draft, forms, onClose, onSaved }) {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const toast = useToast();
  const confirm = useConfirm();
  const formId = useId();
  // The draft lives here while the dialog is open; a new one arrives with each opening
  const [state, setState] = useState(draft);
  const [shown, setShown] = useState(draft);
  const [saving, setSaving] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  if (draft !== shown) {
    setShown(draft);
    setState(draft);
    setShowErrors(false);
  }
  const d = state;

  const patch = (p) => setState((s) => ({ ...s, ...p }));
  const patchItem = (key, p) =>
    setState((s) => ({ ...s, items: s.items.map((it) => (it.key === key ? { ...it, ...p } : it)) }));
  const move = (index, step) =>
    setState((s) => {
      const items = [...s.items];
      const [row] = items.splice(index, 1);
      items.splice(index + step, 0, row);
      return { ...s, items };
    });
  const add = (type) =>
    setState((s) => ({
      ...s,
      items: [...s.items, { key: nextKey(), id: null, type, label_ar: '', label_fr: '', answered: 0 }],
    }));
  async function removeItem(it) {
    if (it.answered > 0 && !(await confirm({ title: t('eval.removeItem'), message: t('eval.removeAnsweredConfirm') })))
      return;
    setState((s) => ({ ...s, items: s.items.filter((x) => x.key !== it.key) }));
  }
  const toggleKind = (k) =>
    patch({ kinds: d.kinds.includes(k) ? d.kinds.filter((x) => x !== k) : [...d.kinds, k] });

  const nameMissing = d && !d.name_ar.trim() && !d.name_fr.trim();
  const labelMissing = (it) => !it.label_ar.trim() && !it.label_fr.trim();
  const noScore = d && !d.items.some((it) => it.type === 'score');
  // Kinds this form would take from another one
  const moves = d
    ? d.kinds
        .map((k) => ({ kind: k, from: forms.find((f) => f.id !== d.id && f.kinds.includes(k)) }))
        .filter((m) => m.from)
    : [];

  async function save(e) {
    e.preventDefault();
    if (nameMissing || noScore || d.items.some(labelMissing)) {
      const form = e.currentTarget;
      setShowErrors(true);
      toast.error(t(nameMissing ? 'eval.errorName' : noScore ? 'eval.errorNeedsScore' : 'eval.errorLabel'));
      requestAnimationFrame(() => form.querySelector('[aria-invalid="true"], [data-needs-score="true"]')?.focus());
      return;
    }
    setSaving(true);
    const body = {
      name_ar: d.name_ar,
      name_fr: d.name_fr,
      preset: d.preset,
      kinds: d.kinds,
      items: d.items.map(({ id, type, label_ar, label_fr }) => ({ id, type, label_ar, label_fr })),
    };
    try {
      onSaved(d.id ? await api.put(`/eval-forms/${d.id}`, body) : await api.post('/eval-forms', body));
    } catch (err) {
      toast.error(errorText(t, err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={!!draft}
      onClose={onClose}
      title={d?.id ? t('eval.editForm') : t('eval.newForm')}
      size="lg"
      autoFocus={false}
      footer={
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {t('common.save')}
          </Button>
        </div>
      }
    >
      {d && (
        <form
          id={formId}
          onSubmit={save}
          className="space-y-7 *:not-first:border-t *:not-first:border-border *:not-first:pt-6"
          noValidate
        >
          <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`${formId}-ar`}>{t('eval.nameAr')}</Label>
              <Input
                id={`${formId}-ar`}
                dir="rtl"
                lang="ar"
                value={d.name_ar}
                maxLength={120}
                onChange={(e) => patch({ name_ar: e.target.value })}
                aria-invalid={showErrors && nameMissing}
                aria-describedby={showErrors && nameMissing ? `${formId}-name-error` : undefined}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${formId}-fr`}>{t('eval.nameFr')}</Label>
              <Input
                id={`${formId}-fr`}
                dir="ltr"
                lang="fr"
                value={d.name_fr}
                maxLength={120}
                onChange={(e) => patch({ name_fr: e.target.value })}
                aria-invalid={showErrors && nameMissing}
                aria-describedby={showErrors && nameMissing ? `${formId}-name-error` : undefined}
              />
            </div>
            {showErrors && nameMissing && (
              <p id={`${formId}-name-error`} className="text-xs font-medium text-destructive sm:col-span-2">
                {t('eval.errorName')}
              </p>
            )}
          </div>

          <div role="group" aria-labelledby={`${formId}-kinds`} className="space-y-4">
            <h3 id={`${formId}-kinds`} className="text-base font-semibold">
              {t('eval.usedFor')}
            </h3>
            {EVAL_KIND_GROUPS.map((g) => (
              <div key={g.key} role="group" aria-labelledby={`${formId}-kinds-${g.key}`} className="space-y-2">
                <p id={`${formId}-kinds-${g.key}`} className="text-sm font-medium">
                  {t(g.title)}
                </p>
                <div className="flex flex-wrap gap-2">
                  {g.kinds.map((k) => (
                    <ChoiceChip key={k} on={d.kinds.includes(k)} onClick={() => toggleKind(k)}>
                      {t(EVAL_KIND_KEYS[k])}
                    </ChoiceChip>
                  ))}
                </div>
              </div>
            ))}
            {moves.map((m) => (
              <p key={m.kind} className="text-[0.8125rem] font-medium text-warning">
                {t('eval.kindMoves', { kind: kindName(t, m.kind), form: evalText(m.from, 'name', lng) })}
              </p>
            ))}
          </div>

          <div className="space-y-4">
            <div>
              <h3 className="text-base font-semibold">{t('eval.items')}</h3>
              <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">{t('eval.itemsHint')}</p>
            </div>
            <ol className="space-y-2">
              {d.items.map((it, i) => (
                <ItemRow
                  key={it.key}
                  it={it}
                  index={i}
                  last={i === d.items.length - 1}
                  invalid={showErrors && labelMissing(it)}
                  onPatch={(p) => patchItem(it.key, p)}
                  onMove={(step) => move(i, step)}
                  onRemove={() => removeItem(it)}
                />
              ))}
            </ol>
            {showErrors && noScore && (
              <p id={`${formId}-score-error`} className="text-xs font-medium text-destructive">
                {t('eval.errorNeedsScore')}
              </p>
            )}
            <div className="flex gap-2">
              {ITEM_TYPES.map((type) => (
                <Button
                  key={type}
                  type="button"
                  variant="outline"
                  size="sm"
                  data-needs-score={type === 'score' && showErrors && noScore ? 'true' : undefined}
                  aria-describedby={type === 'score' && showErrors && noScore ? `${formId}-score-error` : undefined}
                  onClick={() => add(type)}
                  className="max-sm:grow max-sm:px-2"
                >
                  <IconPlus />
                  {t(`eval.add.${type}`)}
                </Button>
              ))}
            </div>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/**
 * A row of the form: its type, its wording in Arabic and in French, and its place.
 * An axis reads as a heading (set apart, in heavier type), so the structure shows while
 * editing.
 */
function ItemRow({ it, index, last, invalid, onPatch, onMove, onRemove }) {
  const { t } = useTranslation();
  const base = useId();
  const locked = it.answered > 0;
  return (
    <li className={cn('space-y-2 rounded-xl bg-field p-3', it.type === 'axis' && 'not-first:mt-6')}>
      <div className="flex items-center gap-1">
        <span className="min-w-5 shrink-0 text-[0.8125rem] font-medium text-muted-foreground tabular-nums">
          {index + 1}
        </span>
        <div className="me-auto min-w-0 flex-1 sm:max-w-56">
          {locked ? (
            // Already answered: its type is a fact, no longer a choice — said under the row
            <p className="text-sm font-medium">{t(TYPE_KEYS[it.type])}</p>
          ) : (
            <Select
              // At 360px «Indicateur (1 à 5)» fits beside its three buttons to the letter
              className="max-sm:gap-1 max-sm:px-2.5 max-sm:text-[0.8125rem]"
              value={it.type}
              onChange={(e) => onPatch({ type: e.target.value })}
              aria-label={t('eval.itemType')}
            >
              {ITEM_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(TYPE_KEYS[type])}
                </option>
              ))}
            </Select>
          )}
        </div>
        <div className="-me-1.5 flex shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => onMove(-1)}
            disabled={index === 0}
            aria-label={t('eval.moveUp')}
          >
            <IconChevronDown className="rotate-180" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => onMove(1)}
            disabled={last}
            aria-label={t('eval.moveDown')}
          >
            <IconChevronDown />
          </Button>
          <Button type="button" variant="destructive-ghost" size="icon" onClick={onRemove} aria-label={t('eval.removeItem')}>
            <IconTrash />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Input
          id={`${base}-ar`}
          dir="rtl"
          lang="ar"
          value={it.label_ar}
          maxLength={300}
          placeholder={t('eval.labelAr')}
          aria-label={`${t(TYPE_KEYS[it.type])} ${index + 1} — ${t('eval.labelAr')}`}
          aria-invalid={invalid}
          aria-describedby={invalid ? `${base}-error` : undefined}
          onChange={(e) => onPatch({ label_ar: e.target.value })}
          className={cn(it.type === 'axis' && 'font-semibold')}
        />
        <Input
          id={`${base}-fr`}
          dir="ltr"
          lang="fr"
          value={it.label_fr}
          maxLength={300}
          placeholder={t('eval.labelFr')}
          aria-label={`${t(TYPE_KEYS[it.type])} ${index + 1} — ${t('eval.labelFr')}`}
          aria-invalid={invalid}
          aria-describedby={invalid ? `${base}-error` : undefined}
          onChange={(e) => onPatch({ label_fr: e.target.value })}
          className={cn(it.type === 'axis' && 'font-semibold')}
        />
      </div>
      {invalid && (
        <p id={`${base}-error`} className="text-xs font-medium text-destructive">
          {t('eval.errorLabel')}
        </p>
      )}
      {locked && <p className="text-xs text-muted-foreground">{t('eval.itemAnswered', { count: it.answered })}</p>}
    </li>
  );
}
