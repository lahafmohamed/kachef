import i18n from './i18n';

const BASE = '/api';

const TOKEN_KEY = 'auth.token';

// sessionStorage, not localStorage: the session dies with the tab, so a shared or
// stolen machine cannot walk back into an account that was left open yesterday.
export const getToken = () => sessionStorage.getItem(TOKEN_KEY);
export const setToken = (t) => sessionStorage.setItem(TOKEN_KEY, t);
// «Voir en tant que»: while an admin looks at an account, his own token and account are kept
// aside here, and swapped back when he leaves the view. Dropping the session drops both.
const ADMIN_TOKEN_KEY = 'auth.adminToken';
const ADMIN_USER_KEY = 'auth.adminUser';
export const clearToken = () => {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  sessionStorage.removeItem(ADMIN_USER_KEY);
};
export const isViewingAs = () => !!sessionStorage.getItem(ADMIN_TOKEN_KEY);

/** Switch to the token of a «voir en tant que» session, keeping the admin's own for the way back. */
export function startViewingAs(token, adminUser) {
  sessionStorage.setItem(ADMIN_TOKEN_KEY, getToken());
  sessionStorage.setItem(ADMIN_USER_KEY, JSON.stringify(adminUser));
  setToken(token);
}

/**
 * Back to the admin's own token. Returns his cached account, or null if nothing was kept aside.
 * The viewed session is revoked on the way out — with a bare fetch, not `api`: a 401 on it
 * (already expired) must not read as the admin's own session ending.
 */
export function stopViewingAs() {
  const token = sessionStorage.getItem(ADMIN_TOKEN_KEY);
  const viewed = getToken();
  if (token && viewed) {
    fetch(`${BASE}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${viewed}` },
      keepalive: true, // the page is about to reload
    }).catch(() => {});
  }
  const user = sessionStorage.getItem(ADMIN_USER_KEY);
  sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  sessionStorage.removeItem(ADMIN_USER_KEY);
  if (!token) return null;
  setToken(token);
  try {
    return JSON.parse(user);
  } catch {
    return null;
  }
}

// الأقسام: 'M' الفتيان، 'F' الفتيات، 'FR' الفرنكوفون الفتيان، 'FRF' الفرنكوفونيات (see section.jsx). Twin of SECTION_DEFS
// in server/db.js — a new قسم is one line in each, plus its names in the locales
// (section.<code>, section.name<code>). gender: who its عناصر are (null = mixed), and
// whether its titles take the feminine (قائدة).
export const SECTION_DEFS = [
  { code: 'M', gender: 'M' },
  { code: 'F', gender: 'F' },
  { code: 'FR', gender: 'M', leadersFrom: 'M' },
  { code: 'FRF', gender: 'F' },
];
export const SECTIONS = SECTION_DEFS.map((s) => s.code);
export const sectionGender = (code) => SECTION_DEFS.find((s) => s.code === code)?.gender ?? null;
export const isFeminine = (code) => sectionGender(code) === 'F';
// leadersFrom: a قسم led by another قسم's قادة (الفرنكوفون الفتيان ← الفتيان). Twin of
// leaderSections() in server/db.js.
export const leaderFits = (leader, code) => {
  const def = SECTION_DEFS.find((s) => s.code === code);
  return !!leader && !!def && (leader.section === def.code || leader.section === def.leadersFrom);
};
const VIEW_KEY = 'view.section';

/** The قسم picked in the switcher, or '' for both. Tab-scoped, like the session token. */
export function getViewSection() {
  try {
    const v = sessionStorage.getItem(VIEW_KEY);
    return SECTIONS.includes(v) ? v : '';
  } catch {
    return '';
  }
}

export function setViewSection(v) {
  try {
    if (SECTIONS.includes(v)) sessionStorage.setItem(VIEW_KEY, v);
    else sessionStorage.removeItem(VIEW_KEY);
  } catch {
    /* private mode — the pick just lasts until the next reload */
  }
}

/**
 * Token, plus the قسم the screen is narrowed to. `section` overrides the switcher
 * for one call — '' asks for both أقسام, which a form choosing between them needs
 * (the server ignores the header for an account locked into one قسم anyway).
 */
function authHeaders(section) {
  const token = getToken();
  const s = section === undefined ? getViewSection() : section;
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(s ? { 'X-Section': s } : {}),
  };
}

