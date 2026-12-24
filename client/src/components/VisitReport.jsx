import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { displayError } from '../lib/errors';
import { avatarName, memberName } from '../utils';
import {
  AddLine,
  Avatar,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ChoiceChip,
  cn,
  Dialog,
  Field,
  IconPencil,
  IconPlus,
  ITEM_LINE,
  MetaParts,
  Textarea,
  useToast,
} from './ui';

// زيارة الأهل : qui a reçu les قادة, et de quoi on a parlé — mêmes listes que le serveur
export const VISIT_MET = ['father', 'mother', 'parents', 'guardian', 'other'];
export const VISIT_TOPICS = ['attendance', 'behavior', 'studies', 'health', 'dues', 'activities', 'family', 'other'];

export const hasVisitDetails = (v) =>
  !!(v && (v.visit_met || v.visit_topics?.length || v.visit_note || v.visit_followup));

/**
 * What happened at one family's, as it reads on the visit's page, in the member's file
 * and in his follow-up thread. Nothing when nothing was written.
 */
export function VisitDetails({ v, className }) {
  const { t } = useTranslation();
  if (!hasVisitDetails(v)) return null;
  return (
    <div className={cn('space-y-1.5 text-[0.9375rem] leading-normal sm:text-sm', className)}>
      {(v.visit_met || v.visit_topics?.length > 0) && (
        <p className="text-[0.8125rem] text-muted-foreground">
          <MetaParts
            parts={[
              v.visit_met && t('visit.metBy', { who: t(`visit.met.${v.visit_met}`) }),
              ...(v.visit_topics || []).map((k) => t(`visit.topic.${k}`)),
            ]}
          />
        </p>
      )}
      {v.visit_note && <p dir="auto" className="whitespace-pre-line text-start [overflow-wrap:anywhere]">{v.visit_note}</p>}
      {/* Something left to do: the only word in colour */}
      {v.visit_followup && (
        <p className="whitespace-pre-line [overflow-wrap:anywhere]">
          <span className="font-semibold text-warning">{t('visit.followup')}</span>
          {' — '}
          <bdi>{v.visit_followup}</bdi>
        </p>
      )}
    </div>
  );
}

/** Le récit général de la visite : déroulement, ambiance, ce qui a été convenu. */
export function VisitReportCard({ session, editable, onChange }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const report = session.report || '';

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await api.put(`/sessions/${session.id}/report`, { report: draft });
      onChange(r.report);
      setDraft(null);
      toast.success(t('common.saved'));
    } catch (err) {
      toast.error(displayError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader className={cn('flex-row items-center justify-between gap-3', !report && draft === null && 'pb-1.5 sm:pb-1.5')}>
        <CardTitle>{t('visit.report')}</CardTitle>
        {editable && draft === null && report && (
          <Button variant="outline" size="sm" onClick={() => setDraft(report)} className="-my-1.5 shrink-0">
            <IconPencil />
            {t('common.edit')}
          </Button>
        )}
      </CardHeader>
      {editable && draft === null && !report ? (
        <ul className="pb-2">
          <AddLine onClick={() => setDraft('')} hint={t('visit.reportHint')}>
            {t('visit.reportAdd')}
          </AddLine>
        </ul>
      ) : (
        <CardContent>
          {draft !== null ? (
            <form onSubmit={save} className="space-y-4">
              <Field hint={t('visit.reportHint')}>
                {(p) => (
                  <Textarea
                    {...p}
                    dir="auto"
                    aria-label={t('visit.report')}
                    rows={5}
                    maxLength={4000}
                    autoFocus
                    value={draft}
                    placeholder={t('visit.reportPlaceholder')}
                    onChange={(e) => setDraft(e.target.value)}
                  />
                )}
              </Field>
              <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
                <Button variant="outline" onClick={() => setDraft(null)} disabled={saving}>
                  {t('common.cancel')}
                </Button>
                <Button type="submit" loading={saving}>
                  {t('common.save')}
                </Button>
              </div>
            </form>
          ) : report ? (
            <p dir="auto" className="max-w-prose text-[0.9375rem] leading-relaxed whitespace-pre-line text-start [overflow-wrap:anywhere]">
              {report}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">{t('visit.noReport')}</p>
          )}
        </CardContent>
      )}
    </Card>
  );
}

