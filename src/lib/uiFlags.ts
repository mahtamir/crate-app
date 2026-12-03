// Settings the server hands the app when it starts. Kept as a tiny store so any component can read them
// without props being passed down. Everything defaults to what the app always did, so a failed or slow
// request changes nothing.
import { useSyncExternalStore } from 'react';
import axios from 'axios';

let hideScores = false;
let labelPages = false;
let artistPages = false;
let newHome = false;
let playlists = false;
let comfort = false;
const listeners = new Set<() => void>();

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setHideScores(value: boolean): void {
  if (hideScores === value) return;
  hideScores = value;
  listeners.forEach((fn) => fn());
}

export function setLabelPages(value: boolean): void {
  if (labelPages === value) return;
  labelPages = value;
  listeners.forEach((fn) => fn());
}

export function setArtistPages(value: boolean): void {
  if (artistPages === value) return;
  artistPages = value;
  listeners.forEach((fn) => fn());
}

export function setNewHome(value: boolean): void {
  if (newHome === value) return;
  newHome = value;
  listeners.forEach((fn) => fn());
}

export function setPlaylists(value: boolean): void {
  if (playlists === value) return;
  playlists = value;
  listeners.forEach((fn) => fn());
}

/** Same answer as usePlaylistsOn, for code that is not a component. */
export function playlistsEnabled(): boolean {
  return playlists;
}

/** True when Saved has playlists (the server was started with CRATE_PLAYLISTS=1). Off, Saved is the plain list it always was. */
export function usePlaylistsOn(): boolean {
  return useSyncExternalStore(subscribe, () => playlists, () => false);
}

const COMFORT_KEY = 'crate.comfort.v1';

// The server's answer arrives after the first paint, so the last answer is remembered here and applied at once: otherwise every open would
// flash the old sizes and then jump. The server's answer still decides, every time (see loadUiFlags).
try {
  if (typeof document !== 'undefined' && localStorage.getItem(COMFORT_KEY) === '1') {
    comfort = true;
    document.documentElement.classList.add('comfort');
  }
} catch { /* storage unavailable: the class is applied when the server answers */ }

export function setComfort(value: boolean): void {
  try { localStorage.setItem(COMFORT_KEY, value ? '1' : '0'); } catch { /* not remembered, only a flash on the next open */ }
  // The "comfort" class on the page is what switches every comfort: size on (see index.css)
  try { document.documentElement.classList.toggle('comfort', value); } catch { /* no page to mark */ }
  if (comfort === value) return;
  comfort = value;
  listeners.forEach((fn) => fn());
}

/** True when the bigger-text, bigger-tap-target look is on (the server was started with CRATE_COMFORT=1). */
export function useComfort(): boolean {
  return useSyncExternalStore(subscribe, () => comfort, () => false);
}

/** True when artist names are tappable and open the artist page (the server was started with CRATE_ARTIST_PAGES=1). */
export function useArtistPages(): boolean {
  return useSyncExternalStore(subscribe, () => artistPages, () => false);
}

/** True when label names are tappable and open the label page (the server was started with CRATE_LABEL_PAGES=1). */
export function useLabelPages(): boolean {
  return useSyncExternalStore(subscribe, () => labelPages, () => false);
}

/** True when the match score should not be shown (the server was started with CRATE_HIDE_SCORES=1). */
export function useHideScores(): boolean {
  return useSyncExternalStore(subscribe, () => hideScores, () => false);
}

/** True when the redesigned home screen (center search, Surprise Me, doors) is on - the server was started with CRATE_NEW_HOME=1. */
export function useNewHome(): boolean {
  return useSyncExternalStore(subscribe, () => newHome, () => false);
}

/** Read once at start. Any failure leaves the scores showing. */
export async function loadUiFlags(): Promise<void> {
  try {
    const res = await axios.get('/api/ui-config');
    setHideScores(res.data?.hideScores === true);
    setLabelPages(res.data?.labelPages === true);
    setArtistPages(res.data?.artistPages === true);
    setNewHome(res.data?.newHome === true);
    setPlaylists(res.data?.playlists === true);
    setComfort(res.data?.comfort === true);
  } catch {
    // Keep the default: show everything.
  }
}
