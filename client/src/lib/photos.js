import { useEffect, useRef, useState } from 'react';
import { api } from '../api';

// A list names its photos by address (/api/photos/…, see server/photos.js) instead of
// carrying them: each one is fetched when its row comes on screen. The address needs the
// session token, which an <img> cannot send — hence the fetch and the object URL.
const isAddress = (photo) => typeof photo === 'string' && photo.startsWith('/api/photos/');

// Kept for the life of the tab: ~11 Ko a face, and the same faces come back on every page.
// The address changes with the picture, so what is kept is never an old one.
const loaded = new Map(); // address -> object URL
const loading = new Map(); // address -> Promise<object URL>

// Three at a time, leaving connections free for the pages' own data; the last asked goes
// first — after a fast scroll, that is the row being looked at
const PARALLEL = 3;
let running = 0;
const waiting = [];
function next() {
  while (running < PARALLEL && waiting.length) {
    const { address, resolve, reject } = waiting.pop();
    running += 1;
    api
      .photo(address)
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        loaded.set(address, url);
        resolve(url);
      })
      .catch(reject)
      .finally(() => {
        running -= 1;
        loading.delete(address);
        next();
      });
  }
}

function load(address) {
  // Another row may have brought it since this one was drawn
  if (loaded.has(address)) return Promise.resolve(loaded.get(address));
  if (!loading.has(address)) {
    loading.set(
      address,
      new Promise((resolve, reject) => {
        waiting.push({ address, resolve, reject });
      })
    );
    next();
  }
  return loading.get(address);
}

/**
 * What to put in an <img> for `photo`: { src, ref, pending }. `ref` goes on the stand-in shown
 * while there is no src: the photo is asked for when it nears the screen, or at once with
 * `eager` (a sheet about to be printed). A photo that fails leaves the stand-in in place.
 */
export function usePhoto(photo, { eager = false } = {}) {
  const ref = useRef(null);
  const [result, setResult] = useState(null); // { photo, src } — src null: it failed
  const address = isAddress(photo);
  const known = address ? loaded.get(photo) : photo || null;
  // `result &&`: someone whose photo is not even in the answer (undefined) would otherwise
  // match a result that does not exist yet
  const done = !!result && result.photo === photo;

  useEffect(() => {
    if (!address || loaded.has(photo)) return undefined;
    let alive = true;
    const start = () =>
      load(photo).then(
        (src) => alive && setResult({ photo, src }),
        () => alive && setResult({ photo, src: null })
      );
    if (eager || !ref.current) {
      start();
      return () => {
        alive = false;
      };
    }
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        seen.disconnect();
        start();
      },
      { rootMargin: '200px' }
    );
    seen.observe(ref.current);
    return () => {
      alive = false;
      seen.disconnect();
    };
  }, [photo, address, eager]);

  return { ref, src: known || (done ? result.src : null), pending: address && !known && !done };
}
