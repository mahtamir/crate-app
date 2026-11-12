// The follower filter, done on the server where it can see the whole ranked list.
//
// Until now the filter ran in the browser (DiggingRadar.tsx) on the 64 tracks already sent, so
// choosing "Underground" shortened the page instead of digging for more underground matches:
// underground tracks ranked 65-400 were never fetched. See handoff/SESSION-2026-10-19.md §7.
//
// Three rules, all from Mahta, 2026-10-19:
//  - Keep the ranking order exactly as findMatches gave it. The filter removes; it never re-sorts,
//    and in particular never promotes by popularity or "trending".
//  - Never pad. If only 14 tracks in the first FILTER_DEPTH ranks are real matches by artists of
//    that size, the page is 14 long. A shorter page of real matches beats a full page of weak ones.
//  - Only look as deep as FILTER_DEPTH. Below that the matches are weak whoever made them, and
//    reaching down for more underground artists would be padding by another name.
//
// Off unless CRATE_SERVER_FILTER is set (any value counts, as with the other switches), so nothing
// changes for anyone until it is turned on deliberately.
import type { ScoredMatch } from "./match";

export type FollowerTier = "any" | "underground" | "emerging" | "established";

/** How many ranks down the filter will reach. A tuning constant: set it from the live pool. */
export const FILTER_DEPTH = Number(process.env.CRATE_FILTER_DEPTH || 200);

/**
 * The artist-size bands, in ONE place on this side (src/lib/artistSize.ts holds the same two numbers for the browser; a test fails
 * if they ever differ). Under HIDDEN_GEM_BELOW fans = a hidden gem ("underground"); up to and including RISING_UP_TO = rising
 * ("emerging"); over it = established. Established was over 50,000 until 2026-11-12: Crate is a curated, underground library, so
 * that band held almost nobody. Lowered to 20,000 as a starting point, to be set from `how many artists sit in each band` on the
 * live library.
 */
export const HIDDEN_GEM_BELOW = 5000;
export const RISING_UP_TO = 20000;

export function inTier(fans: number | null, tier: FollowerTier): boolean {
  if (tier === "any") return true;
  // A track whose fan count is unknown is not assumed to be in any tier, so it only shows under
  // "any" - the same rule the browser filter has always applied.
  if (fans === null || typeof fans !== "number") return false;
  if (tier === "underground") return fans < HIDDEN_GEM_BELOW;
  if (tier === "emerging") return fans >= HIDDEN_GEM_BELOW && fans <= RISING_UP_TO;
  return fans > RISING_UP_TO;
}

/** What an artist is called by size, from their Deezer fans. The same bands as `inTier` above, so a filter and a title never disagree.
 *  null when the fan count is not known. */
export type ArtistSize = "hidden_gem" | "rising" | "established";
export function artistSize(fans: number | null | undefined): ArtistSize | null {
  if (typeof fans !== "number") return null;
  return fans < HIDDEN_GEM_BELOW ? "hidden_gem" : fans <= RISING_UP_TO ? "rising" : "established";
}

export function filterByFollowers(ranked: ScoredMatch[], tier: FollowerTier, depth = FILTER_DEPTH): ScoredMatch[] {
  if (tier === "any") return ranked;
  return ranked.slice(0, depth).filter((m) => inTier(m.track.artistFans, tier));
}

/** Reads the tier out of the request, defaulting to "any" for anything unrecognised. */
export function parseTier(raw: unknown): FollowerTier {
  const v = String(raw ?? "any").toLowerCase();
  return v === "underground" || v === "emerging" || v === "established" ? v : "any";
}
