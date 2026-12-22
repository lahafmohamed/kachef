import { createElement, useEffect, useRef, useState } from 'react';

/**
 * The phone's own «back» (button or edge swipe) closes what is open on top — a sheet, a
 * menu — instead of leaving the page with a half-typed form on it.
 *
 * Through CloseWatcher, not an extra history entry: the router's history is left alone,
 * so nothing has to be undone when a form saves and navigates. Android's Chrome has it;
 * elsewhere «back» does what it always did. Touch screens only: on a keyboard, Escape is
 * already handled by each overlay, and would otherwise be answered twice.
 */
export function useBackDismiss(active, onRequest) {
  const request = useRef(onRequest);
  request.current = onRequest;
  useEffect(() => {
    if (!active || typeof window.CloseWatcher !== 'function' || !window.matchMedia('(pointer: coarse)').matches)
      return undefined;
    layers.push(request);
    listen();
    return () => {
      layers.splice(layers.indexOf(request), 1);
      if (layers.length) return;
      watcher?.destroy();
      watcher = null;
    };
  }, [active]);
}

// What is open, the top one last. One watcher serves them all: with one each, a form
// listening again after asking «abandonner ?» would have come before its own question.
const layers = [];
let watcher = null;
function listen() {
  if (watcher || !layers.length) return;
  watcher = new window.CloseWatcher();
  watcher.onclose = () => {
    // A watcher answers once; the next «back» needs a new one
    watcher = null;
    listen();
    layers[layers.length - 1]?.current?.();
  };
}

/**
 * The same for a Radix layer (popover, select), dropped inside its content: Radix keeps
 * the open state to itself but closes on Escape. A closed Select also renders its content
 * once, off the page, to read its options — hence the check that the mark is in the page.
 */
export function BackDismiss() {
  const mark = useRef(null);
  const [shown, setShown] = useState(false);
  useEffect(() => setShown(!!mark.current?.isConnected), []);
  useBackDismiss(shown, () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  });
  return createElement('span', { ref: mark, hidden: true });
}
