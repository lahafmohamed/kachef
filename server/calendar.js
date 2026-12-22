// ---------- التقويم ----------
// The hijri events and Côte d'Ivoire's public holidays, laid on Gregorian days.
//
// Two reckonings live here on purpose, and must not be merged:
// - المناسبات follow the فوج's own hijri calendar: the tabular one the source site uses,
//   until the admin says which day a month really began (the moon decides, a day or two
//   either side).
// - Côte d'Ivoire's four Muslim holidays follow the government's announcement, which goes
//   by Umm al-Qura's dates (2026: 16 and 20 March, 25 August) — moving a month of ours does
//   not move a day off. They are an estimate until the admin enters the announced date.
//
// What the admin sets is kept in app_settings: «hijri_start:1448-08» and
// «holiday_date:korite:1448», each an ISO date.

// The site's 574 events (https://almaaref.org/takweem/islamic.php, read 2026-12-22):
// id = its own number there, m/d = hijri month and day, t/b = title and text. `fr` marks
// the main ones, the only ones translated. `dup` = the same event entered twice on the
// same day there: kept in the file, not shown.
const EVENTS = require('./hijriEvents.json').filter((e) => !e.dup);
const QUDS_DAY = 458; // the last Friday of رمضان, whatever its number: the site pins it to the 27th

const DAY_MS = 86_400_000;
const MAX_SHIFT = 2; // days either side of the computed date
const MAX_RANGE = 62;

// Dates are counted in whole days since 1970-01-01 (UTC): no timezone can shift them
const dayOf = (iso) => {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const ms = Date.parse(`${iso}T00:00:00Z`);
  // «2027-02-31» parses in some engines, to another day
  return Number.isFinite(ms) && isoOf(ms / DAY_MS) === iso ? ms / DAY_MS : null;
};
const isoOf = (day) => new Date(day * DAY_MS).toISOString().slice(0, 10);
const weekday = (day) => (((day + 4) % 7) + 7) % 7; // 0 = Sunday
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// A hijri month as one running number, so «the month before» needs no year arithmetic
const monthIndex = (year, month) => year * 12 + month - 1;
const yearMonth = (i) => ({ year: Math.floor(i / 12), month: (i % 12) + 1 });

/** The first day of a month in the tabular calendar («islamic-civil»): 30 and 29 days in turn. */
function computedStart(i) {
  const { year, month } = yearMonth(i);
  const julianDay = Math.ceil(29.5 * (month - 1)) + (year - 1) * 354 + Math.floor((3 + 11 * year) / 30) + 1948440;
  return julianDay - 2440588;
}

/**
 * The first day of any month, given those the admin set (Map monthIndex -> day). A month
 * nobody set keeps its computed day, moved only as far as needed for every month between
 * it and the ones that were set to last 29 or 30 days. So one late moon does not push the
 * whole year: the computed calendar takes over again as soon as it fits.
 */
function monthStarts(set) {
  const keys = [...set.keys()].sort((a, b) => a - b);
  return (i) => {
    if (set.has(i)) return set.get(i);
    const prev = keys.filter((k) => k < i).pop();
    const next = keys.find((k) => k > i);
    if (prev !== undefined) {
      let s = set.get(prev);
      for (let k = prev + 1; k <= i; k++) {
        let [lo, hi] = [s + 29, s + 30];
        if (next !== undefined) {
          lo = Math.max(lo, set.get(next) - 30 * (next - k));
          hi = Math.min(hi, set.get(next) - 29 * (next - k));
        }
        s = clamp(computedStart(k), lo, hi);
      }
      return s;
    }
    if (next !== undefined) {
      let s = set.get(next);
      for (let k = next - 1; k >= i; k--) s = clamp(computedStart(k), s - 30, s - 29);
      return s;
    }
    return computedStart(i);
  };
}

/** Can month `i` begin on `day`, next to the other months the admin set? */
function startFits(set, i, day) {
  if (Math.abs(day - computedStart(i)) > MAX_SHIFT) return false;
  for (const [k, d] of set) {
    if (k === i) continue;
    const [months, days] = k < i ? [i - k, day - d] : [k - i, d - day];
    if (days < 29 * months || days > 30 * months) return false;
  }
  return true;
}

/** The months touching [from, to], first to last. */
function monthsBetween(start, from, to) {
  // Month 0 of the count is 1/1/0; 29.530588 days a month lands within one of the right one
  let i = Math.floor((from - computedStart(0)) / 29.530588) - 1;
  while (start(i + 1) <= from) i++;
  const out = [];
  for (; start(i) <= to; i++) out.push(i);
  return out;
}

