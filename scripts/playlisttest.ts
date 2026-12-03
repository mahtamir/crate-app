// Known-answer test for playlists: the server's store (engine/playlists.ts) and the app's store and sync (src/lib/playlists.ts).
// Throwaway database and an in-memory stand-in for the browser's storage; every answer below is planted, nothing touches the live data.
//   npx tsx scripts/playlisttest.ts
import fs from "fs";
import os from "os";
import path from "path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-playlists-"));
process.env.CRATE_DB_PATH = path.join(dir, "test.sqlite");

// A stand-in for the browser's localStorage, installed before the app's modules load
const mem = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => { mem.set(k, String(v)); },
  removeItem: (k: string) => { mem.delete(k); },
};

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "  ok   " : "  FAIL "}${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const iso = (ms: number) => new Date(ms).toISOString();

async function main() {
  const pl = await import("../engine/playlists");
  const saved = await import("../engine/saved");

  // ============ the server's store ============
  console.log("server store");
  const T = Date.parse("2026-12-01T10:00:00Z");

  // --- what is accepted ---
  check("cleanPlaylist: not an object, no id, bad id characters, empty name, no list -> rejected",
    pl.cleanPlaylist(null) === null && pl.cleanPlaylist({ name: "A", itemIds: [] }) === null && pl.cleanPlaylist({ id: "a b", name: "A", itemIds: [] }) === null
    && pl.cleanPlaylist({ id: "a1", name: "   ", itemIds: [] }) === null && pl.cleanPlaylist({ id: "a1", name: "A" }) === null
    && pl.cleanPlaylist({ id: "x".repeat(65), name: "A", itemIds: [] }) === null);
  const c1 = pl.cleanPlaylist({ id: "p1", name: "  Friday   warm-up  ", itemIds: ["db-1", "db-2", "db-1", "", 7, "db-3"], updatedAt: iso(T) })!;
  check("cleanPlaylist: name trimmed and spaces collapsed", c1.name === "Friday warm-up", c1.name);
  check("cleanPlaylist: duplicates, empty and non-text ids dropped, order kept", same(c1.itemIds, ["db-1", "db-2", "db-3"]), JSON.stringify(c1.itemIds));
  check("cleanPlaylist: a name over 60 characters is cut to 60", pl.cleanPlaylist({ id: "p2", name: "N".repeat(200), itemIds: [] })!.name.length === 60);
  check("cleanPlaylist: more than 300 tracks is cut to 300", pl.cleanPlaylist({ id: "p3", name: "Big", itemIds: Array.from({ length: 500 }, (_, i) => `db-${i}`) })!.itemIds.length === 300);
  check("cleanPlaylist: an unreadable time becomes now, a readable one is kept", Math.abs(Date.parse(pl.cleanPlaylist({ id: "p4", name: "X", itemIds: [], updatedAt: "garbage" })!.updatedAt) - Date.now()) < 5000 && c1.updatedAt === iso(T));

  // --- save and read back, order kept ---
  const A = "device-A", B = "device-B";
  check("save: a new playlist is stored", pl.savePlaylist(A, { id: "pa", name: "Set one", itemIds: ["db-5", "db-3", "db-9", "db-1"], updatedAt: iso(T) }) === "ok");
  check("read: tracks come back in the order sent", same(pl.listPlaylists(A).map((p) => p.itemIds), [["db-5", "db-3", "db-9", "db-1"]]));
  check("read: another device sees nothing of it", pl.listPlaylists(B).length === 0);

  // --- reorder / edit replaces the server's copy ---
  check("save: the same playlist again with a new order replaces it", pl.savePlaylist(A, { id: "pa", name: "Set one", itemIds: ["db-1", "db-9", "db-3", "db-5"], updatedAt: iso(T + 1000) }) === "ok"
    && same(pl.listPlaylists(A)[0].itemIds, ["db-1", "db-9", "db-3", "db-5"]));
  check("save: removing a track and renaming replaces it", pl.savePlaylist(A, { id: "pa", name: "Set one (final)", itemIds: ["db-1", "db-3", "db-5"], updatedAt: iso(T + 2000) }) === "ok"
    && pl.listPlaylists(A)[0].name === "Set one (final)" && same(pl.listPlaylists(A)[0].itemIds, ["db-1", "db-3", "db-5"]));
  check("save: sending exactly the same thing twice changes nothing", pl.savePlaylist(A, { id: "pa", name: "Set one (final)", itemIds: ["db-1", "db-3", "db-5"], updatedAt: iso(T + 2000) }) === "ok"
    && same(pl.listPlaylists(A).map((p) => p.itemIds), [["db-1", "db-3", "db-5"]]) && pl.listPlaylists(A).length === 1);

  // --- the newer copy wins ---
  check("stale: an older copy is ignored and the newer one stays", pl.savePlaylist(A, { id: "pa", name: "OLD", itemIds: ["db-99"], updatedAt: iso(T - 5000) }) === "stale"
    && pl.listPlaylists(A)[0].name === "Set one (final)" && same(pl.listPlaylists(A)[0].itemIds, ["db-1", "db-3", "db-5"]));

  // --- creation order is the list order ---
  pl.savePlaylist(A, { id: "pb", name: "Set two", itemIds: [], updatedAt: iso(T + 3000) });
  pl.savePlaylist(A, { id: "pc", name: "Set three", itemIds: ["db-2"], updatedAt: iso(T + 4000) });
  check("list: playlists come back in the order they were made, an empty one included", same(pl.listPlaylists(A).map((p) => p.name), ["Set one (final)", "Set two", "Set three"]));
  pl.savePlaylist(A, { id: "pa", name: "Set one (final)", itemIds: ["db-3"], updatedAt: iso(T + 9000) });
  check("list: editing the first playlist does not move it", pl.listPlaylists(A)[0].id === "pa");

  // --- limits ---
  for (let i = 0; i < pl.MAX_PLAYLISTS_PER_DEVICE - 3; i++) pl.savePlaylist(A, { id: `fill${i}`, name: `F${i}`, itemIds: [], updatedAt: iso(T) });
  check("limit: 50 playlists on a device is allowed", pl.listPlaylists(A).length === 50);
  check("limit: a 51st new playlist is refused", pl.savePlaylist(A, { id: "one-too-many", name: "No", itemIds: [], updatedAt: iso(T) }) === "full" && pl.listPlaylists(A).length === 50);
  check("limit: changing an existing playlist at the limit still works", pl.savePlaylist(A, { id: "pc", name: "Set three", itemIds: ["db-2", "db-4"], updatedAt: iso(T + 20000) }) === "ok");
  check("limit: another device has its own 50", pl.savePlaylist(B, { id: "pb1", name: "Mine", itemIds: [], updatedAt: iso(T) }) === "ok");
  check("save: a thing that is not a playlist is refused", pl.savePlaylist(A, { id: "bad id!", name: "x", itemIds: [] }) === "invalid");

  // --- delete leaves Saved alone (the control that matters most) ---
  saved.addSaved(A, { id: "db-1", artist: "Artist One", title: "Track One", bpm: 125, key: "8A" });
  saved.addSaved(A, { id: "db-3", artist: "Artist Three", title: "Track Three", bpm: 127, key: "9A" });
  const savedBefore = saved.listSaved(A).map((s) => s.id).sort();
  pl.deletePlaylist(A, "pa");
  check("delete: the playlist is gone", !pl.listPlaylists(A).some((p) => p.id === "pa"));
  check("delete: its tracks are NOT removed from Saved", same(saved.listSaved(A).map((s) => s.id).sort(), savedBefore) && savedBefore.length === 2);
  check("delete: another device's playlist is untouched", pl.listPlaylists(B).length === 1);
  pl.deletePlaylist(A, "does-not-exist");
  check("delete: a playlist that is not there is a quiet no-op", pl.listPlaylists(A).length === 49);
  check("delete: a deleted playlist can be made again with the same id", pl.savePlaylist(A, { id: "pa", name: "Again", itemIds: ["db-7"], updatedAt: iso(T + 30000) }) === "ok" && same(pl.listPlaylists(A).find((p) => p.id === "pa")!.itemIds, ["db-7"]));

  // --- merge: union, newer wins, nothing removed ---
  const M = "device-M";
  pl.savePlaylist(M, { id: "m1", name: "Server copy", itemIds: ["db-1"], updatedAt: iso(T + 5000) });
  pl.savePlaylist(M, { id: "m2", name: "Only on server", itemIds: ["db-2"], updatedAt: iso(T) });
  const merged = pl.mergeFromClient(M, [
    { id: "m1", name: "Older phone copy", itemIds: ["db-8"], updatedAt: iso(T + 1000) },     // older than the server's: ignored
    { id: "m3", name: "Only on phone", itemIds: ["db-3", "db-4"], updatedAt: iso(T + 6000) }, // new: added
    { id: "m2", name: "Only on server", itemIds: ["db-2", "db-6"], updatedAt: iso(T + 7000) }, // newer than the server's: replaces
    "junk", null,
  ]);
  check("merge: the older phone copy loses to the newer server copy", merged.find((p) => p.id === "m1")!.name === "Server copy" && same(merged.find((p) => p.id === "m1")!.itemIds, ["db-1"]));
  check("merge: a playlist only the phone had is added", same(merged.find((p) => p.id === "m3")?.itemIds, ["db-3", "db-4"]));
  check("merge: a newer phone copy replaces the server's", same(merged.find((p) => p.id === "m2")!.itemIds, ["db-2", "db-6"]));
  check("merge: nothing is removed and junk is skipped", merged.length === 3);

  // ============ the app's store ============
  console.log("app store and sync");
  const axios = (await import("axios")).default as any;
  const app = await import("../src/lib/playlists");

  // A fake network that runs the real server store, so the sync path is tested end to end. `down` makes every call fail like a dead connection.
  let down = false;
  let hold: (() => void) | null = null;       // when set, the next call waits until released (a slow connection)
  const calls: string[] = [];
  const net = async (method: string, url: string, body: any) => {
    calls.push(`${method} ${url}`);
    if (down) throw new Error("network down");
    const dev = String(body?.deviceId ?? "");
    // The server answers at once, with its state at that moment; `hold` only delays the answer on its way back (a slow connection)
    let result: any;
    if (url === "/api/playlists" && method === "get") result = { data: { playlists: pl.listPlaylists(dev) } };
    else if (url === "/api/playlists/save") { const r = pl.savePlaylist(dev, body.playlist); result = { data: { ok: r === "ok", stale: r === "stale" } }; }
    else if (url === "/api/playlists/delete") { pl.deletePlaylist(dev, body.id); result = { data: { ok: true } }; }
    else if (url === "/api/playlists/merge") result = { data: { playlists: pl.mergeFromClient(dev, body.playlists) } };
    else throw new Error("unexpected " + url);
    if (hold) { await new Promise<void>((r) => { const h = hold; hold = () => { r(); h && h(); }; }); }
    return result;
  };
  axios.post = (url: string, body: any) => net("post", url, body);
  axios.get = (url: string, cfg: any) => net("get", url, cfg?.params);

  const DEV = "device-X";
  mem.set("crate.device.v1", JSON.stringify({ deviceId: DEV, name: "Test" }));
  const tick = () => new Promise((r) => setTimeout(r, 20));
  const mk = (id: string, n: number) => ({ id, artist: `Artist ${n}`, title: `Track ${n}`, bpm: 120 + n, coverArt: null, previewUrl: null, savedAt: iso(T) } as any);
  const savedAll = [mk("db-1", 1), mk("db-2", 2), mk("db-3", 3), mk("db-4", 4)];

  // --- making and changing ---
  check("create: an empty or blank name is refused", app.createPlaylist("   ") === null && app.getPlaylists().length === 0);
  const p1 = app.createPlaylist("  Opening   set ", "db-2")!;
  check("create: name cleaned, first track in", p1.name === "Opening set" && same(p1.itemIds, ["db-2"]));
  check("add: tracks go on the end", app.addToPlaylist(p1.id, "db-4") && app.addToPlaylist(p1.id, "db-1") && same(app.getPlaylists()[0].itemIds, ["db-2", "db-4", "db-1"]));
  check("add: a track already in it is refused and nothing changes", app.addToPlaylist(p1.id, "db-4") === false && app.getPlaylists()[0].itemIds.length === 3);
  app.setPlaylistOrder(p1.id, ["db-1", "db-2", "db-4"]);
  check("reorder: the new order is kept", same(app.getPlaylists()[0].itemIds, ["db-1", "db-2", "db-4"]));
  check("reorder: moveInList moves one track and leaves the input alone", (() => { const src = ["a", "b", "c", "d"]; const out = app.moveInList(src, 0, 2); return same(out, ["b", "c", "a", "d"]) && same(src, ["a", "b", "c", "d"]); })());
  check("reorder: moveInList outside the list changes nothing", (() => { const src = ["a", "b"]; return app.moveInList(src, 0, 5) === src && app.moveInList(src, -1, 0) === src; })());
  app.removeFromPlaylist(p1.id, "db-2");
  check("remove: the track leaves the playlist", same(app.getPlaylists()[0].itemIds, ["db-1", "db-4"]));
  app.renamePlaylist(p1.id, "  Closing ");
  check("rename: new name, cleaned; a blank name changes nothing", app.getPlaylists()[0].name === "Closing" && (app.renamePlaylist(p1.id, "  "), app.getPlaylists()[0].name === "Closing"));

  // --- Saved is the source of the track details ---
  const only = app.resolvePlaylistItems(app.getPlaylists()[0], [savedAll[0], savedAll[2]]);   // db-4 is no longer saved
  check("resolve: a track that is no longer saved is left out, order kept", same(only.map((i) => i.id), ["db-1"]));
  check("resolve: all showing, in playlist order", same(app.resolvePlaylistItems(app.getPlaylists()[0], savedAll).map((i) => i.id), ["db-1", "db-4"]));
  app.setPlaylistOrder(p1.id, ["db-1"]);   // only db-1 is "showing"; db-4 (not showing) keeps its place at the end
  check("reorder: a track that is not showing is kept, not lost", same(app.getPlaylists()[0].itemIds, ["db-1", "db-4"]));
  check("size: counts only the tracks still saved", app.playlistSize(app.getPlaylists()[0], [savedAll[0]]) === 1 && app.playlistSize(app.getPlaylists()[0], savedAll) === 2);

  // --- limits on the phone ---
  const big = app.createPlaylist("Big")!;
  for (let i = 0; i < app.MAX_ITEMS_PER_PLAYLIST; i++) app.addToPlaylist(big.id, `x-${i}`);
  check("limit: a playlist stops at 300 tracks", app.addToPlaylist(big.id, "one-more") === false && app.getPlaylists().find((p) => p.id === big.id)!.itemIds.length === 300);
  app.deletePlaylist(big.id);
  check("delete: the playlist is gone", !app.getPlaylists().some((p) => p.id === big.id));

  // --- sync: it reaches the server, and a fresh browser gets it back ---
  await tick();
  await app.syncPlaylistsWithServer(DEV);
  check("sync: the phone's playlist is on the server with its order", same(pl.listPlaylists(DEV).map((p) => ({ n: p.name, i: p.itemIds })), [{ n: "Closing", i: ["db-1", "db-4"] }]), JSON.stringify(pl.listPlaylists(DEV)));
  check("sync: the deleted playlist is not on the server", !pl.listPlaylists(DEV).some((p) => p.name === "Big"));
  app.clearAllPlaylists(); mem.clear(); mem.set("crate.device.v1", JSON.stringify({ deviceId: DEV, name: "Test" }));
  check("a new browser starts empty", app.getPlaylists().length === 0);
  await app.syncPlaylistsWithServer(DEV);
  check("sync: a new browser gets the playlist back, in order", same(app.getPlaylists().map((p) => ({ n: p.name, i: p.itemIds })), [{ n: "Closing", i: ["db-1", "db-4"] }]));
  const afterFirst = calls.length;
  await app.syncPlaylistsWithServer(DEV);
  check("sync: the next time it only reads, it does not upload", calls.slice(afterFirst).every((c) => c.startsWith("get ")), calls.slice(afterFirst).join(","));

  // --- a change made while the server is unreachable is kept and sent later ---
  down = true;
  const p2 = app.createPlaylist("Made offline", "db-3")!;
  app.addToPlaylist(app.getPlaylists()[0].id, "db-3");
  await tick();
  check("offline: the changes are kept on the phone", app.getPlaylists().length === 2 && app.getPlaylists()[0].itemIds.includes("db-3"));
  check("offline: the server has not seen them", pl.listPlaylists(DEV).length === 1 && !pl.listPlaylists(DEV)[0].itemIds.includes("db-3"));
  await app.syncPlaylistsWithServer(DEV);        // still down: nothing is lost
  check("offline: a sync while down keeps the phone's list", app.getPlaylists().length === 2);
  down = false;
  await app.syncPlaylistsWithServer(DEV);
  check("offline: once back, the server gets both changes (not overwritten by its older copy)",
    pl.listPlaylists(DEV).length === 2 && pl.listPlaylists(DEV)[0].itemIds.includes("db-3") && pl.listPlaylists(DEV).some((p) => p.id === p2.id));
  check("offline: and the phone still has them", app.getPlaylists().length === 2 && app.getPlaylists()[0].itemIds.includes("db-3"));

  // --- an edit made while a sync is in flight is not wiped by the sync's answer ---
  app.clearAllPlaylists(); mem.clear(); mem.set("crate.device.v1", JSON.stringify({ deviceId: DEV, name: "Test" }));
  hold = () => {};
  const slow = app.syncPlaylistsWithServer(DEV);       // waits on the "network"
  await tick();
  const during = app.createPlaylist("Made during sync")!;
  const release = hold; hold = null; release && release();
  await slow;
  check("in flight: a playlist made while a sync runs is kept (the server's older answer does not wipe it)", app.getPlaylists().some((p) => p.id === during.id));
  check("in flight: and the phone remembers it still has changes to send", JSON.parse(mem.get("crate.playlistsSync.v1") ?? "{}").dirty === true);
  await app.syncPlaylistsWithServer(DEV);
  await tick();
  check("in flight: and it reaches the server on the next sync", pl.listPlaylists(DEV).some((p) => p.id === during.id));

  // --- deleting a playlist on the phone is sent ---
  app.deletePlaylist(during.id);
  await tick();
  check("delete: sent to the server", !pl.listPlaylists(DEV).some((p) => p.id === during.id));

  console.log(failed ? `\n${failed} FAILED` : "\nAll playlist checks passed.");
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
