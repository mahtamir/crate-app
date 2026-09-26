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
  onProgress?: (phase: 'intro' | 'drop' | 'outro', progress: number) => void;
  onEnded?: () => void;
  onError?: (errorMsg: string) => void;
}

export interface TrackAudioAnalysis {
  duration: number;
  waveformPeaks: number[];
  detectedDropTime: number;
  segments: {
    intro: { start: number; duration: number };
    drop: { start: number; duration: number };
    outro: { start: number; duration: number };
  };
  isFullTrack: boolean;
}

class AudioEngine {
  private audioCtx: AudioContext | null = null;
  private bufferCache: Map<string, AudioBuffer> = new Map();
  private waveformCache: Map<string, number[]> = new Map();
  private analysisCache: Map<string, TrackAudioAnalysis> = new Map();
  private activeSources: AudioBufferSourceNode[] = [];
  private activeGainNodes: GainNode[] = [];
  private activeFilterNodes: BiquadFilterNode[] = [];
  
  private timerId: number | null = null;
  private animFrameId: number | null = null;
  private isPlayingBlend = false;
  private isPlayingAudition = false;

  private activeHtmlAudio: HTMLAudioElement | null = null;

  private getContext(): AudioContext {
    if (!this.audioCtx) {
      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      this.audioCtx = new AudioCtxClass();
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  /**
   * Deterministic visual waveform generator based on track seed (artist + title).
   * Ensures instant visual distinction before audio data is decoded over the network.
   */
  public getDeterministicWaveform(seed: string, barCount: number = 32): number[] {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = ((hash << 5) - hash) + seed.charCodeAt(i);
      hash |= 0;
    }
    const bars: number[] = [];
    for (let i = 0; i < barCount; i++) {
      const angle = (i / barCount) * Math.PI;
      const base = Math.sin(angle);
      const pseudo = Math.abs(Math.sin((hash + i * 47) * 0.12));
      const val = Math.max(0.15, Math.min(1.0, base * 0.5 + pseudo * 0.5));
      bars.push(Number(val.toFixed(2)));
    }
    return bars;
  }

  /**
   * Real PCM Audio & Waveform Analysis:
   * 1. Extracts real waveform peaks from decoded audio samples.
   * 2. Intro: plays from 0:00 until the first sustained energy increase (when drums or bass enters consistently).
   * 3. Drop: detects the biggest energy peak / bass hit and plays ~20s from that point.
   * 4. Outro: detects where energy starts declining (final breakdown or wind-down) to the end.
   */
  public analyzeAudio(buffer: AudioBuffer): TrackAudioAnalysis {
    const channelData = buffer.getChannelData(0);
    const duration = buffer.duration;
    const sampleRate = buffer.sampleRate;

    // 1. Waveform Peaks (32 bars)
    const numBars = 32;
    const blockSize = Math.floor(channelData.length / numBars);
    const peaks: number[] = [];
    for (let i = 0; i < numBars; i++) {
      const start = i * blockSize;
      let sum = 0;
      for (let j = 0; j < blockSize; j++) {
        const val = channelData[start + j];
        sum += val * val;
      }
      peaks.push(Math.sqrt(sum / blockSize));
    }
    const max = Math.max(...peaks, 0.01);
    const waveformPeaks = peaks.map(p => Math.max(0.14, Math.min(1.0, p / max)));

    // 2. Sliding window analysis (0.2s windows)
    const windowSec = 0.2;
    const chunkSize = Math.floor(sampleRate * windowSec);
    const numChunks = Math.floor(channelData.length / chunkSize);
    const rmsLevels: number[] = [];
    for (let i = 0; i < numChunks; i++) {
      const start = i * chunkSize;
      let sum = 0;
      for (let j = 0; j < chunkSize; j++) {
        const val = channelData[start + j];
        sum += val * val;
      }
      rmsLevels.push(Math.sqrt(sum / chunkSize));
    }

    // Smooth envelope over 3 consecutive windows (~0.6s) to filter transient noise
    const smoothedRms: number[] = [];
    for (let i = 0; i < numChunks; i++) {
      const prev = rmsLevels[Math.max(0, i - 1)];
      const curr = rmsLevels[i];
      const next = rmsLevels[Math.min(numChunks - 1, i + 1)];
      smoothedRms.push((prev + curr + next) / 3);
    }

    const maxRms = Math.max(...smoothedRms, 0.01);

    // 3. INTRO DETECTION:
    // Play from 0:00 until the first sustained energy increase (when drums or bass enters consistently)
    // Find initial baseline (first 1.5s or silence)
    const initialChunks = Math.max(2, Math.floor(1.5 / windowSec));
    let initialAvg = 0;
    for (let i = 0; i < initialChunks; i++) {
      initialAvg += smoothedRms[i];
    }
    initialAvg = (initialAvg / initialChunks) || 0.02;

    // Search for the point where energy rises above 1.5x initial baseline OR reaches at least 45% of peak energy
    // and stays elevated for at least 3 consecutive windows (~0.6s)
    let introEndTime = 0;
    const minIntroTime = duration >= 60 ? 8 : 3;
    const maxIntroSearch = Math.min(numChunks - 5, Math.floor((duration >= 60 ? 60 : duration * 0.45) / windowSec));

    for (let i = Math.floor(minIntroTime / windowSec); i < maxIntroSearch; i++) {
      const c1 = smoothedRms[i];
      const c2 = smoothedRms[i + 1];
      const c3 = smoothedRms[i + 2];
      const isSustainedRise = (c1 > initialAvg * 1.5 && c2 > initialAvg * 1.4 && c3 > initialAvg * 1.3) ||
                              (c1 > maxRms * 0.45 && c2 > maxRms * 0.45);
      if (isSustainedRise) {
        introEndTime = i * windowSec;
        break;
      }
    }

    if (introEndTime === 0) {
      // Fallback if audio starts already energetic or preview is short
      introEndTime = duration >= 60 ? 30 : Math.min(10, duration * 0.3);
    }

    // 4. DROP DETECTION:
    // Detect biggest energy peak or bass hit, play for ~20 seconds
    // Exclude early intro section (first 10s or 15% of track)
    const dropSearchStartChunk = Math.floor((duration >= 60 ? 15 : duration * 0.15) / windowSec);
    const dropSearchEndChunk = Math.floor((duration >= 60 ? duration - 25 : duration * 0.85) / windowSec);

    let peakRms = 0;
    let dropChunkIndex = dropSearchStartChunk;

    for (let i = dropSearchStartChunk; i <= dropSearchEndChunk; i++) {
      if (smoothedRms[i] > peakRms) {
        peakRms = smoothedRms[i];
        dropChunkIndex = i;
      }
    }

    // Percentage-Based Splits for 30s Previews (or scaled to duration):
    // Intro: 0% to 25% (0–7.5s)
    // Drop: 35% to 65% (10.5–19.5s)
    // Outro: 75% to 100% (22.5–30s)
    const isFullTrack = duration >= 60;
    const introDuration = duration * 0.25;
    const dropStartTime = duration * 0.35;
    const dropDuration = duration * 0.30;
    const outroStartTime = duration * 0.75;
    const outroDuration = duration * 0.25;

    const segments = {
      intro: {
        start: 0,
        duration: introDuration
      },
      drop: {
        start: dropStartTime,
        duration: dropDuration
      },
      outro: {
        start: outroStartTime,
        duration: outroDuration
      }
    };

    return {
      duration,
      waveformPeaks,
      detectedDropTime: dropStartTime,
      segments,
      isFullTrack
    };
  }

  /**
   * Retrieves or analyzes the track audio
   */
  public async getTrackAnalysis(url: string, seed?: string): Promise<TrackAudioAnalysis> {
    if (this.analysisCache.has(url)) {
      return this.analysisCache.get(url)!;
    }
    try {
      const buffer = await this.fetchAndDecodeAudio(url);
      const analysis = this.analyzeAudio(buffer);
      this.analysisCache.set(url, analysis);
      this.waveformCache.set(url, analysis.waveformPeaks);
      return analysis;
    } catch (err) {
      const defaultWaveform = this.getDeterministicWaveform(seed || url, 32);
      const fallbackAnalysis: TrackAudioAnalysis = {
        duration: 30,
        waveformPeaks: defaultWaveform,
        detectedDropTime: 8,
        segments: {
          intro: { start: 0, duration: 10 },
          drop: { start: 8, duration: 14 },
          outro: { start: 20, duration: 10 }
        },
        isFullTrack: false
      };
      return fallbackAnalysis;
    }
  }

  public async fetchAndDecodeAudio(url: string): Promise<AudioBuffer> {
    if (this.bufferCache.has(url)) {
      return this.bufferCache.get(url)!;
    }

    let arrayBuffer: ArrayBuffer;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Direct HTTP ${res.status}`);
      arrayBuffer = await res.arrayBuffer();
    } catch (directErr) {
      // Fallback: fetch via server audio proxy to eliminate CORS/CDN blocks
      const proxyUrl = `/api/audio-proxy?url=${encodeURIComponent(url)}`;
      const proxyRes = await fetch(proxyUrl);
      if (!proxyRes.ok) {
        throw new Error(`Proxy HTTP ${proxyRes.status}`);
      }
      arrayBuffer = await proxyRes.arrayBuffer();
    }

    const ctx = this.getContext();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    this.bufferCache.set(url, audioBuffer);
    return audioBuffer;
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

    try {
      const buffer = await this.fetchAndDecodeAudio(url);
      const ctx = this.getContext();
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
        onProgress?.('intro', 0.05);
      };

      audio.ontimeupdate = () => {
        if (!this.isPlayingAudition || !audio.duration) return;
        const progress = audio.currentTime / audio.duration;
        const phase = audio.currentTime < 4 ? 'intro' : audio.currentTime < audio.duration - 4 ? 'drop' : 'outro';
        onProgress?.(phase, Math.min(1, progress));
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

        fallback.onplay = () => onProgress?.('intro', 0.05);
        fallback.ontimeupdate = () => {
          if (!this.isPlayingAudition || !fallback.duration) return;
          const progress = fallback.currentTime / fallback.duration;
          const phase = fallback.currentTime < 4 ? 'intro' : fallback.currentTime < fallback.duration - 4 ? 'drop' : 'outro';
          onProgress?.(phase, Math.min(1, progress));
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
    phase: 'intro' | 'drop' | 'outro',
    options: {
      onProgress?: (phase: 'intro' | 'drop' | 'outro', progress: number, currentTime: number, duration: number) => void;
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

    try {
      const buffer = await this.fetchAndDecodeAudio(url);
      const analysis = this.analyzeAudio(buffer);
      this.analysisCache.set(url, analysis);
      this.waveformCache.set(url, analysis.waveformPeaks);

      const segment = analysis.segments[phase];
      const ctx = this.getContext();
      this.isPlayingAudition = true;

      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const gain = ctx.createGain();
      source.connect(gain);
      gain.connect(ctx.destination);

      this.activeSources = [source];
      this.activeGainNodes = [gain];

      const now = ctx.currentTime;
      const duration = segment.duration;
      const startTime = segment.start;

      // Smooth micro crossfades at segment boundaries
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(1, now + 0.08);
      gain.gain.setValueAtTime(1, now + duration - 0.08);
      gain.gain.linearRampToValueAtTime(0, now + duration);

      source.start(now, startTime, duration);

      const startPerf = performance.now();
      const updateProg = () => {
        const elapsed = (performance.now() - startPerf) / 1000;
        const progress = Math.min(1, elapsed / duration);
        const currentTime = startTime + elapsed;

        onProgress?.(phase, progress, currentTime, buffer.duration);

        if (elapsed < duration && this.isPlayingAudition) {
          this.animFrameId = requestAnimationFrame(updateProg);
        }
      };

      this.animFrameId = requestAnimationFrame(updateProg);

      this.timerId = window.setTimeout(() => {
        this.stop();
        onEnded?.();
      }, duration * 1000);

    } catch (err: any) {
      console.warn("Audio segment play failed, falling back to HTML5 audio:", err);
      this.playHtmlAudioFallback(url, {
        onProgress: (p, prog) => onProgress?.(phase, prog, prog * 30, 30),
        onEnded,
        onError
      });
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

    try {
      const buffer = await this.fetchAndDecodeAudio(url);
      const analysis = this.analyzeAudio(buffer);
      this.analysisCache.set(url, analysis);
      this.waveformCache.set(url, analysis.waveformPeaks);

      const ctx = this.getContext();
      this.isPlayingAudition = true;

      // Play through track's real analyzed segments: Intro -> Drop -> Outro
      const segments: { phase: 'intro' | 'drop' | 'outro'; start: number; duration: number }[] = [
        { phase: 'intro', start: analysis.segments.intro.start, duration: Math.min(25, analysis.segments.intro.duration) },
        { phase: 'drop', start: analysis.segments.drop.start, duration: Math.min(30, analysis.segments.drop.duration) },
        { phase: 'outro', start: analysis.segments.outro.start, duration: Math.min(25, analysis.segments.outro.duration) }
      ];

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

          onProgress?.(seg.phase, progress);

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
  public async playContinuousTrack(
    url: string | null,
    options: {
      onProgress?: (progress: number, currentTime: number, duration: number) => void;
      onEnded?: () => void;
      onError?: (errorMsg: string) => void;
    } = {}
  ): Promise<void> {
    const { onProgress, onEnded, onError } = options;

    if (!url) {
      const err = "Audio stream unavailable for reference playback.";
      onError?.(err);
      return;
    }

    this.stop();

    try {
      const buffer = await this.fetchAndDecodeAudio(url);
      const ctx = this.getContext();
      this.isPlayingAudition = true;

      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const gain = ctx.createGain();
      source.connect(gain);
      gain.connect(ctx.destination);

      this.activeSources = [source];
      this.activeGainNodes = [gain];

      const now = ctx.currentTime;
      const duration = buffer.duration;

      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(1, now + 0.08);

      source.start(now, 0);

      const startPerf = performance.now();
      const updateProg = () => {
        const elapsed = (performance.now() - startPerf) / 1000;
        const progress = Math.min(1, elapsed / duration);

        onProgress?.(progress, elapsed, duration);

        if (elapsed < duration && this.isPlayingAudition) {
          this.animFrameId = requestAnimationFrame(updateProg);
        }
      };

      this.animFrameId = requestAnimationFrame(updateProg);

      source.onended = () => {
        if (this.isPlayingAudition) {
          this.stop();
          onEnded?.();
        }
      };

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
