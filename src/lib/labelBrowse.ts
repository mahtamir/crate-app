// What the Label Hunting list does with the answer of /api/labels (CRATE_LABEL_BROWSER=1): search, one style filter, sort. Pure, so it can be tested.
export interface BrowseLabel { label: string; tracks: number; artists: number; styles: string[]; country: string | null }
export interface StyleChip { style: string; n: number }
export interface BrowsePayload { browser: true; labels: BrowseLabel[]; styleChips: StyleChip[]; styled: number; total: number }
export type BrowseSort = 'artists' | 'az';
export interface BrowseFilters { query: string; style: string | null; styledOnly: boolean; sort: BrowseSort }

/**
 * Case, accents and punctuation ignored, the way names are compared everywhere in Crate (the same rule as engine/normalize.ts). Letters that are
 * not an accented a-z but their own letter (ø, æ, œ, ß, ł, đ, ð, þ, ı) are spelled out first, so "rodhad" finds "Rødhåd".
 */
const SPECIAL: Record<string, string> = { 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss', 'ł': 'l', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ı': 'i' };
export const norm = (s: string): string => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[øæœßłđðþı]/g, (c) => SPECIAL[c] ?? c).replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * A search matches a label's NAME or any of its STYLES ("dub techno" finds the labels that play it). While a search is typed it covers every
 * label, styled or not (someone looking for a label by name must find it); "only labels with a style" applies to the browsing list only.
 * A chosen style narrows whatever is left. Sort is stable: ties keep the server's order (most artists, then most tracks, then name).
 */
export function filterLabels(labels: BrowseLabel[], f: BrowseFilters): BrowseLabel[] {
  const q = norm(f.query);
  let out = labels;
  if (q) out = out.filter((l) => norm(l.label).includes(q) || l.styles.some((s) => norm(s).includes(q)));
  else if (f.styledOnly) out = out.filter((l) => l.styles.length > 0);
  if (f.style) { const st = f.style; out = out.filter((l) => l.styles.includes(st)); }
  if (f.sort === 'az') out = [...out].sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
  return out;
}
