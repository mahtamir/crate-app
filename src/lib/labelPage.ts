// Which label's page is open, if any. A tiny store so a tap on a label name anywhere (a card, the Your Search box, the
// full-screen view) can open the page without passing a function through every component in between.
import { useSyncExternalStore } from 'react';

let open: string | null = null;
const listeners = new Set<() => void>();

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function openLabelPage(name: string): void {
  const n = name.trim();
  if (!n || open === n) return;
  open = n;
  listeners.forEach((fn) => fn());
}

export function closeLabelPage(): void {
  if (open === null) return;
  open = null;
  listeners.forEach((fn) => fn());
}

/** The label whose page is open, or null. */
export function useOpenLabel(): string | null {
  return useSyncExternalStore(subscribe, () => open, () => null);
}
