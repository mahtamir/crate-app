// What the audio engine does when the phone's audio system is slow, stuck, or takes the sound away (coming back from Spotify, a call...).
// A fake audio system stands in for iOS and the REAL engine code (src/lib/audioEngine.ts) runs against it. It shows what the engine does in
// each case - NOT how often an iPhone does any of them (that needs a real iPhone). The "fast" case is the CONTROL: the engine must work there.
//   npx tsx scripts/audiointerrupttest.ts
type Mode = "fast" | "slow" | "stuck" | "never";
let mode: Mode = "fast";
const log = { startedWhileState: null as string | null, startedOn: null as number | null, ticks: 0, errors: [] as string[], settled: false };
const instances: FakeCtx[] = [];

class FakeCtx {
  state = "suspended";
  currentTime = 0;
  destination = {};
  id = instances.length;
  private listeners: (() => void)[] = [];
  constructor() { instances.push(this); }
  addEventListener(_t: string, fn: () => void) { this.listeners.push(fn); }
  set(s: string) { this.state = s; this.listeners.forEach((f) => f()); }
  resume() {
    if (this.state === "closed") return Promise.reject(new Error("closed"));
    if (mode === "fast") return new Promise<void>((r) => setTimeout(() => { this.set("running"); r(); }, 30));
    if (mode === "slow") { setTimeout(() => this.set("running"), 3000); return new Promise<void>((r) => setTimeout(r, 3000)); }
    if (mode === "stuck") { this.state = "interrupted"; return new Promise<void>((r) => setTimeout(r, 10)); } // answers OK, never reaches "running"
    this.state = "interrupted"; return new Promise<void>(() => {});                                            // never answers
  }
  close() { this.state = "closed"; return Promise.resolve(); }
  decodeAudioData() { return Promise.resolve({ duration: 30, length: 1, sampleRate: 8000, getChannelData: () => new Float32Array(1) }); }
  createBufferSource() { const self = this; return { buffer: null, connect() {}, disconnect() {}, stop() {}, start() { log.startedWhileState = self.state; log.startedOn = self.id; }, onended: null }; }
  createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {}, disconnect() {} }; }
}
const g = globalThis as any;
g.window = { AudioContext: FakeCtx, addEventListener() {}, setTimeout, location: { href: "http://localhost/" } };
g.document = { addEventListener() {}, visibilityState: "visible", location: { href: "http://localhost/" } };
g.requestAnimationFrame = (cb: () => void) => setTimeout(cb, 16);
g.cancelAnimationFrame = (id: any) => clearTimeout(id);
g.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
g.Audio = class { loop = false; volume = 1; playsInline = false; currentTime = 0; setAttribute() {} play() { return Promise.resolve(); } pause() {} };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const reset = () => { log.startedWhileState = null; log.startedOn = null; log.ticks = 0; log.errors = []; log.settled = false; };
const play = (eng: any) => { void eng.playContinuousTrack("https://x/p.mp3", { onProgress: () => { log.ticks++; }, onError: (e: string) => { log.errors.push(e); } }).then(() => { log.settled = true; }); };

async function observe(name: string) {
  const { audioEngine } = await import("../src/lib/audioEngine");
  const eng = audioEngine as any;
  mode = name === "slow" || name === "stale" ? "slow" : name === "stuck" ? "stuck" : name === "never" ? "never" : "fast";
  reset();
  if (name === "fast" || name === "slow" || name === "stuck" || name === "never") {
    play(eng); await sleep(name === "fast" ? 600 : 2600);
    return { ...log, ctxState: eng.audioCtx?.state };
  }
  if (name === "leave") {                       // play, leave the app, come back, tap play again
    play(eng); await sleep(400);
    const first = instances[0]; eng.releaseAudio();
    const afterLeave = { oldState: first.state, ctxDropped: eng.audioCtx === null };
    reset(); play(eng); await sleep(500);
    return { ...log, ...afterLeave, contexts: instances.length };
  }
  if (name === "taken") {                       // the phone takes the sound while a track is playing
    play(eng); await sleep(400);
    const before = log.ticks; instances[0].set("interrupted"); await sleep(300);
    const mid = log.ticks; await sleep(300);
    return { ...log, ticksBefore: before, ticksJustAfter: mid, ticksLater: log.ticks, stillPlaying: eng.isPlayingAudition };
  }
  if (name === "stale") {                       // a tap is still waiting on the phone when the track is stopped
    play(eng); await sleep(300); eng.stop(); await sleep(3600);
    return { ...log };
  }
  if (name === "paused") {                      // pause, the phone takes the sound, tap play
    play(eng); await sleep(400); eng.pauseActiveClip(); instances[0].set("interrupted");
    reset(); eng.resumeActiveClip(); await sleep(500);
    return { ...log, contexts: instances.length };
  }
  throw new Error("unknown " + name);
}

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "  ok   " : "  FAIL "}${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };

