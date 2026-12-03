# Delivery note - 2026-12-03: playlists inside Saved

**Status: built and tested, OFF by default (`CRATE_PLAYLISTS`), not live. Nothing changes for testers until that switch is set.** Branch `claude/switches-clean`.

## What it is
With `CRATE_PLAYLISTS=1`, Saved gets two tabs: **All saved** (the same list, with a small "add to playlist" button on each track) and **Playlists**. A playlist is a name plus saved tracks in an order the DJ sets by dragging a handle (touch, mouse, or arrow keys on the focused handle). Back (the browser button) closes an open playlist before it leaves Saved. This is step 1 of: playlists, then key/tempo notes between tracks, then neighbour suggestions, then play-through. Steps 2-4 are NOT built.

Off: `/api/ui-config` says `playlists:false`, Saved is the old screen (checked in a browser: no tabs, no + button), and the playlist routes answer 404.

## How it is built
- Server: `engine/playlists.ts` (NEW tables `playlists`, `playlist_items`; nothing existing altered). Routes in `server.ts`: `GET /api/playlists`, `POST /api/playlists/save | delete | merge`. The app sends a whole playlist each time; the server replaces its copy. **The newer `updatedAt` wins**, so an old offline edit can never overwrite a newer one. Limits: 50 playlists per device, 300 tracks each, names 60 characters.
- App: `src/lib/playlists.ts` (store + sync, same style as the Saved sync: browser copy, dirty flag, upload-and-union when needed), `src/components/PlaylistsPanel.tsx` (list, playlist page, add sheet), tabs in `SavedView.tsx`, flag in `src/lib/uiFlags.ts`, sync trigger and Back layer in `App.tsx`, clear-on-sign-out in `src/lib/access.ts`.
- A playlist holds **track ids only**; details come from Saved. Nothing here writes to Saved. Un-saving a track hides it from its playlists (it keeps its place if saved again). Deleting a playlist never touches Saved (tested).

## Added 2026-12-03 (after the first phone test): drag-to-reorder on All saved
With `CRATE_PLAYLISTS=1` every row in **All saved** has the same drag handle as a playlist track (one shared piece of code, `src/lib/useDragReorder.ts`). The order is kept in the browser and on the server: NEW table `saved_order` (one row per device: the full list of ids, newest write wins; a late older write is ignored), route `POST /api/saved/order` (404 with the switch off). `GET /api/saved` and the merge route return the list in that order only when the switch is on; off, the list is newest first exactly as before. A track saved after a drag goes on top, newest first, with the dragged order below it. Nothing in `saved_tracks` is changed. Known gap: a drag made while offline can be undone by the next sync (the order is not re-sent after an offline period).
Checked in a browser against a throwaway database: 6 of 6 rows have handles, touch drag moves a row, the server returns the same order, a reload keeps it, arrow keys work, a new save lands on top, an older drag arriving late is ignored, and with the switch off there are no handles. A playlist still drags after the refactor.

## Decisions
- A track must be Saved before it can go in a playlist.
- No change to matching, search or any ranking.

## Known gaps
- A playlist deleted while offline comes back on the next sync (the server cannot tell "deleted" from "never seen").
- Two browsers editing the same playlist at once: the later edit wins as a whole playlist, not track by track.
- No mix notes between tracks, no suggestions, no play-through, no export yet.
- Drag was tested with real Chrome touch events in a phone-sized headless browser and with the keyboard; **not yet on a real phone**.

## Tests
- `npx tsx scripts/playlisttest.ts` - 58 known-answer checks on a throwaway database (order, newer-wins, limits, delete leaves Saved alone, merge, offline, a slow sync not wiping a new edit). Checked it can fail: reversing the newer-wins rule and removing the in-flight guard each make it fail.
- Browser run on the real server (throwaway database, made-up tracks): add to a playlist, touch drag, reload keeps the order, Back, take-out, delete, switch off looks unchanged.

## Try it before testers see it (test copy shares the live database)
The new tables are created automatically on first start. Playlists made on the test copy are real rows in the live database but nothing shows them to testers while the live app has the switch off.
