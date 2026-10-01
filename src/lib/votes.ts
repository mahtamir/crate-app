// "Not related" marks, kept on this device so a card still shows as marked after a reload.
//
// Only dislikes live here. A like IS a save - one action, so the thumbs-up and the Saved list can
// never disagree - which means the Saved collection is already its record. A dislike has no such
// home, because it deliberately hides nothing and removes nothing: it is a signal to the person
// running Crate, and a mark on the card so the tester can see what they said.
//
// A mark belongs to a pair - this track as a match for that search - because the same track can be
// right for one seed and wrong for another.
import { useSyncExternalStore } from 'react';
import { pushDislike } from './savedPush';

const KEY = 'crate.votes.v1';

function load(): Set<string> {
  try {
    const raw = localStorage.getItem(KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

let downs = load();
const listeners = new Set<() => void>();

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function voteKey(query: string, trackId: string): string {
  return `${query.trim().toLowerCase()}|${trackId}`;
}

function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...downs]));
  } catch {
    // Storage unavailable - the mark just won't survive a reload, harmless
  }
  listeners.forEach((fn) => fn());
}

export function setDisliked(key: string, on: boolean): void {
  if (on) downs.add(key);
  else downs.delete(key);
  persist();
  // Mirror to the server so the marks follow the tester's login, like the Saved list
  pushDislike(key, on);
}

export function getDislikes(): string[] {
  return [...downs];
}

/** Replaces the marks with the server's copy (login sync) - no server write, nothing the tester just did. */
export function replaceDislikes(keys: string[]): void {
  downs = new Set(keys);
  persist();
}

/** Wipes the marks on this browser, for when a different person signs in on it. */
export function clearAllVotes(): void {
  downs = new Set();
  persist();
}

export function useIsDisliked(key: string): boolean {
  return useSyncExternalStore(subscribe, () => downs.has(key));
}