// Weak 3G: a request that hangs is cut after 20 s rather than spinning forever
const TIMEOUT_MS = 20000;

/** The error for a request that never got an answer (no network, or timed out). */
// The message is already translated: most screens show err.message as is
function networkError(cause) {
  const err = new Error(i18n.t('error.network'));
  err.network = true;
  err.cause = cause;
  return err;
}

/**
 * fetch, but a dropped connection or a timeout throws `networkError` — the screens
 * say «connexion perdue» instead of the browser's «Failed to fetch». `timeout`
 * 0 = none (uploads and PDF exports can legitimately take longer on 3G).
 */
async function send(url, init, timeout = TIMEOUT_MS) {
  const ctrl = timeout ? new AbortController() : null;
  const timer = ctrl && setTimeout(() => ctrl.abort(), timeout);
  try {
    return await fetch(url, ctrl ? { ...init, signal: ctrl.signal } : init);
  } catch (e) {
    throw networkError(e);
  } finally {
    clearTimeout(timer);
  }
}

async function request(path, { section, ...options } = {}) {
  // Only reads are cut: an aborted write may still land on the server, and a «retry»
  // would then pay a month or duplicate a camp twice
  const read = !options.method || options.method === 'GET';
  const res = await send(
    BASE + path,
    {
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(section),
      },
      ...options,
    },
    read ? TIMEOUT_MS : 0
  );
  if (!res.ok) throw await failure(res, path);
  if (res.status === 204) return null;
  // the body can still be cut mid-way on a dying connection
  try {
    return await res.json();
  } catch (e) {
    throw networkError(e);
  }
}

/** The error for a failed response — and the trip back to the login screen on a dead token. */
async function failure(res, path) {
  const body = await res.json().catch(() => ({}));
  // Expired or revoked token: bounce the whole app back to the login screen,
  // telling it whether the session simply timed out so it can say so.
  if (res.status === 401 && !path.startsWith('/auth/login')) {
    clearToken();
    window.dispatchEvent(
      new CustomEvent('auth:expired', { detail: { reason: body.error || 'unauthorized' } })
    );
  }
  const code = body.error || res.statusText;
  // Keep domain codes intact: forms use them to identify a field or a conflict.
  // Generic transport/access errors need useful copy wherever err.message is shown.
  const genericKey = res.status >= 500 ? 'error.requestFailed'
    : ['forbidden', 'admin_only', 'insufficient_permissions'].includes(code) ? 'error.forbidden'
    : code === 'read_only_view' ? 'error.readOnlyView'
    : ['not_found', 'not found'].includes(code) ? 'error.missing'
    : null;
  const err = new Error(genericKey ? i18n.t(genericKey) : code);
  err.code = code;
  err.status = res.status;
  // The rest of the payload rides along: a 409 names the record it collided with
  err.body = body;
  return err;
}

/** GET a file (PDF export) with the session token: { blob, filename }. */
async function download(path) {
  const res = await send(BASE + path, { headers: authHeaders() }, 0);
  if (!res.ok) throw await failure(res, path);
  const disposition = res.headers.get('Content-Disposition') || '';
  const m = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  return { blob: await res.blob(), filename: m ? decodeURIComponent(m[1]) : null };
}

/** One face, by the address a list gave it (lib/photos.js). After the page's own data. */
async function photo(address) {
  const res = await send(address, { headers: authHeaders(), priority: 'low' });
  if (!res.ok) throw await failure(res, address);
  try {
    return await res.blob();
  } catch (e) {
    throw networkError(e);
  }
}

/** POST raw bytes (a file upload), with extra headers; JSON back. */
async function upload(path, body, headers = {}) {
  const res = await send(
    BASE + path,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', ...authHeaders(), ...headers },
      body,
    },
    0
  );
  if (!res.ok) throw await failure(res, path);
  return res.json();
}

export const api = {
  get: (path, opts) => request(path, opts),
  post: (path, body) => request(path, { method: 'POST', body: JSON.stringify(body) }),
  put: (path, body) => request(path, { method: 'PUT', body: JSON.stringify(body) }),
  del: (path) => request(path, { method: 'DELETE' }),
  download,
  photo,
  upload,
};