async function main() {
  const only = process.argv[2];
  if (only) { console.log(JSON.stringify(await observe(only))); process.exit(0); }
  const { execFileSync } = await import("child_process");
  const run = (n: string) => JSON.parse(execFileSync("npx", ["tsx", "scripts/audiointerrupttest.ts", n], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split("\n").pop()!);
  const r: Record<string, any> = {};
  for (const n of ["fast", "slow", "stuck", "never", "leave", "taken", "stale", "paused"]) r[n] = run(n);

  check("CONTROL: sound back in 30 ms -> the track starts, only once the system is running", r.fast.startedWhileState === "running" && r.fast.ticks > 0 && r.fast.errors.length === 0, `started while "${r.fast.startedWhileState}", ${r.fast.ticks} ticks`);
  check("slow (3 s): never starts into a system that is not running", r.slow.startedWhileState === null || r.slow.startedWhileState === "running", `started while "${r.slow.startedWhileState}"`);
  check("slow (3 s): gives up with a message instead of waiting in silence", r.slow.startedWhileState !== null || r.slow.errors.some((e: string) => /held by another app/.test(e)), `errors: ${JSON.stringify(r.slow.errors)}`);
  check("answers OK but never running: does NOT start (no moving bar over silence)", r.stuck.startedWhileState === null && r.stuck.ticks === 0, `started while "${r.stuck.startedWhileState}", ${r.stuck.ticks} ticks`);
  check("answers OK but never running: tells the tester", r.stuck.errors.some((e: string) => /held by another app/.test(e)), `errors: ${JSON.stringify(r.stuck.errors)}`);
  check("never answers: the call returns and tells the tester (no endless waiting)", r.never.settled && r.never.errors.some((e: string) => /held by another app/.test(e)), `returned=${r.never.settled}, errors: ${JSON.stringify(r.never.errors)}`);
  check("leave and come back: the old audio system is closed and dropped", r.leave.oldState === "closed" && r.leave.ctxDropped);
  check("leave and come back: the next tap plays on a NEW audio system, running", r.leave.contexts === 2 && r.leave.startedOn === 1 && r.leave.startedWhileState === "running" && r.leave.ticks > 0, `contexts ${r.leave.contexts}, started on #${r.leave.startedOn} while "${r.leave.startedWhileState}"`);
  check("phone takes the sound mid-track: it stops moving and the screen is told", r.taken.stillPlaying === false && r.taken.ticksLater === r.taken.ticksJustAfter && r.taken.errors.some((e: string) => /interrupted/.test(e)), `ticks ${r.taken.ticksBefore} -> ${r.taken.ticksJustAfter} -> ${r.taken.ticksLater}, errors ${JSON.stringify(r.taken.errors)}`);
  check("a tap cancelled while waiting never starts afterwards", r.stale.startedWhileState === null && r.stale.ticks === 0, `started while "${r.stale.startedWhileState}", ${r.stale.ticks} ticks`);
  check("pause, phone takes the sound, tap play: plays on a fresh running audio system", r.paused.contexts === 2 && r.paused.startedWhileState === "running" && r.paused.ticks > 0, `contexts ${r.paused.contexts}, started while "${r.paused.startedWhileState}"`);

  console.log(failed ? `\n${failed} FAILED.` : "\nAll audio checks passed.");
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
