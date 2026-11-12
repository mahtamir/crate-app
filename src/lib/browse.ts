// The label and artist pages that are open, as a stack: a label page can open an artist page, which can open another label
// page, and so on. A tiny store so a tap on a label or artist name anywhere (a card, the Your Search box, the full-screen
// view, another page) can open a page without passing a function through every component in between. Back and the close
// button take the top one off, one at a time.
import { useSyncExternalStore } from 'react';

export type Sheet =
  | { kind: 'label'; name: string }
  | { kind: 'artist'; name: string; artistId?: number; trackId?: string };

let stack: readonly Sheet[] = [];
const listeners = new Set<() => void>();

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function set(next: readonly Sheet[]): void {
  stack = next;
  listeners.forEach((fn) => fn());
}

function same(a: Sheet, b: Sheet): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'label' && b.kind === 'label') return a.name === b.name;
  if (a.kind === 'artist' && b.kind === 'artist') {
    return a.artistId !== undefined && b.artistId !== undefined ? a.artistId === b.artistId : a.trackId !== undefined && a.trackId === b.trackId;
  }
  return false;
}

function push(sheet: Sheet): void {
  const top = stack[stack.length - 1];
  if (top && same(top, sheet)) return;
  set([...stack, sheet]);
}

export function openLabelPage(name: string): void {
  const n = name.trim();
  if (n) push({ kind: 'label', name: n });
}

/** Open an artist's page by their Deezer artist id (what a label page has) or from one of their tracks (what a card has). */
export function openArtistPage(a: { name: string; artistId?: number | null; trackId?: string }): void {
  if (a.artistId == null && !a.trackId) return;
  push({ kind: 'artist', name: a.name, ...(a.artistId != null ? { artistId: a.artistId } : {}), ...(a.trackId ? { trackId: a.trackId } : {}) });
}

export function closeTopSheet(): void {
  if (stack.length > 0) set(stack.slice(0, -1));
}

export function closeAllSheets(): void {
  if (stack.length > 0) set([]);
}

/** Every page that is open, bottom first. Empty when none. */
export function useSheetStack(): readonly Sheet[] {
  return useSyncExternalStore(subscribe, () => stack, () => stack);
}
