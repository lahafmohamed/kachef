// ---------- Photos des عناصر et des قادة ----------
// A photo is a data URL of ~15 Ko in its row. Sent inside every list, they made the members
// page 3.5 Mo and a فرقة's séances 7 Mo, on phones in 3G. So a list only names the photo —
// photoSQL() gives «ph:m:12» in place of the column — and the answer turns that name into
// an address of its own, which the browser fetches when the face is on screen, and keeps:
//
//   /api/photos/m/12?v=<contents>&k=<signature>
//
// Still behind the session token, like every /api route. The signature is bound to the
// account the list was sent to: it only opens photos this account was shown, so whatever
// scoping a page applies (فرقة, قسم, camp…) holds here without being written twice.
// `v` changes with the picture, so a cached copy is never an old face.

const crypto = require('crypto');
const { db } = require('./db');

const TABLES = { m: 'members', l: 'leaders' };
const CACHE_S = 7 * 24 * 3600;

/** The photo column of a list: its name if there is one, never the picture itself. */
const photoSQL = (kind, alias = TABLES[kind]) =>
  `CASE WHEN ${alias}.photo IS NOT NULL THEN 'ph:${kind}:' || ${alias}.id END`;

/** `alias.*`, the photo replaced by its name. */
const columnsSQL = (kind, alias) =>
  db
    .prepare(`PRAGMA table_info(${TABLES[kind]})`)
    .all()
    .map(({ name }) => (name === 'photo' ? `${photoSQL(kind, alias)} AS photo` : `${alias}.${name}`))
    .join(', ');

/** A row read whole (SELECT *), as it may leave: the photo by its name. */
const namePhoto = (kind, row) => (row?.photo ? { ...row, photo: `ph:${kind}:${row.id}` } : row);

let signingKey = null; // set by setupPhotos
const sign = (userId, kind, id) =>
  crypto.createHmac('sha256', signingKey).update(`${userId}:${kind}:${id}`).digest('base64url').slice(0, 22);

// What each photo is right now: its version, or the link itself for one kept as https://…,
// or null. Worked out once, forgotten as soon as the row's photo is written — by triggers of
// this connection only (TEMP: nothing is added to the base), so no write can be missed.
const versions = new Map(); // 'm:12' -> { v } | { link } | null
function watchPhotos() {
  db.function('photo_changed', (kind, id) => {
    versions.delete(`${kind}:${id}`);
    return null;
  });
  for (const [kind, table] of Object.entries(TABLES))
    for (const [event, row] of [['INSERT', 'NEW'], ['UPDATE OF photo', 'NEW'], ['DELETE', 'OLD']])
      db.exec(
        `CREATE TEMP TRIGGER photo_${kind}_${event.slice(0, 6).toLowerCase()} AFTER ${event} ON main.${table}
         BEGIN SELECT photo_changed('${kind}', ${row}.id); END`
      );
}

const storedPhoto = (kind, id) => db.prepare(`SELECT photo FROM ${TABLES[kind]} WHERE id = ?`).get(id)?.photo;
const versionOf = (photo) => crypto.createHash('sha1').update(photo).digest('base64url').slice(0, 10);

function current(kind, id) {
  const key = `${kind}:${id}`;
  let p = versions.get(key);
  if (p === undefined) {
    const photo = storedPhoto(kind, id);
    p = !photo ? null : /^https?:/i.test(photo) ? { link: photo } : { v: versionOf(photo) };
    versions.set(key, p);
  }
  return p;
}

function addressFor(userId, kind, id) {
  const p = current(kind, id);
  if (!p) return null;
  return p.link || `/api/photos/${kind}/${id}?v=${p.v}&k=${sign(userId, kind, id)}`;
}

/**
 * What a form sent back as `photo`. An unchanged photo comes back as its address: it stands
 * for the picture already stored. Anything else is left for validPhoto to judge.
 */
function photoFromBody(value, kind, row) {
  const m = typeof value === 'string' && /^\/api\/photos\/([ml])\/(\d+)\?/.exec(value);
  return m && m[1] === kind && Number(m[2]) === row.id ? row.photo : value;
}

/** Every JSON answer after this point names its photos by address. */
function photoAddresses(req, res, next) {
  // A quote inside a text is escaped (\"): this only ever matches a real `photo` key
  res.json = (body) => {
    const text = JSON.stringify(body)?.replace(/"photo":"ph:([ml]):(\d+)"/g, (_, kind, id) =>
      `"photo":${JSON.stringify(addressFor(req.user.id, kind, Number(id)))}`
    );
    if (!res.get('Content-Type')) res.set('Content-Type', 'application/json');
    return res.send(text);
  };
  next();
}

/** After migrate(): needs app_settings, and the tables in their final shape. */
function setupPhotos(app) {
  // Made once and kept with the data, so a restart does not void the addresses that open
  // pages hold and browsers have cached
  db.prepare("INSERT OR IGNORE INTO app_settings (key, value) VALUES ('photo_key', ?)").run(
    crypto.randomBytes(32).toString('hex')
  );
  signingKey = Buffer.from(db.prepare("SELECT value FROM app_settings WHERE key = 'photo_key'").get().value, 'hex');
  watchPhotos();

  app.get('/api/photos/:kind(m|l)/:id(\\d+)', (req, res) => {
    const { kind } = req.params;
    const id = Number(req.params.id);
    const want = Buffer.from(sign(req.user.id, kind, id));
    const got = Buffer.from(String(req.query.k || ''));
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want))
      return res.status(403).json({ error: 'forbidden' });
    const photo = storedPhoto(kind, id);
    const m = /^data:(image\/(?:png|jpeg|webp));base64,/i.exec(photo || '');
    if (!m) return res.status(404).json({ error: 'not found' });
    const v = versionOf(photo);
    // The address of an older picture still shows the current one, but is not kept
    res.set('Cache-Control', req.query.v === v ? `private, max-age=${CACHE_S}, immutable` : 'no-store');
    res.set('ETag', `"${v}"`);
    res.type(m[1].toLowerCase()).send(Buffer.from(photo.slice(m[0].length), 'base64'));
  });
}

module.exports = { setupPhotos, photoAddresses, photoSQL, columnsSQL, namePhoto, photoFromBody };
