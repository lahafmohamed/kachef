import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, leaderFits } from '../api';
import { displayError } from '../lib/errors';
import { useAuth, usePerms } from '../auth';
import { useFetch } from '../hooks';
import { branchName, fmtDate, memberName, todayISO } from '../utils';
import DatePicker from './DatePicker';
import SearchSelect from './SearchSelect';
import TimePicker from './TimePicker';
import { Button, cn, Dialog, ErrorState, Input, Label, Select, Textarea, IconChevronDown } from './ui';
import { BranchRequirementGrid } from './MatalibCatalog';

/**
 * نموذج بطاقة التحضير — يخدم الإنشاء و التعديل معًا: initial فارغ يعني بطاقة
 * جديدة (POST)، و بطاقة قائمة تعني تعديلًا (PUT على رقمها). الحقول النصية الطويلة
 * (الأهداف، الفقرات و الطرق التدريبية، الوسائل، الملاحظات) نص حر متعدد الأسطر.
 */
const EMPTY = {
  branch_id: '',
  leader_id: '',
  session_id: '',
  title: '',
  date: todayISO(),
  start_time: '',
  place: '',
  matalib: [],
  goals: '',
  segments: '',
  tools: '',
  notes: '',
};

// Dated the day the form opens, not the day the app was loaded: an installed app stays
// open for days
const emptyCard = () => ({ ...EMPTY, date: todayISO() });

// The نشاطات offered for the link: the فرقة's activities of the last six months and
// ahead — not every kind of every year, through the heaviest list query of the app
const SESSIONS_FROM_DAYS = 180;
const sessionsFrom = () => new Date(Date.now() - SESSIONS_FROM_DAYS * 86400000).toISOString().slice(0, 10);

const fromCard = (c) => ({
  branch_id: String(c.branch_id),
  leader_id: c.leader_id ? String(c.leader_id) : '',
  session_id: c.session_id ? String(c.session_id) : '',
  title: c.title,
  date: c.date,
  start_time: c.start_time || '',
  place: c.place || '',
  matalib: c.matalib || [],
  goals: c.goals || '',
  segments: c.segments || '',
  tools: c.tools || '',
  notes: c.notes || '',
});

// A new card that starts filled — from a نشاط that has none yet, or a card duplicated.
// Only what is given is taken; the rest stays as for a blank card.
const fromDefaults = (d) => ({
  ...emptyCard(),
  ...Object.fromEntries(
    Object.keys(EMPTY)
      .filter((k) => d[k] !== undefined && d[k] !== null)
      .map((k) => [k, Array.isArray(EMPTY[k]) ? [...d[k]] : String(d[k])])
  ),
});

// What the قائد writes, in the order of the printed card
const WRITTEN = [
  { key: 'goals', rows: 3 },
  { key: 'segments', rows: 6, hint: 'prep.segmentsHint' },
  { key: 'tools', rows: 2 },
  { key: 'notes', rows: 2 },
];

/**
 * `initial` is a card being edited (PUT); `defaults` only prefills a new one (POST).
 * `branches`, `leaders`: the page's own fetches, so a list that failed can be asked again here.
 */
export default function PrepCardForm({ open, onClose, initial, defaults, branches, leaders, onSaved }) {
  const { t } = useTranslation();
  const formId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!open) return;
    setSaving(false);
    setError(null);
  }, [open]);
  const failed = branches.error || leaders.error;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={t(initial ? 'prep.editCard' : 'prep.newCard')}
      footer={
        failed ? undefined : (
          // The form runs two screens long: the refusal sits by the button that was pressed
          <div className="space-y-2">
            {error && (
              <p role="alert" className="text-sm font-medium text-destructive">
                {error}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
              <Button variant="outline" onClick={onClose}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" form={formId} loading={saving}>
                {t('common.save')}
              </Button>
            </div>
          </div>
        )
      }
    >
      {failed ? (
        <ErrorState
          message={t('error.loadFailed')}
          onRetry={() => {
            if (branches.error) branches.reload();
            if (leaders.error) leaders.reload();
          }}
          retryLabel={t('error.retry')}
        />
      ) : (
        open && (
          <PrepCardFields
            formId={formId}
            initial={initial}
            defaults={defaults}
            branchList={branches.data || []}
            leaderList={leaders.data || []}
            setSaving={setSaving}
            setError={setError}
            onSaved={onSaved}
          />
        )
      )}
    </Dialog>
  );
}