// ---------- Jours fériés de Côte d'Ivoire ----------
// Décret n° 96-205 du 7 mars 1996, article 2 modifié par le décret n° 2011-371 du
// 4 novembre 2011. `monday`: when the feast falls on a Sunday the day after is off too —
// the decree says it of these five only (not of la Toussaint, l'Assomption or le 15 novembre).
const FIXED = [
  { key: 'new_year', md: '01-01' },
  { key: 'labour', md: '05-01', monday: true },
  { key: 'national', md: '08-07', monday: true },
  { key: 'assumption', md: '08-15' },
  { key: 'all_saints', md: '11-01' },
  { key: 'peace', md: '11-15' },
  { key: 'christmas', md: '12-25', monday: true },
];
const FROM_EASTER = [
  { key: 'easter_monday', days: 1 },
  { key: 'ascension', days: 39 },
  { key: 'pentecost_monday', days: 50 },
];
const MUSLIM = {
  // Le lendemain de la nuit du 26 au 27, and of the eve of the 12th: the hijri day itself
  qadr: { m: 9, d: 27 },
  korite: { m: 10, d: 1, monday: true },
  tabaski: { m: 12, d: 10, monday: true },
  maouloud: { m: 3, d: 12 },
};

/** Easter Sunday (Gregorian computus, Meeus/Jones/Butcher). */
function easter(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - Math.floor(b / 4) - g + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1) / DAY_MS;
}

const ummAlQura = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
  timeZone: 'UTC',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});
// A Node built without the full ICU data answers in another calendar, without an error
if (ummAlQura.resolvedOptions().calendar !== 'islamic-umalqura')
  console.warn('calendar: no Umm al-Qura calendar in this Node, Muslim holidays may be a day off');
const estimates = new Map();
/** The day a Muslim holiday is expected on: its hijri date in Umm al-Qura. */
function estimatedHoliday(key, year) {
  const id = `${key}:${year}`;
  if (!estimates.has(id)) {
    const { m, d } = MUSLIM[key];
    const near = computedStart(monthIndex(year, m)) + d - 1;
    const is = (day) => {
      const p = Object.fromEntries(ummAlQura.formatToParts(day * DAY_MS).map((x) => [x.type, x.value]));
      return Number(p.year) === year && Number(p.month) === m && Number(p.day) === d;
    };
    // The two calendars are never more than a couple of days apart
    estimates.set(id, [0, -1, 1, -2, 2, -3, 3].map((n) => near + n).find(is) ?? near);
  }
  return estimates.get(id);
}

/** Every holiday in [from, to]; `announced` = Map «key:hijriYear» -> { day, by, at } */
function holidaysBetween(announced, from, to) {
  const out = [];
  const add = (day, h) => {
    if (day >= from && day <= to) out.push({ day, ...h });
  };
  const withMonday = (day, h, monday) => {
    add(day, h);
    if (monday && weekday(day) === 0) add(day + 1, { ...h, after: true });
  };
  const years = [Number(isoOf(from).slice(0, 4)), Number(isoOf(to).slice(0, 4))];
  for (let y = years[0]; y <= years[1]; y++) {
    for (const { key, md, monday } of FIXED) withMonday(dayOf(`${y}-${md}`), { key }, monday);
    for (const { key, days } of FROM_EASTER) add(easter(y) + days, { key });
  }
  const firstYear = yearMonth(monthsBetween(computedStart, from, from)[0]).year - 1;
  for (const [key, { monday }] of Object.entries(MUSLIM))
    for (let year = firstYear; year <= firstYear + 3; year++) {
      const said = announced.get(`${key}:${year}`);
      const estimate = estimatedHoliday(key, year);
      withMonday(
        said?.day ?? estimate,
        { key, hijri_year: year, estimate, estimated: !said, set_by: said?.by ?? null },
        monday
      );
    }
  return out.sort((a, b) => a.day - b.day);
}

/** The فوج's events in [from, to]. A 30th that a 29-day month does not have is skipped that year. */
function eventsBetween(start, from, to) {
  const out = [];
  for (const i of monthsBetween(start, from, to)) {
    const first = start(i);
    const last = start(i + 1) - 1;
    const { month } = yearMonth(i);
    for (const e of EVENTS) {
      if (e.m !== month) continue;
      const day = e.id === QUDS_DAY ? last - ((weekday(last) - 5 + 7) % 7) : first + e.d - 1;
      if (day > last || day < from || day > to) continue;
      out.push({ day, id: e.id, title: e.t, title_fr: e.fr ?? null, body: e.b ?? null, main: !!e.fr });
    }
  }
  return out.sort((a, b) => a.day - b.day || b.main - a.main || a.id - b.id);
}

