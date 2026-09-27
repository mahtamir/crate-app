// Recent search terms, per-browser (localStorage, no account) - lets someone reopen the search
// bar and tap back into something they searched before instead of retyping it.
import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'crate.searchHistory.v1';
const MAX_ENTRIES = 8;

function load(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    // Corrupt data or storage unavailable (e.g. private browsing) - start fresh rather than crash
    return [];
  }
}

let history = load();
const listeners = new Set<() => void>();

function commit() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
  } catch {
    // Storage full or unavailable - history still works for this tab, just won't persist
  }
  listeners.forEach((l) => l());
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) {
      history = load();
      listeners.forEach((l) => l());
    }
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Records a search, moving it to the front if it's already there rather than duplicating it. */
export function addSearch(query: string): void {
  const trimmed = query.trim();
  if (!trimmed) return;
  const withoutDupe = history.filter((h) => h.toLowerCase() !== trimmed.toLowerCase());
  history = [trimmed, ...withoutDupe].slice(0, MAX_ENTRIES);
  commit();
}

export function removeSearch(query: string): void {
  history = history.filter((h) => h !== query);
  commit();
}

export function useSearchHistory(): string[] {
  return useSyncExternalStore(subscribe, () => history);
}
