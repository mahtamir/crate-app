// What the admin sees about hearts on Mahta's pick (Feedback tab, "Your pick"). Pure: the rows are passed in, so it is tested without a
// database (scripts/pickheartstest.ts). Two views of the same thing:
//   - NOW: who has the pick saved at this moment (from saved_tracks), newest first. An un-heart removes someone from this list.
//   - HISTORY: every heart and un-heart, kept in the event log (usage_events) from the day this shipped, so it survives un-hearts and
//     past picks. The server writes these events itself when a save or un-save lands on the current pick (server.ts /api/saved/add, /remove).
// Everything here is the REAL number: it is what happened, nothing added.

export const PICK_HEART = "pick_heart";
export const PICK_UNHEART = "pick_unheart";

/** What goes in the event's detail column: the track's id and its name, so a past pick still reads as words after the pick is gone. */
export function packDetail(itemId: string, label: string): string {
  return `${itemId}|${label}`.slice(0, 300);
}

export function unpackDetail(detail: string | null): { itemId: string; label: string } {
  const d = detail ?? "";
  const i = d.indexOf("|");
  return i < 0 ? { itemId: d, label: d } : { itemId: d.slice(0, i), label: d.slice(i + 1) };
}

export interface SaverRow { deviceId: string; savedAt: string }
export interface EventRow { deviceId: string; name: string | null; type: string; detail: string | null; at: string }

export interface PickHeartsReport {
  /** The current pick, or null when none is set (or it is past its 24 hours). */
  pick: { itemId: string; label: string; setAt: string } | null;
  /** Real count right now = how many devices have the pick saved. */
  count: number;
  now: { name: string; at: string }[];
  history: { kind: "heart" | "unheart"; name: string; at: string; track: string }[];
}

export function buildReport(
  pick: { itemId: string; label: string; setAt: string } | null,
  savers: SaverRow[],
  events: EventRow[],
  nameOf: (deviceId: string) => string | null,
): PickHeartsReport {
  const now = [...savers]
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
    .map((s) => ({ name: nameOf(s.deviceId) ?? "Someone", at: s.savedAt }));
  const history = events
    .filter((e) => e.type === PICK_HEART || e.type === PICK_UNHEART)
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((e) => ({
      kind: (e.type === PICK_HEART ? "heart" : "unheart") as "heart" | "unheart",
      name: e.name ?? nameOf(e.deviceId) ?? "Someone",
      at: e.at,
      track: unpackDetail(e.detail).label,
    }));
  return { pick, count: now.length, now, history };
}