function setupCalendar(app, { db, requireAdmin, auditEvent }) {
  const readSettings = db.prepare(
    "SELECT key, value, updated_at, updated_by FROM app_settings WHERE key GLOB 'hijri_start:*' OR key GLOB 'holiday_date:*'"
  );
  const readSetting = db.prepare('SELECT value FROM app_settings WHERE key = ?');
  const writeSetting = db.prepare(
    `INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES (?, ?, datetime('now'), ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`
  );
  const dropSetting = db.prepare('DELETE FROM app_settings WHERE key = ?');

  function load() {
    const set = new Map(); // monthIndex -> day
    const by = new Map(); // monthIndex -> who set it
    const announced = new Map();
    for (const r of readSettings.all()) {
      const day = dayOf(r.value);
      if (day === null) continue;
      const m = /^hijri_start:(\d+)-(\d+)$/.exec(r.key);
      if (m) {
        const i = monthIndex(Number(m[1]), Number(m[2]));
        set.set(i, day);
        by.set(i, r.updated_by);
      } else announced.set(r.key.slice('holiday_date:'.length), { day, by: r.updated_by });
    }
    return { set, by, announced };
  }

  // null removes what was set: back to the computed date
  function save(req, key, day) {
    const before = readSetting.get(key)?.value ?? null;
    const value = day === null ? null : isoOf(day);
    if (value === before) return;
    if (value === null) dropSetting.run(key);
    else writeSetting.run(key, value, req.user.display_name || req.user.username);
    auditEvent(req, 'update', 'app_setting', key, { value: before }, { value });
  }

  const around = (day, ok = () => true) =>
    Array.from({ length: 2 * MAX_SHIFT + 1 }, (_, n) => day - MAX_SHIFT + n).map((d) => ({ date: isoOf(d), ok: ok(d) }));

  // Open to every account: nothing here belongs to a قسم or to a person
  app.get('/api/calendar', (req, res) => {
    const [from, to] = [dayOf(req.query.from), dayOf(req.query.to)];
    if (from === null || to === null || to < from || to - from > MAX_RANGE)
      return res.status(400).json({ error: 'invalid_range' });
    const { set, by, announced } = load();
    const start = monthStarts(set);
    const today = Math.floor(Date.now() / DAY_MS); // Abidjan is on UTC
    const [current] = monthsBetween(start, today, today);
    res.json({
      today: { ...yearMonth(current), day: today - start(current) + 1 },
      months: monthsBetween(start, from, to).map((i) => ({
        ...yearMonth(i),
        start: isoOf(start(i)),
        length: start(i + 1) - start(i),
        computed: isoOf(computedStart(i)),
        confirmed: set.has(i),
        set_by: by.get(i) ?? null,
        options: around(computedStart(i), (d) => startFits(set, i, d)).map((o) => {
          // A month nobody set may have to move with this one, to last 29 or 30 days: say so first
          const before = o.ok && monthStarts(new Map(set).set(i, dayOf(o.date)))(i - 1);
          return o.ok && before !== start(i - 1) ? { ...o, moves_previous: isoOf(before) } : o;
        }),
      })),
      holidays: holidaysBetween(announced, from, to).map(({ day, estimate, ...h }) => ({
        date: isoOf(day),
        ...h,
        // The day after follows its feast: only the feast itself can be moved
        ...(estimate !== undefined && !h.after && { computed: isoOf(estimate), options: around(estimate) }),
      })),
      events: eventsBetween(start, from, to).map(({ day, ...e }) => ({ date: isoOf(day), ...e })),
    });
  });

  // The day a hijri month began: { date: 'YYYY-MM-DD' }, or null for the computed one
  app.put('/api/calendar/months/:year/:month', requireAdmin, (req, res) => {
    const [year, month] = [Number(req.params.year), Number(req.params.month)];
    if (!Number.isInteger(year) || year < 1400 || year > 1600 || !Number.isInteger(month) || month < 1 || month > 12)
      return res.status(400).json({ error: 'invalid_month' });
    const i = monthIndex(year, month);
    const { date } = req.body || {};
    const day = date === null ? null : dayOf(date);
    if (date !== null && day === null) return res.status(400).json({ error: 'invalid_date' });
    if (day !== null && !startFits(load().set, i, day)) return res.status(400).json({ error: 'month_does_not_fit' });
    save(req, `hijri_start:${year}-${String(month).padStart(2, '0')}`, day);
    res.status(204).end();
  });

  // The date the government announced for a Muslim holiday, or null for the estimate
  app.put('/api/calendar/holidays/:key/:year', requireAdmin, (req, res) => {
    const { key } = req.params;
    const year = Number(req.params.year);
    if (!Object.hasOwn(MUSLIM, key) || !Number.isInteger(year) || year < 1400 || year > 1600)
      return res.status(400).json({ error: 'invalid_holiday' });
    const { date } = req.body || {};
    const day = date === null ? null : dayOf(date);
    if (date !== null && (day === null || Math.abs(day - estimatedHoliday(key, year)) > MAX_SHIFT))
      return res.status(400).json({ error: 'invalid_date' });
    save(req, `holiday_date:${key}:${year}`, day);
    res.status(204).end();
  });
}

module.exports = {
  setupCalendar,
  // for the checks
  computedStart, monthStarts, startFits, monthsBetween, monthIndex, yearMonth, holidaysBetween, eventsBetween,
  estimatedHoliday, easter, dayOf, isoOf, weekday,
};
