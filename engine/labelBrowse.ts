// The Label Hunting list: every label in Crate with what a digger needs to tell them apart - their styles, home country and how many artists Crate
// holds on them. CRATE_LABEL_BROWSER=1 only (default off: then /api/labels answers exactly as before).
//
// Styles and country come from the label_style table (engine/labelstyle.ts, Discogs' monthly dump). They are shown only for a label whose match was
// STRONG (two or more shared artists, or one artist on 3+ releases); a weak match is left out unless CRATE_LABEL_STYLE_WEAK=1, because a wrong
// confident style is worse than none. The country follows the same rule (a doubtful match would give a doubtful country too).
// A label with nothing known is still listed, without tags: it can be found by name.

export interface BrowseInput {
  label: string; tracks: number; artists: number;
  style: { styles: [string, number][]; confidence: "strong" | "weak" | null; country: string | null } | null;
}
export interface BrowseLabel { label: string; tracks: number; artists: number; styles: string[]; country: string | null }
export interface StyleChip { style: string; n: number }
export interface BrowsePayload {
  /** Tells the app this is the new list (the old answer has no such field). */
  browser: true;
  labels: BrowseLabel[];
  styleChips: StyleChip[];
  /** How many labels have at least one style shown. */
  styled: number;
  total: number;
}

export const MAX_STYLES_SHOWN = 3;
/** A style gets a filter chip only when at least this many labels show it, and at most this many chips are offered. */
export const MIN_CHIP_LABELS = 5;
export const MAX_CHIPS = 30;

/**
 * THE rule for showing what label_style knows, used by the Label Hunting list AND the label page so they can never disagree: styles and country
 * are shown only for a STRONG match (or a weak one when includeWeak). Anything else shows nothing.
 */
export function styleForDisplay(style: BrowseInput["style"], includeWeak: boolean): { styles: string[]; country: string | null } {
  const ok = !!style && (style.confidence === "strong" || (includeWeak && style.confidence === "weak"));
  if (!ok) return { styles: [], country: null };
  return { styles: [...new Set(style!.styles.map(([s]) => s).filter(Boolean))].slice(0, MAX_STYLES_SHOWN), country: style!.country };
}

export function buildBrowse(inputs: BrowseInput[], opts: { includeWeak: boolean }): BrowsePayload {
  const chipCount = new Map<string, number>();
  let styled = 0;
  const labels: BrowseLabel[] = inputs.map((i) => {
    const { styles, country } = styleForDisplay(i.style, opts.includeWeak);
    if (styles.length > 0) { styled++; for (const s of styles) chipCount.set(s, (chipCount.get(s) ?? 0) + 1); }
    return { label: i.label, tracks: i.tracks, artists: i.artists, styles, country };
  });
  labels.sort((a, b) => b.artists - a.artists || b.tracks - a.tracks || a.label.localeCompare(b.label));
  const styleChips = [...chipCount.entries()].filter(([, n]) => n >= MIN_CHIP_LABELS)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, MAX_CHIPS).map(([style, n]) => ({ style, n }));
  return { browser: true, labels, styleChips, styled, total: labels.length };
}

/** Building the list reads every playable track, so the answer is kept for a few minutes. The clock is passed in so a test can move time. */
export const BROWSE_TTL_MS = 10 * 60 * 1000;
let kept: { at: number; weak: boolean; value: BrowsePayload } | null = null;
export function getBrowsePayload(read: () => BrowseInput[], opts: { includeWeak: boolean }, now: () => number = Date.now): BrowsePayload {
  if (kept && kept.weak === opts.includeWeak && now() - kept.at < BROWSE_TTL_MS) return kept.value;
  const value = buildBrowse(read(), opts);
  kept = { at: now(), weak: opts.includeWeak, value };
  return value;
}
export function clearBrowseCache(): void { kept = null; }