function PrepCardFields({ formId, initial, defaults, branchList, leaderList, setSaving, setError, onSaved }) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const [form, setForm] = useState(() => (initial ? fromCard(initial) : defaults ? fromDefaults(defaults) : emptyCard()));
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  // /sessions needs sessions.read, which prep.manage does not bring: without it the
  // picker keeps the card's own link and says nothing failed
  const { has } = usePerms();
  const canListSessions = has('sessions.read');
  // The 100-odd مطالب stay folded behind the picked ones until asked for
  const [showMatalib, setShowMatalib] = useState(false);
  const matalibRef = useRef(null);

  const selectedBranch = branchList.find((b) => b.id === Number(form.branch_id));
  const leaderOptions = leaderList
    .filter(
      (l) =>
        (l.status === 'active' && (!selectedBranch || leaderFits(l, selectedBranch.section))) ||
        l.id === Number(form.leader_id)
    )
    .map((l) => ({ value: l.id, label: memberName(l) }));

  // أنشطة الفرقة المختارة — للربط الاختياري بالنشاط الذي حُضِّرت له البطاقة.
  // تُحمَّل عند اختيار الفرقة فقط: القائمة الكاملة طويلة بلا داعٍ.
  const [from] = useState(sessionsFrom);
  const sessions = useFetch(
    form.branch_id && canListSessions ? `/sessions?branch=${form.branch_id}&kind=activity&from=${from}` : null,
    { skip: !form.branch_id || !canListSessions }
  );
  const sessionOptions = (sessions.data || []).map((s) => ({
    value: s.id,
    label: `${s.title} — ${fmtDate(s.date)}`,
  }));
  // بطاقة قديمة مربوطة بنشاط خارج قائمة الفرقة الحالية: يبقى خيارها ظاهرًا بدل أن يضيع
  if (
    initial?.session_id &&
    String(form.session_id) === String(initial.session_id) &&
    !sessionOptions.some((o) => String(o.value) === String(initial.session_id))
  )
    sessionOptions.unshift({
      value: initial.session_id,
      label: `${initial.session_title || ''} — ${fmtDate(initial.session_date)}`,
    });

  // بطاقة جديدة: الفرقة الأولى مسبقًا، و القائد صاحب الحساب إن وُجد و إلا قائد الفرقة
  // — or, prefilled with a فرقة but no author, the same choice of author for that فرقة
  // — once: a later change of فرقة keeps its own rule (pickBranch)
  const seeded = useRef(false);
  useEffect(() => {
    if (initial || seeded.current || !branchList.length) return;
    seeded.current = true;
    const given = branchList.find((x) => String(x.id) === String(form.branch_id));
    if (given && form.leader_id) return;
    const b = given || branchList[0];
    setForm((f) => ({
      ...f,
      branch_id: String(b.id),
      leader_id: (given && f.leader_id) || String(user?.leader_id || b.leader_id || ''),
      // A فرقة out of this account's reach was asked for: its مطالب and نشاط go with it
      ...(given ? {} : { matalib: [], session_id: '' }),
    }));
  }, [initial, branchList, form.branch_id, form.leader_id, user]);

  // Opened, the section comes to the top: on a phone the grid would open below the fold
  useEffect(() => {
    if (!showMatalib || !matalibRef.current) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    matalibRef.current.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
  }, [showMatalib]);

  // تغيير الفرقة يُسقط المطالب و النشاط المربوط: كلاهما يخصّ فرقة بعينها. و فرقة
  // من القسم الآخر تُسقط القائد أيضًا: من يعدّ البطاقة من قسم فرقتها
  function pickBranch(id) {
    const next = branchList.find((b) => b.id === Number(id))?.section;
    setForm((f) => {
      const keepLeader = leaderFits(leaderList.find((l) => l.id === Number(f.leader_id)), next);
      return { ...f, branch_id: id, matalib: [], session_id: '', leader_id: keepLeader ? f.leader_id : '' };
    });
  }

  function toggleMatlab(n) {
    setForm((f) => ({
      ...f,
      matalib: f.matalib.includes(n) ? f.matalib.filter((x) => x !== n) : [...f.matalib, n],
    }));
  }

  async function save(e) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const body = {
        ...form,
        branch_id: Number(form.branch_id),
        leader_id: form.leader_id === '' ? null : Number(form.leader_id),
        session_id: form.session_id === '' ? null : Number(form.session_id),
        start_time: form.start_time || null,
        place: form.place || null,
        goals: form.goals || null,
        segments: form.segments || null,
        tools: form.tools || null,
        notes: form.notes || null,
      };
      const card = initial
        ? await api.put(`/prep-cards/${initial.id}`, body)
        : await api.post('/prep-cards', body);
      onSaved(card);
    } catch (err) {
      setError(displayError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      id={formId}
      onSubmit={save}
      className="space-y-6 [&>section]:space-y-4 [&>section+section]:border-t [&>section+section]:border-border [&>section+section]:pt-6"
    >
      {/* What, when and where, by whom, for which نشاط */}
      <section>
        <div className="space-y-1.5">
          <Label htmlFor="pc_title">{t('session.sessionTitle')}</Label>
          <Input id="pc_title" required autoComplete="off" value={form.title} onChange={set('title')} />
        </div>
        {/* Date and time share a row even on a phone */}
        <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)]">
          <div className="space-y-1.5">
            <Label htmlFor="pc_date">{t('common.date')}</Label>
            <DatePicker id="pc_date" required clearable={false} value={form.date} onChange={set('date')} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pc_time">{t('session.time')}</Label>
            <TimePicker id="pc_time" value={form.start_time} onChange={set('start_time')} />
          </div>
          <div className="col-span-2 space-y-1.5 sm:col-span-1">
            <Label htmlFor="pc_place">{t('session.place')}</Label>
            <Input id="pc_place" autoComplete="off" value={form.place} onChange={set('place')} />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="pc_branch">{t('member.branch')}</Label>
            <Select
              id="pc_branch"
              required
              value={form.branch_id}
              onChange={(e) => pickBranch(e.target.value)}
            >
              {branchList.map((b) => (
                <option key={b.id} value={b.id}>
                  {branchName(b, i18n.language)}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pc_leader">{t('prep.author')}</Label>
            <SearchSelect
              id="pc_leader"
              required
              // Not before the names are in: an id alone would be shown raw
              value={leaderList.length ? form.leader_id : ''}
              onChange={set('leader_id')}
              options={leaderOptions}
              placeholder={t('leader.selectLeader')}
              searchPlaceholder={t('session.searchLeader')}
              emptyLabel={t('member.noListValue')}
              ariaLabel={t('prep.author')}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pc_session">{t('prep.session')}</Label>
          {/* اختياري: البطاقة تُكتب قبل السبت و النشاط يُنشأ بعده غالبًا، فتُربط لاحقًا */}
          <SearchSelect
            id="pc_session"
            value={form.session_id}
            onChange={set('session_id')}
            options={sessionOptions}
            clearLabel={t('prep.noSession')}
            placeholder={t('prep.noSession')}
            searchPlaceholder={t('session.searchPlaceholder')}
            emptyLabel={t('common.noResults')}
            ariaLabel={t('prep.session')}
          />
          {sessions.error ? (
            <p role="alert" className="flex flex-wrap items-center gap-x-2 text-xs text-destructive">
              {t('error.loadFailed')}
              <button type="button" onClick={sessions.reload} className="focus-ring min-h-11 rounded font-medium underline sm:min-h-0">
                {t('error.retry')}
              </button>
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">{t('prep.sessionHint')}</p>
          )}
        </div>
      </section>

      <section>
        {WRITTEN.map(({ key, rows, hint }) => (
          <div key={key} className="space-y-1.5">
            <Label htmlFor={`pc_${key}`}>{t(`prep.${key}`)}</Label>
            {/* Arabic typed on the French screen runs its own way */}
            <Textarea
              id={`pc_${key}`}
              dir="auto"
              rows={rows}
              placeholder={hint && t(hint)}
              value={form[key]}
              onChange={set(key)}
              // As tall as its text: one scroll, the dialog's
              className="max-h-none"
            />
          </div>
        ))}
      </section>

      {/* المطالب: the picked numbers in a line; the full grid opens in place, in the dialog's
          own scroll — never a scroll box inside the scrolling dialog */}
      {selectedBranch?.total_requirements > 0 && (
        <section ref={matalibRef} aria-labelledby="pc_matalib_title">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <h3 id="pc_matalib_title" className="text-base font-semibold">
                {t('prep.matalib')}
              </h3>
              <p className={cn('text-sm tabular-nums', !form.matalib.length && 'text-muted-foreground')}>
                {form.matalib.length
                  ? [...form.matalib].sort((a, b) => a - b).join(t('member.listSep'))
                  : t('session.noMatalibPicked')}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              aria-expanded={showMatalib}
              aria-controls="pc_matalib"
              onClick={() => setShowMatalib((v) => !v)}
              className="shrink-0"
            >
              {t(showMatalib ? 'session.matalibDone' : 'session.matalibPick')}
              <IconChevronDown className={cn('transition-transform', showMatalib && 'rotate-180')} />
            </Button>
          </div>
          {showMatalib && (
            <div id="pc_matalib">
              <BranchRequirementGrid
                branchId={selectedBranch.id}
                total={selectedBranch.total_requirements}
                selected={form.matalib}
                onToggle={toggleMatlab}
                label={t('prep.matalib')}
              />
            </div>
          )}
        </section>
      )}
    </form>
  );
}
