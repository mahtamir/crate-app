import { detectSections, TrackSections, BandPeaks, Section, analyzeBuffer, WaveformAnalysis } from './audioAnalyzer';
import { logTrackEvent } from './tracking';

/** How long a tap waits for the phone to hand the sound back before it stops waiting and says so. */
const CONTEXT_WAIT_MS = 1800;
/** What the tester is told when the phone would not give the sound back in time (another app still holds it). */
const HELD_MSG = 'Sound is held by another app - tap play again.';
/** What the tester is told when the phone took the sound away while a track was playing or loading. */
const INTERRUPTED_MSG = 'Playback was interrupted - tap play to resume.';

export type AuditionPhase = 'intro' | 'drop' | 'outro';

export interface EQSettings {
  lowKill: boolean;
  midKill: boolean;
  highKill: boolean;
}

export interface TransitionPreviewOptions {
  overlapSeconds?: number;
  pitchA?: number;
  pitchB?: number;
  nudgeA?: number;
  nudgeB?: number;
  eqA?: EQSettings;
  eqB?: EQSettings;
  onProgress?: (progress: number, remainingSeconds: number) => void;
  onEnded?: () => void;
  onError?: (errorMsg: string) => void;
}

export interface SmartAuditionOptions {
  dropStart?: number;
  /** phase is null when the audio couldn't be analyzed, so no section can be named.
   *  progress is relative to the current segment's own clip; currentTime/duration (when known)
   *  are the segment's real absolute position in the full preview, for positioning a playhead
   *  against the full-track waveform. */
  onProgress?: (phase: AuditionPhase | null, progress: number, currentTime?: number, duration?: number) => void;
  onEnded?: () => void;
  onError?: (errorMsg: string) => void;
}

/**
 * Whatever single clip is currently loaded for pause/resume/seek - either the whole preview
 * (clipStart 0, clipDuration = the full buffer) or one measured section (clipStart/clipDuration
 * bound to just that intro/drop/outro segment). Seeking and pausing both work the same way
 * regardless of which: they only ever act within this one active clip's own bounds.
 */
interface ActiveClipState {
  buffer: AudioBuffer;
  clipStart: number;
  clipDuration: number;
  fullDuration: number;
  offsetSeconds: number;
  isPaused: boolean;
  // Identifies whichever source is "live" right now, so a stale 'onended' from a source that was
  // replaced by a seek/pause (rather than actually reaching the end) can tell it's obsolete.
  activeSourceToken: object | null;
  /** progress is 0-1 within the clip; currentTime/duration are absolute position in the full preview. */
  onProgress?: (progress: number, currentTime: number, duration: number) => void;
  onEnded?: () => void;
  onError?: (errorMsg: string) => void;
}

export interface TrackAudioAnalysis {
  duration: number;
  waveformPeaks: number[];
  /** Real bass/mid/treble energy per bar, from the same decoded audio - powers the colored waveform. */
  bandPeaks: BandPeaks;
  detectedDropTime: number;
  /** Measured from the audio's energy; intro/outro are null when the audio doesn't contain them */
  segments: TrackSections;
  isFullTrack: boolean;
}

class AudioEngine {
  private audioCtx: AudioContext | null = null;
  private bufferCache: Map<string, AudioBuffer> = new Map();
  private pendingFetches: Map<string, Promise<AudioBuffer>> = new Map();
  private waveformCache: Map<string, number[]> = new Map();
  // Caps how many tracks get their waveform pre-analyzed in the background at once, so a page of
  // results doesn't flood the connection and slow down whichever track someone actually taps.
  private analysisQueueActive = 0;
  private readonly analysisQueueLimit = 2;
  private analysisQueueWaiters: (() => void)[] = [];
  // True the instant someone taps play, until that track's audio has actually loaded. No *new*
  // background waveform prefetch is allowed to start while this is true, so a tap always gets a
  // clear run at the connection instead of competing with the next queued background track.
  private explicitPlayPending = false;
  private analysisCache: Map<string, TrackAudioAnalysis> = new Map();
  private segmentWaveformCache: Map<string, WaveformAnalysis> = new Map();
  private activeSources: AudioBufferSourceNode[] = [];
  private activeGainNodes: GainNode[] = [];
  private activeFilterNodes: BiquadFilterNode[] = [];
  
  private timerId: number | null = null;
  private animFrameId: number | null = null;
  private isPlayingBlend = false;
  private isPlayingAudition = false;

  private activeHtmlAudio: HTMLAudioElement | null = null;
  private activeClip: ActiveClipState | null = null;

  // A looping silent clip, played from the tap itself - see claimAudioSession().
  private sessionKeeper: HTMLAudioElement | null = null;
  private silenceUrl: string | null = null;

  // Mobile browsers suspend the AudioContext when the app is backgrounded (e.g. switching to
  // Spotify and back) - whatever was scheduled before that is no longer trustworthy to resume
  // silently. Rather than risk the UI showing a "playing" progress bar with no sound, this fires
  // the active playback's onEnded so the UI drops back to idle and a tap starts fresh.
  private activeOnInterrupt: (() => void) | null = null;

  // Bumped by every stop(). A play that is still waiting on its download or on the phone's audio when stop() runs (or when a newer tap
  // starts) compares this to the number it started with and quietly gives up - otherwise it could start playing seconds later, on its own.
  private playGen = 0;
  // Whether the current AudioContext has ever been running. One that ran and then stopped was taken away by the phone (a call, another
  // app) and is replaced on the next tap; one that never ran is just waiting for its first tap, and is left alone.
  private ctxHasRun = false;
  // How the silent clip's play() went on the last tap: 'refused' means the silent-switch override did not take (kept for the failure report).
  private keeperResult: 'none' | 'ok' | 'refused' = 'none';

