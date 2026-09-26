import { useState, useEffect, useRef, useCallback } from 'react';
import { audioAnalyzer } from './audioAnalyzer';
import { Track } from '../types';

interface PlaybackState {
  isPlaying: boolean;
  phase: 'intro' | 'drop' | 'outro' | 'transition' | null;
  progress: number; // 0 to 1
}

export function useSmartPlayer() {
  const [activeTrack, setActiveTrack] = useState<Track | null>(null);
  const [playbackState, setPlaybackState] = useState<PlaybackState>({
    isPlaying: false,
    phase: null,
    progress: 0,
  });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceNodesRef = useRef<AudioBufferSourceNode[]>([]);
  const gainNodesRef = useRef<GainNode[]>([]);
  
  const timerRef = useRef<number | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  // Initialize context
  useEffect(() => {
    audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    return () => {
      audioContextRef.current?.close();
    };
  }, []);

  const stopPlayback = useCallback(() => {
    sourceNodesRef.current.forEach(source => {
      try { source.stop(); } catch (e) {}
      try { source.disconnect(); } catch (e) {}
    });
    sourceNodesRef.current = [];
    
    gainNodesRef.current.forEach(gain => {
      try { gain.disconnect(); } catch (e) {}
    });
    gainNodesRef.current = [];

    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    setPlaybackState(prev => ({ ...prev, isPlaying: false, phase: null, progress: 0 }));
  }, []);

  const playSmartAudition = useCallback(async (track: Track) => {
    if (!track.previewUrl) {
      setError("No preview available for this track.");
      return;
    }
    
    stopPlayback();
    setActiveTrack(track);
    setIsLoading(true);
    setError(null);
    setPlaybackState(prev => ({ ...prev, progress: 0 }));

    try {
      const { buffer, dropStart } = await audioAnalyzer.loadAndAnalyze(track.previewUrl, track.id);
      
      const ctx = audioContextRef.current!;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const totalDuration = buffer.duration;
      const outroStart = Math.max(totalDuration - 3, 0);

      // We define 3 segments:
      // 1. Intro: 0 to 3s
      // 2. Drop: dropStart to dropStart + 7s
      // 3. Outro: outroStart to outroStart + 3s (or end)

      const playSegment = (start: number, duration: number, phase: 'intro' | 'drop' | 'outro'): Promise<void> => {
        return new Promise((resolve) => {
          setPlaybackState(prev => ({ ...prev, isPlaying: true, phase }));
          
          sourceNodesRef.current = [ctx.createBufferSource()];
          sourceNodesRef.current[0].buffer = buffer;
          
          gainNodesRef.current = [ctx.createGain()];
          sourceNodesRef.current[0].connect(gainNodesRef.current[0]);
          gainNodesRef.current[0].connect(ctx.destination);

          // Add a tiny fade in/out to prevent clicks
          const now = ctx.currentTime;
          gainNodesRef.current[0].gain.setValueAtTime(0, now);
          gainNodesRef.current[0].gain.linearRampToValueAtTime(1, now + 0.05);
          gainNodesRef.current[0].gain.setValueAtTime(1, now + duration - 0.05);
          gainNodesRef.current[0].gain.linearRampToValueAtTime(0, now + duration);

          sourceNodesRef.current[0].start(now, start, duration);

          const startTime = performance.now();
          const updateProgress = () => {
            const elapsed = (performance.now() - startTime) / 1000;
            setPlaybackState(prev => ({ ...prev, progress: Math.min(elapsed / duration, 1) }));
            if (elapsed < duration) {
              animationFrameRef.current = requestAnimationFrame(updateProgress);
            }
          };
          animationFrameRef.current = requestAnimationFrame(updateProgress);

          timerRef.current = window.setTimeout(() => {
            sourceNodesRef.current.forEach(source => {
              try { source.stop(); } catch(e) {}
              try { source.disconnect(); } catch(e) {}
            });
            resolve();
          }, duration * 1000);
        });
      };

      setIsLoading(false);

      // Sequential playback
      await playSegment(0, 3, 'intro');
      await playSegment(dropStart, 7, 'drop');
      await playSegment(outroStart, 3, 'outro');
      
      stopPlayback();
    } catch (e: any) {
      console.error("Playback error", e);
      setError(e.message || "Failed to play audio");
      setIsLoading(false);
      stopPlayback();
    }
  }, [stopPlayback]);

  const playTransition = useCallback(async (
    trackA: Track, 
    trackB: Track, 
    rateA: number = 1, 
    rateB: number = 1,
    phaseA: number = 0,
    phaseB: number = 0
  ) => {
    if (!trackA.previewUrl || !trackB.previewUrl) {
      setError("Previews not available for both tracks.");
      return;
    }
    
    stopPlayback();
    // We just use activeTrack as trackA to signify player is running, though it's technically two tracks.
    setActiveTrack(trackA);
    setIsLoading(true);
    setError(null);
    setPlaybackState(prev => ({ ...prev, isPlaying: true, phase: 'transition', progress: 0 }));

    try {
      const [
        { buffer: bufferA },
        { buffer: bufferB }
      ] = await Promise.all([
        audioAnalyzer.loadAndAnalyze(trackA.previewUrl, trackA.id),
        audioAnalyzer.loadAndAnalyze(trackB.previewUrl, trackB.id)
      ]);

      const ctx = audioContextRef.current!;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      // Track A: play last 5 seconds. Wait, previews are only ~30 seconds.
      const durationA = bufferA.duration;
      const startA = Math.max(durationA - 5, 0);
      const playDurationA = Math.min(5, durationA);

      // Track B: play first 5 seconds.
      const startB = 0;
      const playDurationB = Math.min(5, bufferB.duration);

      const maxDuration = Math.max(playDurationA / rateA, playDurationB / rateB);

      // Setup nodes for A
      const sourceA = ctx.createBufferSource();
      sourceA.buffer = bufferA;
      sourceA.playbackRate.value = rateA;
      const gainA = ctx.createGain();
      sourceA.connect(gainA);
      gainA.connect(ctx.destination);

      // Setup nodes for B
      const sourceB = ctx.createBufferSource();
      sourceB.buffer = bufferB;
      sourceB.playbackRate.value = rateB;
      const gainB = ctx.createGain();
      sourceB.connect(gainB);
      gainB.connect(ctx.destination);

      const now = ctx.currentTime;
      
      gainA.gain.setValueAtTime(1, now);
      gainA.gain.linearRampToValueAtTime(0, now + playDurationA / rateA);

      gainB.gain.setValueAtTime(0, now);
      gainB.gain.linearRampToValueAtTime(1, now + playDurationB / rateB);

      // Map arbitrary phase pixels to small time shifts (-100 to +100 ms)
      const offsetA = (phaseA / 40) * (60 / (trackA.bpm * rateA));
      const offsetB = (phaseB / 40) * (60 / (trackB.bpm * rateB));

      const actualStartA = Math.max(0, Math.min(startA + Math.max(0, offsetA), bufferA.duration - 0.1));
      const actualStartB = Math.max(0, Math.min(startB + Math.max(0, offsetB), bufferB.duration - 0.1));

      sourceA.start(now + Math.max(0, -offsetA), actualStartA);
      sourceB.start(now + Math.max(0, -offsetB), actualStartB);

      sourceNodesRef.current = [sourceA, sourceB];
      gainNodesRef.current = [gainA, gainB];

      const startTime = performance.now();
      const updateProgress = () => {
        const elapsed = (performance.now() - startTime) / 1000;
        setPlaybackState(prev => ({ ...prev, progress: Math.min(elapsed / maxDuration, 1) }));
        if (elapsed < maxDuration) {
          animationFrameRef.current = requestAnimationFrame(updateProgress);
        }
      };
      animationFrameRef.current = requestAnimationFrame(updateProgress);

      timerRef.current = window.setTimeout(() => {
        stopPlayback();
      }, maxDuration * 1000);

      setIsLoading(false);
    } catch (e: any) {
      console.error("Transition playback error", e);
      setError(e.message || "Failed to play transition");
      setIsLoading(false);
      stopPlayback();
    }
  }, [stopPlayback]);

  return {
    activeTrack,
    playbackState,
    isLoading,
    error,
    playSmartAudition,
    playTransition,
    stopPlayback
  };
}
