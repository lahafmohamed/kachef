import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, leaderFits } from '../api';
import { displayError } from '../lib/errors';
import { useAuth, usePerms } from '../auth';
import { useFetch } from '../hooks';
import { branchName, fmtDate, memberName, todayISO } from '../utils';
import DatePicker from './DatePicker';
import SearchSelect from './SearchSelect';
import TimePicker from './TimePicker';
import { Button, Input, Label, Select, Textarea } from './ui';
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

/**
 * `initial` is a card being edited (PUT); `defaults` only prefills a new one (POST).
 */
export default function PrepCardForm({ initial, defaults, branches, leaders, onSaved, onCancel }) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const [form, setForm] = useState(() => (initial ? fromCard(initial) : defaults ? fromDefaults(defaults) : emptyCard()));
  // /sessions needs sessions.read, which prep.manage does not bring: without it the
  // picker keeps the card's own link and says nothing failed
  const { has } = usePerms();
  const canListSessions = has('sessions.read');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const branchList = branches || [];
  const leaderList = leaders || [];
  const selectedBranch = branchList.find((b) => b.id === Number(form.branch_id));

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
    <form onSubmit={save} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="pc_title">{t('session.sessionTitle')}</Label>
        <Input
          id="pc_title"
          required
          autoComplete="off"
          value={form.title}
          onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="pc_date">{t('common.date')}</Label>
          <DatePicker
            id="pc_date"
            required
            clearable={false}
            value={form.date}
            onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pc_time">{t('session.time')}</Label>
          <TimePicker
            id="pc_time"
            value={form.start_time}
            onChange={(e) => setForm((f) => ({ ...f, start_time: e.target.value }))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pc_place">{t('session.place')}</Label>
          <Input
            id="pc_place"
            autoComplete="off"
            value={form.place}
            onChange={(e) => setForm((f) => ({ ...f, place: e.target.value }))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pc_branch">{t('member.branch')}</Label>
          <Select id="pc_branch" required value={form.branch_id} onChange={(e) => pickBranch(e.target.value)}>
            {branchList.map((b) => (
              <option key={b.id} value={b.id}>
                {branchName(b, i18n.language)}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="pc_leader">{t('prep.author')}</Label>
          <Select
            id="pc_leader"
            required
            value={form.leader_id}
            onChange={(e) => setForm((f) => ({ ...f, leader_id: e.target.value }))}
          >
            <option value="" disabled>
              {t('leader.selectLeader')}
            </option>
            {leaderList
              .filter(
                (l) =>
                  (l.status === 'active' && (!selectedBranch || leaderFits(l, selectedBranch.section))) ||
                  l.id === Number(form.leader_id)
              )
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {memberName(l)}
                </option>
              ))}
          </Select>
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="pc_session">{t('prep.session')}</Label>
          {/* اختياري: البطاقة تُكتب قبل السبت و النشاط يُنشأ بعده غالبًا، فتُربط لاحقًا */}
          <SearchSelect
            id="pc_session"
            value={form.session_id}
            onChange={(e) => setForm((f) => ({ ...f, session_id: e.target.value }))}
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
      </div>

      {selectedBranch?.total_requirements > 0 && (
        <div className="space-y-1.5">
          <Label>
            {t('prep.matalib')}
            <span className="ms-2 font-normal tabular-nums text-muted-foreground">
              {t('session.selectedCount', { count: form.matalib.length })}
            </span>
          </Label>
          <BranchRequirementGrid
            branchId={selectedBranch.id}
            wrapClassName="max-h-56 overflow-y-auto rounded-lg border border-border p-2"
            total={selectedBranch.total_requirements}
            selected={form.matalib}
            onToggle={toggleMatlab}
            label={t('prep.matalib')}
          />
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="pc_goals">{t('prep.goals')}</Label>
        <Textarea
          id="pc_goals"
          rows={3}
          value={form.goals}
          onChange={(e) => setForm((f) => ({ ...f, goals: e.target.value }))}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="pc_segments">{t('prep.segments')}</Label>
        <Textarea
          id="pc_segments"
          rows={6}
          placeholder={t('prep.segmentsHint')}
          value={form.segments}
          onChange={(e) => setForm((f) => ({ ...f, segments: e.target.value }))}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="pc_tools">{t('prep.tools')}</Label>
        <Textarea
          id="pc_tools"
          rows={2}
          value={form.tools}
          onChange={(e) => setForm((f) => ({ ...f, tools: e.target.value }))}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="pc_notes">{t('prep.notes')}</Label>
        <Textarea
          id="pc_notes"
          rows={2}
          value={form.notes}
          onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
        />
      </div>

      {/* Pinned to the bottom of the dialog, like a Dialog footer: the form runs two
          screens long, and «حفظ» had to be scrolled to. The negative offsets cancel
          the dialog body's padding so the bar sits flush with its edges, scrolled or
          not; the error sits with the buttons so it shows wherever the form is. */}
      <div className="sticky -bottom-[max(1rem,env(safe-area-inset-bottom,0px))] z-10 -mx-4 -mb-[max(1rem,env(safe-area-inset-bottom,0px))] space-y-2 border-t border-border bg-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] sm:-bottom-[max(1.25rem,env(safe-area-inset-bottom,0px))] sm:-mx-5 sm:-mb-[max(1.25rem,env(safe-area-inset-bottom,0px))] sm:rounded-b-2xl sm:px-5">
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={saving}>
            {t('common.save')}
          </Button>
        </div>
      </div>
    </form>
  );
}