  constructor() {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') this.releaseAudio();
      });
      // iOS does not always fire visibilitychange when another app takes over, but it does fire
      // pagehide - without this the audio session can stay claimed after leaving Crate.
      window.addEventListener('pagehide', () => this.releaseAudio());
    }
  }

  /**
   * Hands the device's audio output back when Crate goes to the background. A running AudioContext
   * holds the audio session even with nothing playing, which is why leaving Crate mid-track could
   * stop Spotify from playing afterwards: Crate never let go. Suspending releases it; the next tap
   * resumes through getContext().
   */
  private releaseAudio(): void {
    // stop() clears this, so it has to be taken first - without it the UI is never told playback
    // ended, keeps showing the track as playing, and the next tap reads as "stop" instead of "play".
    const notifyUi = this.activeOnInterrupt;
    this.stop();
    this.releaseAudioSession(true);
    // Closed, not just suspended: a context that went to the background and came back is the one iOS leaves stuck, so the next tap builds a
    // brand-new one inside the tap itself (getContext), where iOS starts it running. Decoded tracks are kept - they work in any context.
    const old = this.audioCtx;
    this.audioCtx = null;
    this.ctxHasRun = false;
    if (old && old.state !== 'closed') old.close().catch(() => {});
    notifyUi?.();
  }

  /** A few hundred ms of digital silence, as a URL an <audio> element can load. */
  private silenceClipUrl(): string {
    if (this.silenceUrl) return this.silenceUrl;
    const sampleRate = 8000;
    const samples = sampleRate / 4; // a quarter second: short, but long enough for iOS to accept it
    const bytes = new Uint8Array(44 + samples);
    const view = new DataView(bytes.buffer);
    const ascii = (offset: number, text: string) => {
      for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    };
    ascii(0, 'RIFF');
    view.setUint32(4, 36 + samples, true);
    ascii(8, 'WAVEfmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);        // PCM
    view.setUint16(22, 1, true);        // mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate, true);
    view.setUint16(32, 1, true);
    view.setUint16(34, 8, true);        // 8-bit
    ascii(36, 'data');
    view.setUint32(40, samples, true);
    bytes.fill(128, 44);                // 128 is the zero point for unsigned 8-bit audio
    this.silenceUrl = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
    return this.silenceUrl;
  }

  /**
   * Takes over the phone's audio output, from inside the tap that asked for playback. This has to
   * happen through a plain <audio> element, and it fixes two things the AudioContext alone cannot:
   *
   *  - The silent switch. An iPhone sorts every sound into a category. Web Audio output lands in
   *    "ambient", which the physical switch mutes; audio an <audio> element starts from a real tap
   *    lands in "playback", which ignores the switch. Keeping a silent clip looping in that
   *    category for as long as Crate is playing puts the whole app in "playback", so a muted phone
   *    still plays the track. (The old code had this exactly backwards - see the removed
   *    routeThroughAudioContext, which piped the element's sound INTO the muted category.)
   *  - Another app holding the audio. Stop Spotify and open Crate and the AudioContext is still
   *    parked in WebKit's "interrupted" state; resume() alone does not get the output back, because
   *    iOS only hands it over to a page that starts media from a gesture. This clip is that start.
   *
   * It must stay synchronous: anything after an await is no longer "inside the tap" to iOS.
   */
  private claimAudioSession(): void {
    if (typeof Audio === 'undefined') return;
    try {
      if (!this.sessionKeeper) {
        const keeper = new Audio(this.silenceClipUrl());
        keeper.loop = true;
        keeper.volume = 0.0001; // audibly nothing, but not muted - a muted element claims nothing
        (keeper as any).playsInline = true;
        keeper.setAttribute('playsinline', '');
        this.sessionKeeper = keeper;
      }
      this.sessionKeeper.play().then(() => { this.keeperResult = 'ok'; }).catch(() => {
        // The track itself still plays, just without the category change - so on a phone with the silent switch on it would be silent.
        // Remembered so the failure report can say so; nothing more can be done from here, because outside the tap iOS refuses too.
        this.keeperResult = 'refused';
      });
    } catch {
      // No Audio support - Web Audio alone still plays everywhere except a muted iPhone.
    }
  }

  /** Lets go of the output, so another app (Spotify) can take it the moment Crate stops. */
  private releaseAudioSession(drop = false): void {
    if (!this.sessionKeeper) return;
    try {
      this.sessionKeeper.pause();
      this.sessionKeeper.currentTime = 0;
    } catch {
      // Already gone
    }
    // After leaving the app the old element is dropped, so the next tap makes a fresh one inside the tap.
    if (drop) this.sessionKeeper = null;
  }

  private getContext(): AudioContext {
    // A context can come back from the background closed, and a closed one can never play again -
    // every later tap would be silent with no error. Build a fresh one instead.
    if (this.audioCtx && this.audioCtx.state === 'closed') this.audioCtx = null;
    if (!this.audioCtx) {
      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      const created: AudioContext = new AudioCtxClass();
      this.audioCtx = created;
      this.ctxHasRun = false;
      created.addEventListener?.('statechange', () => this.onContextState(created));
    }
    // 'interrupted' is WebKit's own state, used when iOS takes the audio session away (another app
    // playing, a call, the app backgrounded). It is not in the spec's three states, so a check for
    // 'suspended' alone leaves the context parked there and every tap after that plays nothing.
    const state = this.audioCtx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  /**
   * The phone changed the context's state. If it was running and the phone took it away mid-track (a call, Siri, another app), stop and tell
   * the screen, so the progress bar never keeps moving over silence. A context that never ran, or a track playing through a plain <audio>
   * element, is none of this business.
   */
  private onContextState(ctx: AudioContext): void {
    if (ctx !== this.audioCtx) return;
    const state = ctx.state as string;
    if (state === 'running') { this.ctxHasRun = true; return; }
    // A paused track is left alone: nothing is playing, so nothing can go silent. The next play rebuilds the audio and carries on from the pause.
    if ((state === 'interrupted' || state === 'suspended') && this.ctxHasRun && this.isPlayingAudition && !this.activeHtmlAudio && !this.activeClip?.isPaused) {
      const notifyUi = this.activeOnInterrupt;
      this.stop();
      notifyUi?.();
    }
  }

  /**
   * Called first thing inside a tap. A context that ran and was then taken away (state 'interrupted'/'suspended' - the other app still
   * holds the sound, or iOS parked it) is thrown away, and getContext() then builds a new one right here in the tap, which is where iOS
   * starts one running. Waiting on the old one is what left tracks silent. A context that never ran is kept (it is just waiting for this tap).
   */
  private freshContextIfStale(): void {
    const ctx = this.audioCtx;
    if (!ctx) return;
    if (this.ctxHasRun && (ctx.state as string) !== 'running') {
      this.audioCtx = null;
      this.ctxHasRun = false;
      if (ctx.state !== 'closed') ctx.close().catch(() => {});
    }
  }

  /**
   * Waits - for a limited time - until the context is really running. resume() cannot be trusted on its own: on iOS it can answer "done"
   * while the state is still not 'running', and it can also never answer at all, so every wait is capped and the STATE is what counts.
   */
  private async waitUntilRunning(ctx: AudioContext, ms = CONTEXT_WAIT_MS): Promise<boolean> {
    const deadline = Date.now() + ms;
    while ((ctx.state as string) !== 'running' && Date.now() < deadline) {
      await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 100))]);
      if ((ctx.state as string) === 'running') break;
      await new Promise((r) => setTimeout(r, 50));
    }
    const running = (ctx.state as string) === 'running';
    if (running && ctx === this.audioCtx) this.ctxHasRun = true;
    return running;
  }

  /**
   * Waits for the context to be running before anything is scheduled on it, and returns null if it never got there in time - the caller
   * then tells the tester instead of starting a track into a context that cannot make sound (progress bar moving, nothing heard).
   */
  private async contextRunning(): Promise<AudioContext | null> {
    const ctx = this.getContext();
    return (await this.waitUntilRunning(ctx)) ? ctx : null;
  }

  /** Writes one line to the usage log saying a tap gave up, with what the phone was doing, so the next report is evidence not a guess. No names, no ids beyond the usual device id. */
  private reportStuck(): void {
    try {
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      const ios = /OS (\d+)[_.](\d+)/.exec(ua);
      const homeScreen = typeof window !== 'undefined' && (((window.matchMedia?.('(display-mode: standalone)')?.matches) ?? false) || (navigator as any).standalone === true);
      logTrackEvent('audio_stuck', JSON.stringify({
        state: this.audioCtx?.state ?? 'none',
        ran: this.ctxHasRun,
        silentClip: this.keeperResult,
        homeScreen,
        ios: ios ? `${ios[1]}.${ios[2]}` : null,
      }));
    } catch {
      // A failed report must never break playback
    }
  }

  /**
   * Real PCM analysis: waveform peaks from the decoded samples, and intro/drop/outro located from
   * the audio's energy (see audioAnalyzer.ts). No fixed splits.
   */
  public analyzeAudio(buffer: AudioBuffer): TrackAudioAnalysis {
    const duration = buffer.duration;

    // Waveform peaks - dense enough to read as a continuous DJ-style waveform, not a sparse bar chart
    const numBars = 150;
    const { waveformPeaks, bandPeaks } = analyzeBuffer(buffer, numBars);

    const segments = detectSections(buffer);
    return {
      duration,
      waveformPeaks,
      bandPeaks,
      detectedDropTime: segments.drop.start,
      segments,
      isFullTrack: duration >= 60
    };
  }

  /**
   * Re-analyzes just one measured section (intro/drop/outro) of an already-decoded preview, at
   * the same bar resolution as the full track - a waveform zoomed to that section's own real
   * samples, so each section looks distinct and changes when switching between them, instead of
   * the same full-track shape with only the playhead moving.
   */
  public async getSegmentWaveform(url: string, phase: AuditionPhase, section: Section, numBars = 90): Promise<WaveformAnalysis> {
    const cacheKey = `${url}::${phase}`;
    const cached = this.segmentWaveformCache.get(cacheKey);
    if (cached) return cached;
    const buffer = await this.fetchAndDecodeAudio(url);
    const result = analyzeBuffer(buffer, numBars, { startSec: section.start, endSec: section.start + section.duration });
    this.segmentWaveformCache.set(cacheKey, result);
    return result;
  }

  /**
   * Retrieves or analyzes the track audio
   */
  /** Decodes and analyzes a preview. Rejects if the audio can't be loaded; nothing is made up instead. */
  public async getTrackAnalysis(url: string): Promise<TrackAudioAnalysis> {
    if (this.analysisCache.has(url)) {
      return this.analysisCache.get(url)!;
    }

    while (this.analysisQueueActive >= this.analysisQueueLimit || this.explicitPlayPending) {
      await new Promise<void>((resolve) => this.analysisQueueWaiters.push(resolve));
      // The cache may already hold the answer by the time this waiter is released.
      if (this.analysisCache.has(url)) return this.analysisCache.get(url)!;
    }
    this.analysisQueueActive++;

    try {
      const buffer = await this.fetchAndDecodeAudio(url);
      const analysis = this.analyzeAudio(buffer);
      this.analysisCache.set(url, analysis);
      this.waveformCache.set(url, analysis.waveformPeaks);
      return analysis;
    } finally {
      this.analysisQueueActive--;
      this.wakeAnalysisQueueWaiters();
    }
  }

  /** Wakes every waiting background prefetch so each can re-check whether it's now clear to run. */
  private wakeAnalysisQueueWaiters(): void {
    const waiters = this.analysisQueueWaiters;
    this.analysisQueueWaiters = [];
    waiters.forEach((resolve) => resolve());
  }

  /** Marks an explicit tap-to-play as in flight, pausing new background prefetches until it clears. */
  private beginExplicitPlay(): void {
    this.explicitPlayPending = true;
  }

  private endExplicitPlay(): void {
    this.explicitPlayPending = false;
    this.wakeAnalysisQueueWaiters();
  }

  public async fetchAndDecodeAudio(url: string): Promise<AudioBuffer> {
    if (this.bufferCache.has(url)) {
      return this.bufferCache.get(url)!;
    }
    // A waveform prefetch and an explicit tap-to-play can both ask for the same URL before either
    // finishes; share the one in-flight request instead of fetching and decoding it twice.
    const pending = this.pendingFetches.get(url);
    if (pending) return pending;

    const promise = (async () => {
      // Deezer's CDN doesn't allow cross-origin fetches, so a direct request always fails first -
      // going straight through our own proxy skips that guaranteed round trip.
      const proxyUrl = `/api/audio-proxy?url=${encodeURIComponent(url)}`;
      const proxyRes = await fetch(proxyUrl);
      if (!proxyRes.ok) {
        throw new Error(`Proxy HTTP ${proxyRes.status}`);
      }
      const arrayBuffer = await proxyRes.arrayBuffer();

      const ctx = this.getContext();
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
      this.bufferCache.set(url, audioBuffer);
      return audioBuffer;
    })();

    this.pendingFetches.set(url, promise);
    try {
      return await promise;
    } finally {
      this.pendingFetches.delete(url);
    }
  }

  public stop(): void {
    if (this.timerId !== null) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
    if (this.animFrameId !== null) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }

    if (this.activeHtmlAudio) {
      try {
        this.activeHtmlAudio.pause();
        this.activeHtmlAudio.currentTime = 0;
      } catch (e) {}
      this.activeHtmlAudio = null;
    }

    this.activeSources.forEach(source => {
      try {
        source.stop();
      } catch (e) {
        // Source might already be stopped
      }
      try {
        source.disconnect();
      } catch (e) {}
    });
    this.activeSources = [];

    this.activeFilterNodes.forEach(node => {
      try { node.disconnect(); } catch (e) {}
    });
    this.activeFilterNodes = [];

    this.activeGainNodes.forEach(node => {
      try { node.disconnect(); } catch (e) {}
    });
    this.activeGainNodes = [];

    this.isPlayingBlend = false;
    this.isPlayingAudition = false;
    this.playGen++;
    this.releaseAudioSession();
    this.activeOnInterrupt = null;
    // Invalidate the token on the object itself, not just this reference to it - a source we just
    // called .stop() on above still fires 'onended' asynchronously, and its closure holds its own
    // reference to this same state object. Without this, that stale event's token check would still
    // pass and it could wrongly call stop() again on whatever plays next.
    if (this.activeClip) this.activeClip.activeSourceToken = null;
    this.activeClip = null;
  }

  public getIsPlayingBlend(): boolean {
    return this.isPlayingBlend;
  }

  public getIsPlayingAudition(): boolean {
    return this.isPlayingAudition;
  }

  private createEQFilterTree(ctx: AudioContext, eq: EQSettings = { lowKill: false, midKill: false, highKill: false }): { input: BiquadFilterNode; output: BiquadFilterNode } {
    // Low Shelf Filter (< 150 Hz)
    const lowFilter = ctx.createBiquadFilter();
    lowFilter.type = 'lowshelf';
    lowFilter.frequency.value = 150;
    lowFilter.gain.value = eq.lowKill ? -40 : 0;

    // Mid Peaking Filter (150 Hz - 2500 Hz)
    const midFilter = ctx.createBiquadFilter();
    midFilter.type = 'peaking';
    midFilter.frequency.value = 1000;
    midFilter.Q.value = 1;
    midFilter.gain.value = eq.midKill ? -40 : 0;

    // High Shelf Filter (> 2500 Hz)
    const highFilter = ctx.createBiquadFilter();
    highFilter.type = 'highshelf';
    highFilter.frequency.value = 2500;
    highFilter.gain.value = eq.highKill ? -40 : 0;

    // Connect chain: Low -> Mid -> High
    lowFilter.connect(midFilter);
    midFilter.connect(highFilter);

    this.activeFilterNodes.push(lowFilter, midFilter, highFilter);

    return { input: lowFilter, output: highFilter };
  }

  public async playTransitionPreview(
    trackAUrl: string | null,
    trackBUrl: string | null,
    options: TransitionPreviewOptions = {}
  ): Promise<void> {
    const {
      overlapSeconds = 5,
      pitchA = 0,
      pitchB = 0,
      nudgeA = 0,
      nudgeB = 0,
      eqA = { lowKill: false, midKill: false, highKill: false },
      eqB = { lowKill: false, midKill: false, highKill: false },
      onProgress,
      onEnded,
      onError
    } = options;

    if (!trackAUrl || !trackBUrl) {
      const err = "Audio stream unavailable for transition preview.";
      onError?.(err);
      throw new Error(err);
    }

    this.stop();

    try {
      const [bufferA, bufferB] = await Promise.all([
        this.fetchAndDecodeAudio(trackAUrl),
        this.fetchAndDecodeAudio(trackBUrl)
      ]);

      const ctx = this.getContext();
      this.isPlayingBlend = true;

      const rateA = 1 + (pitchA / 100);
      const rateB = 1 + (pitchB / 100);

      // Track A start time: last overlapSeconds of bufferA
      const durA = bufferA.duration;
      const rawStartA = Math.max(0, durA - (overlapSeconds * rateA));
      const startA = Math.min(rawStartA + (nudgeA / 1000), durA - 0.1);

      // Track B start time: from 0.0s
      const durB = bufferB.duration;
      const startB = Math.min(Math.max(0, nudgeB / 1000), durB - 0.1);

      // Create Sources
      const sourceA = ctx.createBufferSource();
      sourceA.buffer = bufferA;
      sourceA.playbackRate.value = rateA;

      const sourceB = ctx.createBufferSource();
      sourceB.buffer = bufferB;
      sourceB.playbackRate.value = rateB;

      // Create EQ Trees
      const eqTreeA = this.createEQFilterTree(ctx, eqA);
      const eqTreeB = this.createEQFilterTree(ctx, eqB);

      // Create Gain Nodes for equal-power crossfade
      const gainA = ctx.createGain();
      const gainB = ctx.createGain();

      sourceA.connect(eqTreeA.input);
      eqTreeA.output.connect(gainA);
      gainA.connect(ctx.destination);

      sourceB.connect(eqTreeB.input);
      eqTreeB.output.connect(gainB);
      gainB.connect(ctx.destination);

      this.activeSources.push(sourceA, sourceB);
      this.activeGainNodes.push(gainA, gainB);

      const now = ctx.currentTime;

      // Equal-power crossfade linear ramp over overlapSeconds
      gainA.gain.setValueAtTime(1, now);
      gainA.gain.linearRampToValueAtTime(0, now + overlapSeconds);

      gainB.gain.setValueAtTime(0, now);
      gainB.gain.linearRampToValueAtTime(1, now + overlapSeconds);

      sourceA.start(now, startA, overlapSeconds * rateA);
      sourceB.start(now, startB, overlapSeconds * rateB);

      const startTimeMs = performance.now();
      const updateProgress = () => {
        const elapsedSec = (performance.now() - startTimeMs) / 1000;
        const progress = Math.min(1, elapsedSec / overlapSeconds);
        const remaining = Math.max(0, overlapSeconds - elapsedSec);

        onProgress?.(progress, remaining);

        if (elapsedSec < overlapSeconds && this.isPlayingBlend) {
          this.animFrameId = requestAnimationFrame(updateProgress);
        }
      };

      this.animFrameId = requestAnimationFrame(updateProgress);

      this.timerId = window.setTimeout(() => {
        this.stop();
        onEnded?.();
      }, overlapSeconds * 1000);

    } catch (err: any) {
      this.stop();
      const errorMsg = err.message || "Audio stream unavailable for transition preview.";
      onError?.(errorMsg);
      throw err;
    }
  }

  public async playSoloDeck(
    url: string | null,
    options: {
      pitch?: number;
      nudge?: number;
      eq?: EQSettings;
      onEnded?: () => void;
      onError?: (errorMsg: string) => void;
    } = {}
  ): Promise<void> {
    const { pitch = 0, nudge = 0, eq = { lowKill: false, midKill: false, highKill: false }, onEnded, onError } = options;

    if (!url) {
      const err = "Audio stream unavailable for solo preview.";
      onError?.(err);
      return;
    }

    this.stop();
    // Claimed inside the tap itself - see claimAudioSession(). Anything after an await is too late.
    const gen = this.playGen;
    this.claimAudioSession();
    this.freshContextIfStale();
    this.getContext();
    // Set before any waiting, so leaving the app while a track is still loading also resets the screen.
    this.activeOnInterrupt = () => onError?.(INTERRUPTED_MSG);

    try {
      const buffer = await this.fetchAndDecodeAudio(url);
      if (gen !== this.playGen) return;
      const ctx = await this.contextRunning();
      if (gen !== this.playGen) return;
      if (!ctx) { this.reportStuck(); this.stop(); onError?.(HELD_MSG); return; }
      this.isPlayingAudition = true;

      const rate = 1 + (pitch / 100);
      const startOffset = Math.min(Math.max(0, nudge / 1000), buffer.duration - 0.1);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;

      const eqTree = this.createEQFilterTree(ctx, eq);
      const gain = ctx.createGain();

      source.connect(eqTree.input);
      eqTree.output.connect(gain);
      gain.connect(ctx.destination);

      this.activeSources = [source];
      this.activeGainNodes = [gain];

      const now = ctx.currentTime;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(1, now + 0.05);

      source.start(now, startOffset);

      source.onended = () => {
        if (this.isPlayingAudition) {
          this.stop();
          onEnded?.();
        }
      };
    } catch (err: any) {
      this.stop();
      const errorMsg = err.message || "Audio stream unavailable for solo preview.";
      onError?.(errorMsg);
    }
  }

  private playHtmlAudioFallback(
    url: string,
    options: SmartAuditionOptions = {}
  ): void {
    const { onProgress, onEnded, onError } = options;
    try {
      this.isPlayingAudition = true;
      // Try direct first, fallback to proxy
      const audio = new Audio(url);
      this.activeHtmlAudio = audio;

      audio.onplay = () => {
        onProgress?.(null, 0);
      };

      audio.ontimeupdate = () => {
        if (!this.isPlayingAudition || !audio.duration) return;
        const progress = audio.currentTime / audio.duration;
        onProgress?.(null, Math.min(1, progress));
      };

      audio.onended = () => {
        this.stop();
        onEnded?.();
      };

      audio.onerror = () => {
        // Retry through backend audio proxy
        const proxyUrl = `/api/audio-proxy?url=${encodeURIComponent(url)}`;
        const fallback = new Audio(proxyUrl);
        this.activeHtmlAudio = fallback;

        fallback.onplay = () => onProgress?.(null, 0);
        fallback.ontimeupdate = () => {
          if (!this.isPlayingAudition || !fallback.duration) return;
          const progress = fallback.currentTime / fallback.duration;
          onProgress?.(null, Math.min(1, progress));
        };
        fallback.onended = () => {
          this.stop();
          onEnded?.();
        };
        fallback.onerror = () => {
          this.stop();
          onError?.("Unable to stream audio preview.");
        };
        fallback.play().catch(() => {
          this.stop();
          onError?.("Audio playback was blocked by browser. Click to interact.");
        });
      };

      audio.play().catch(() => {
        // Fallback to proxy on play rejection
        const proxyUrl = `/api/audio-proxy?url=${encodeURIComponent(url)}`;
        const fallback = new Audio(proxyUrl);
        this.activeHtmlAudio = fallback;
        fallback.play().catch(e => {
          this.stop();
          onError?.("Audio playback requires user interaction.");
        });
      });
    } catch (e: any) {
      this.stop();
      onError?.("Audio stream unavailable.");
    }
  }

  /**
   * Play a dedicated segment (Intro ~30s, Drop ~30s from detected drop, Outro ~last 30s)
   */
  public async playSegment(
    url: string | null,
    phase: AuditionPhase,
    options: {
      onProgress?: (phase: AuditionPhase, progress: number, currentTime: number, duration: number) => void;
      onEnded?: () => void;
      onError?: (errorMsg: string) => void;
    } = {}
  ): Promise<void> {
    const { onProgress, onEnded, onError } = options;
    if (!url) {
      onError?.("Audio stream unavailable.");
      return;
    }

    this.stop();
    // Claimed inside the tap itself - see claimAudioSession(). Anything after an await is too late.
    const gen = this.playGen;
    this.claimAudioSession();
    this.freshContextIfStale();
    this.getContext();
    // Set before any waiting, so leaving the app while a track is still loading also resets the screen.
    this.activeOnInterrupt = () => onError?.(INTERRUPTED_MSG);

    let buffer: AudioBuffer;
    let segment: TrackSections[AuditionPhase];
    this.beginExplicitPlay();
    try {
      buffer = await this.fetchAndDecodeAudio(url);
      const analysis = this.analyzeAudio(buffer);
      this.analysisCache.set(url, analysis);
      this.waveformCache.set(url, analysis.waveformPeaks);
      segment = analysis.segments[phase];
    } catch (err: any) {
      console.warn("Audio analysis failed:", err);
      onError?.("Couldn't analyze this preview's audio, so its sections can't be located.");
      return;
    } finally {
      this.endExplicitPlay();
    }
    if (!segment) {
      onError?.(phase === 'intro'
        ? "No intro in this preview: its loudest part starts right away."
        : "No outro in this preview: its loudest part runs to the end.");
      return;
    }

    try {
      if (gen !== this.playGen) return;
      const ctx = await this.contextRunning();
      if (gen !== this.playGen) return;
      if (!ctx) { this.reportStuck(); this.stop(); onError?.(HELD_MSG); return; }
      this.isPlayingAudition = true;

      this.activeClip = {
        buffer,
        clipStart: segment.start,
        clipDuration: segment.duration,
        fullDuration: buffer.duration,
        offsetSeconds: 0,
        isPaused: false,
        activeSourceToken: null,
        onProgress: (progress, currentTime, duration) => onProgress?.(phase, progress, currentTime, duration),
        onEnded,
        onError,
      };
      this.startActiveClipSource(0);
    } catch (err: any) {
      console.warn("Audio segment playback failed:", err);
      this.stop();
      onError?.("Segment playback failed.");
    }
  }

  public async playSmartAudition(
    url: string | null,
    options: SmartAuditionOptions = {}
  ): Promise<void> {
    const { onProgress, onEnded, onError } = options;

    if (!url) {
      const err = "Audio stream unavailable for preview.";
      onError?.(err);
      return;
    }

    this.stop();
    // Both of these have to happen inside the tap itself, before the fetch/decode below: iOS only
    // hands over the audio output to a gesture, and anything after an await is no longer one.
    const gen = this.playGen;
    this.claimAudioSession();
    this.freshContextIfStale();
    this.getContext();
    // Set before any waiting, so leaving the app while a track is still loading also resets the screen.
    this.activeOnInterrupt = () => onError?.(INTERRUPTED_MSG);

    try {
      this.beginExplicitPlay();
      let buffer: AudioBuffer;
      let analysis: TrackAudioAnalysis;
      try {
        buffer = await this.fetchAndDecodeAudio(url);
        analysis = this.analyzeAudio(buffer);
        this.analysisCache.set(url, analysis);
        this.waveformCache.set(url, analysis.waveformPeaks);
      } finally {
        this.endExplicitPlay();
      }

      if (gen !== this.playGen) return;
      const ctx = await this.contextRunning();
      if (gen !== this.playGen) return;
      if (!ctx) { this.reportStuck(); this.stop(); onError?.(HELD_MSG); return; }
      this.isPlayingAudition = true;

      // Play through the track's real analyzed segments, loudest part FIRST: Drop -> Intro -> Outro.
      // A Deezer preview is a 30-second excerpt nobody chose for us, and the "intro" is simply
      // whatever sits before its loudest stretch - so leading with it meant a DJ's first impression
      // of a high-energy match was its quietest few seconds, next to a 9/10 badge. They trust what
      // they hear, not the number, so the drop goes first. The buttons below stay in track order.
      const segments = (['drop', 'intro', 'outro'] as const)
        .map((phase) => ({ phase, section: analysis.segments[phase] }))
        .filter((s): s is { phase: AuditionPhase; section: NonNullable<TrackSections[AuditionPhase]> } => s.section !== null)
        .map(({ phase, section }) => ({ phase, start: section.start, duration: Math.min(phase === 'drop' ? 30 : 25, section.duration) }));

      let segIdx = 0;

      const playNextSegment = () => {
        if (segIdx >= segments.length || !this.isPlayingAudition) {
          this.stop();
          onEnded?.();
          return;
        }

        const seg = segments[segIdx];
        segIdx++;

        const source = ctx.createBufferSource();
        source.buffer = buffer;

        const gain = ctx.createGain();
        source.connect(gain);
        gain.connect(ctx.destination);

        this.activeSources = [source];
        this.activeGainNodes = [gain];

        const now = ctx.currentTime;
        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(1, now + 0.05);
        gain.gain.setValueAtTime(1, now + seg.duration - 0.05);
        gain.gain.linearRampToValueAtTime(0, now + seg.duration);

        source.start(now, seg.start, seg.duration);

        const startTimeMs = performance.now();
        const updateProg = () => {
          const elapsedSec = (performance.now() - startTimeMs) / 1000;
          const progress = Math.min(1, elapsedSec / seg.duration);
          const currentTime = seg.start + elapsedSec;

          onProgress?.(seg.phase, progress, currentTime, buffer.duration);

          if (elapsedSec < seg.duration && this.isPlayingAudition) {
            this.animFrameId = requestAnimationFrame(updateProg);
          }
        };

        this.animFrameId = requestAnimationFrame(updateProg);

        this.timerId = window.setTimeout(() => {
          playNextSegment();
        }, seg.duration * 1000);
      };

      playNextSegment();

    } catch (err: any) {
      console.warn("WebAudio decoding failed, seamlessly falling back to HTML5 audio:", err);
      this.playHtmlAudioFallback(url, options);
    }
  }

  /**
   * Plays a track continuously from start to end without segment skips (for the searched reference track)
   */
  /**
   * Starts (or restarts, after a seek/resume) the WebAudio source for the current continuous
   * playback at `offsetSeconds` into the buffer. Web Audio has no native seek - the only way to
   * change position is to stop the old source and start a new one at the desired offset - so this
   * is the one place that actually creates a source, reused by play/seek/resume alike.
   */
  private startActiveClipSource(offsetSeconds: number): void {
    const state = this.activeClip;
    if (!state) return;
    const ctx = this.getContext();

    if (this.animFrameId !== null) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
    this.activeSources.forEach((s) => { try { s.stop(); } catch {} try { s.disconnect(); } catch {} });
    this.activeGainNodes.forEach((g) => { try { g.disconnect(); } catch {} });

    const source = ctx.createBufferSource();
    source.buffer = state.buffer;
    const gain = ctx.createGain();
    source.connect(gain);
    gain.connect(ctx.destination);
    this.activeSources = [source];
    this.activeGainNodes = [gain];

    const now = ctx.currentTime;
    const remaining = Math.max(0, state.clipDuration - offsetSeconds);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + Math.min(0.08, remaining / 2));
    // Micro fade-out right at the clip's own end, so a bounded segment doesn't click when it stops.
    if (remaining > 0.16) {
      gain.gain.setValueAtTime(1, now + remaining - 0.08);
      gain.gain.linearRampToValueAtTime(0, now + remaining);
    }
    source.start(now, state.clipStart + offsetSeconds, remaining);

    state.offsetSeconds = offsetSeconds;
    state.isPaused = false;
    const startPerf = performance.now();
    // A source we deliberately replace (seek/pause) also fires 'onended' - this token lets that
    // stale event tell it's no longer the active one and skip reporting a real "track ended".
    const sourceToken = {};
    state.activeSourceToken = sourceToken;

    const updateProg = () => {
      if (state.activeSourceToken !== sourceToken) return;
      const elapsed = (performance.now() - startPerf) / 1000;
      const posInClip = Math.min(state.clipDuration, offsetSeconds + elapsed);
      const progress = state.clipDuration > 0 ? Math.min(1, posInClip / state.clipDuration) : 0;
      state.onProgress?.(progress, state.clipStart + posInClip, state.fullDuration);
      if (posInClip < state.clipDuration && this.isPlayingAudition) {
        this.animFrameId = requestAnimationFrame(updateProg);
      }
    };
    this.animFrameId = requestAnimationFrame(updateProg);

    source.onended = () => {
      if (state.activeSourceToken === sourceToken && this.isPlayingAudition) {
        this.stop();
        state.onEnded?.();
      }
    };
  }

  /** Jumps the active clip (whole preview, or a single intro/drop/outro segment) to `ratio` (0-1)
   *  of its own length - works whether playing or paused. No-ops if nothing is loaded. */
  public seekActiveClip(ratio: number): void {
    const state = this.activeClip;
    if (!state) return;
    const target = Math.max(0, Math.min(1, ratio)) * state.clipDuration;
    if (state.isPaused) {
      state.offsetSeconds = target;
      state.onProgress?.(state.clipDuration > 0 ? target / state.clipDuration : 0, state.clipStart + target, state.fullDuration);
    } else {
      this.startActiveClipSource(target);
    }
  }

  public pauseActiveClip(): void {
    const state = this.activeClip;
    if (!state || state.isPaused) return;
    // Freeze at whatever position it had reached, then stop the source without tearing down the
    // whole engine (this.stop() would also clear activeClip and the UI's playback state).
    state.isPaused = true;
    state.activeSourceToken = null;
    if (this.animFrameId !== null) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
    this.activeSources.forEach((s) => { try { s.stop(); } catch {} try { s.disconnect(); } catch {} });
    this.activeGainNodes.forEach((g) => { try { g.disconnect(); } catch {} });
    this.activeSources = [];
    this.activeGainNodes = [];
    this.releaseAudioSession();
  }

  public resumeActiveClip(): void {
    const state = this.activeClip;
    if (!state || !state.isPaused) return;
    const gen = this.playGen;
    this.claimAudioSession();
    this.freshContextIfStale();
    const ctx = this.getContext();
    if ((ctx.state as string) === 'running') {
      this.ctxHasRun = true;
      this.startActiveClipSource(state.offsetSeconds);
      return;
    }
    // The phone has not handed the sound back yet: wait (a limited time) instead of starting into silence.
    void this.waitUntilRunning(ctx).then((ok) => {
      if (gen !== this.playGen || this.activeClip !== state || !state.isPaused) return;
      if (ok) { this.startActiveClipSource(state.offsetSeconds); return; }
      this.reportStuck();
      const tell = state.onError;
      this.stop();
      tell?.(HELD_MSG);
    });
  }

  public isActiveClipPaused(): boolean {
    return this.activeClip?.isPaused ?? false;
  }

  public async playContinuousTrack(
    url: string | null,
    options: {
      onProgress?: (progress: number, currentTime: number, duration: number) => void;
      onEnded?: () => void;
      onError?: (errorMsg: string) => void;
      /** Where to start, 0-1 of the clip - set when playback begins from a tap on the waveform. */
      startRatio?: number;
    } = {}
  ): Promise<void> {
    const { onProgress, onEnded, onError, startRatio = 0 } = options;

    if (!url) {
      const err = "Audio stream unavailable for reference playback.";
      onError?.(err);
      return;
    }

    this.stop();
    // Claimed inside the tap itself - see claimAudioSession(). Anything after an await is too late.
    const gen = this.playGen;
    this.claimAudioSession();
    this.freshContextIfStale();
    this.getContext();
    // Set before any waiting, so leaving the app while a track is still loading also resets the screen.
    this.activeOnInterrupt = () => onError?.(INTERRUPTED_MSG);

    try {
      this.beginExplicitPlay();
      let buffer: AudioBuffer;
      try {
        buffer = await this.fetchAndDecodeAudio(url);
      } finally {
        this.endExplicitPlay();
      }
      if (gen !== this.playGen) return;
      const ctx = await this.contextRunning();
      if (gen !== this.playGen) return;
      if (!ctx) { this.reportStuck(); this.stop(); onError?.(HELD_MSG); return; }
      this.isPlayingAudition = true;

      this.activeClip = {
        buffer,
        clipStart: 0,
        clipDuration: buffer.duration,
        fullDuration: buffer.duration,
        offsetSeconds: 0,
        isPaused: false,
        activeSourceToken: null,
        onProgress,
        onEnded,
        onError,
      };
      this.startActiveClipSource(Math.max(0, Math.min(1, startRatio)) * buffer.duration);
    } catch (err: any) {
      console.warn("WebAudio playback failed, falling back to HTML5 audio:", err);
      try {
        this.isPlayingAudition = true;
        const audio = new Audio(url);
        this.activeHtmlAudio = audio;

        audio.ontimeupdate = () => {
          if (!this.isPlayingAudition || !audio.duration) return;
          const progress = audio.currentTime / audio.duration;
          onProgress?.(progress, audio.currentTime, audio.duration);
        };

        audio.onended = () => {
          this.stop();
          onEnded?.();
        };

        audio.onerror = () => {
          const proxyUrl = `/api/audio-proxy?url=${encodeURIComponent(url)}`;
          const fallback = new Audio(proxyUrl);
          this.activeHtmlAudio = fallback;
          fallback.ontimeupdate = () => {
            if (!this.isPlayingAudition || !fallback.duration) return;
            onProgress?.(fallback.currentTime / fallback.duration, fallback.currentTime, fallback.duration);
          };
          fallback.onended = () => {
            this.stop();
            onEnded?.();
          };
          fallback.onerror = () => {
            this.stop();
            onError?.("Unable to stream reference audio.");
          };
          fallback.play().catch(() => {
            this.stop();
            onError?.("Audio playback was blocked by browser. Click to interact.");
          });
        };

        audio.play().catch(() => {
          const proxyUrl = `/api/audio-proxy?url=${encodeURIComponent(url)}`;
          const fallback = new Audio(proxyUrl);
          this.activeHtmlAudio = fallback;
          fallback.play().catch(() => {
            this.stop();
            onError?.("Audio playback requires user interaction.");
          });
        });
      } catch (e: any) {
        this.stop();
        onError?.("Audio stream unavailable.");
      }
    }
  }
}

export const audioEngine = new AudioEngine();