/** Une famille : qui a reçu, les sujets, ce qui s'est dit, la suite à donner. */
function VisitNoteDialog({ session, member, onClose, onSaved }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [form, setForm] = useState(() => ({
    met: member.visit_met || '',
    topics: member.visit_topics || [],
    note: member.visit_note || '',
    followup: member.visit_followup || '',
  }));
  const [saving, setSaving] = useState(false);
  const toggleTopic = (k) =>
    setForm((f) => ({ ...f, topics: f.topics.includes(k) ? f.topics.filter((x) => x !== k) : [...f.topics, k] }));

  async function save(e) {
    e?.preventDefault();
    setSaving(true);
    try {
      const r = await api.put(`/sessions/${session.id}/visit/${member.id}`, form);
      onSaved(r);
      toast.success(t('common.saved'));
    } catch (err) {
      toast.error(displayError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('visit.familyOf', { name: memberName(member) })}
      footer={
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button onClick={save} loading={saving}>
            {t('common.save')}
          </Button>
        </div>
      }
    >
      <form onSubmit={save} className="space-y-5">
        <div className="space-y-2">
          <p className="text-sm font-medium" id="visit-met-label">
            {t('visit.metLabel')}
          </p>
          <div className="flex flex-wrap gap-2" role="group" aria-labelledby="visit-met-label">
            {VISIT_MET.map((k) => (
              <ChoiceChip
                key={k}
                on={form.met === k}
                onClick={() => setForm((f) => ({ ...f, met: f.met === k ? '' : k }))}
              >
                {t(`visit.met.${k}`)}
              </ChoiceChip>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium" id="visit-topics-label">
            {t('visit.topicsLabel')}
          </p>
          <div className="flex flex-wrap gap-2" role="group" aria-labelledby="visit-topics-label">
            {VISIT_TOPICS.map((k) => (
              <ChoiceChip key={k} on={form.topics.includes(k)} onClick={() => toggleTopic(k)}>
                {t(`visit.topic.${k}`)}
              </ChoiceChip>
            ))}
          </div>
        </div>
        <Field label={t('visit.note')}>
          {(p) => (
            <Textarea
              {...p}
              dir="auto"
              rows={4}
              maxLength={2000}
              value={form.note}
              placeholder={t('visit.notePlaceholder')}
              onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
            />
          )}
        </Field>
        <Field label={t('visit.followup')} hint={t('visit.followupHint')}>
          {(p) => (
            <Textarea
              {...p}
              dir="auto"
              rows={2}
              maxLength={500}
              value={form.followup}
              onChange={(e) => setForm((f) => ({ ...f, followup: e.target.value }))}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

/**
 * Les familles visitées, chacune avec ce qui s'est passé chez elle. Remplace la liste de
 * présence sur une زيارة : il n'y a rien à pointer, il y a à raconter.
 */
export function VisitFamilies({ session, editable, writableBranchIds, onSaved }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(null);
  const visited = (session.roster || []).filter((m) => m.status === 'present');
  const canWrite = (m) => editable && writableBranchIds.includes(m.branch_id);
  const done = visited.filter(hasVisitDetails).length;

  return (
    <Card className="pb-2">
      <CardHeader className="pb-1.5 sm:pb-1.5">
        <CardTitle>
          {t('session.visitedMembers')}
          <span className="ms-2 font-normal tabular-nums text-muted-foreground">{visited.length}</span>
        </CardTitle>
        {visited.length > 0 && (
          <CardDescription className="tabular-nums">
            {t('visit.detailsProgress', { done, total: visited.length })}
          </CardDescription>
        )}
      </CardHeader>
      {visited.length === 0 ? (
        <p className="px-4 pb-2 text-sm text-muted-foreground sm:px-5">{t('session.emptyRoster')}</p>
      ) : (
        <ul className="[--line-start:4.25rem] sm:[--line-start:4.5rem]">
          {visited.map((m) => {
            const filled = hasVisitDetails(m);
            return (
              <li key={m.id} className={cn(ITEM_LINE, 'px-4 py-2 sm:px-5')}>
                {/* The first time, the way to write what was said goes under the name on a
                    phone, in words; once written, a pencil beside it is enough */}
                <div className={cn('flex items-center gap-x-3', !filled && 'flex-wrap')}>
                  <Link
                    to={`/members/${m.id}`}
                    className={cn(
                      'focus-ring flex min-h-11 min-w-0 items-center gap-3 rounded-lg transition-colors hover:text-primary',
                      filled ? 'flex-1' : 'grow basis-52'
                    )}
                  >
                    <Avatar photo={m.photo} name={avatarName(m)} />
                    <span className="min-w-0">
                      <span className="block text-[1.0625rem] leading-snug font-medium sm:text-[0.9375rem]">
                        <bdi>{memberName(m)}</bdi>
                      </span>
                      {!filled && (
                        <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">{t('visit.noDetails')}</span>
                      )}
                    </span>
                  </Link>
                  {canWrite(m) && (
                    <Button
                      variant={filled ? 'ghost' : 'outline'}
                      size="sm"
                      onClick={() => setOpen(m)}
                      aria-label={`${t(filled ? 'common.edit' : 'visit.addDetails')} — ${memberName(m)}`}
                      className={filled ? 'shrink-0 max-sm:w-11 max-sm:px-0' : 'max-sm:ms-13 max-sm:mt-1 max-sm:mb-1.5'}
                    >
                      {filled ? <IconPencil /> : <IconPlus />}
                      <span className={filled ? 'max-sm:hidden' : undefined}>
                        {t(filled ? 'common.edit' : 'visit.addDetails')}
                      </span>
                    </Button>
                  )}
                </div>
                {filled && <VisitDetails v={m} className="ms-13 pb-1.5" />}
              </li>
            );
          })}
        </ul>
      )}
      {open && (
        <VisitNoteDialog
          session={session}
          member={open}
          onClose={() => setOpen(null)}
          onSaved={(r) => {
            onSaved(r);
            setOpen(null);
          }}
        />
      )}
    </Card>
  );
}
