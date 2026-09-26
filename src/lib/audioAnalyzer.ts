export class SmartAudioAnalyzer {
  private audioContext: AudioContext | null = null;
  private bufferMap: Map<string, AudioBuffer> = new Map();
  private dropMap: Map<string, number> = new Map();

  private getContext() {
    if (!this.audioContext) {
      this.audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    return this.audioContext;
  }

  async loadAndAnalyze(url: string, trackId: string): Promise<{ buffer: AudioBuffer, dropStart: number }> {
    if (this.bufferMap.has(trackId) && this.dropMap.has(trackId)) {
      return {
        buffer: this.bufferMap.get(trackId)!,
        dropStart: this.dropMap.get(trackId)!
      };
    }

    const context = this.getContext();
    const response = await fetch(url);
    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = await context.decodeAudioData(arrayBuffer);

    // Calculate energy
    const dropStart = this.calculateDropPoint(audioBuffer);
    
    this.bufferMap.set(trackId, audioBuffer);
    this.dropMap.set(trackId, dropStart);

    return { buffer: audioBuffer, dropStart };
  }

  private calculateDropPoint(buffer: AudioBuffer): number {
    const channelData = buffer.getChannelData(0);
    const sampleRate = buffer.sampleRate;
    const windowSize = sampleRate * 1; // 1 second windows
    
    const energies = [];
    for (let i = 0; i < channelData.length; i += windowSize) {
      let sum = 0;
      const end = Math.min(i + windowSize, channelData.length);
      for (let j = i; j < end; j++) {
        sum += channelData[j] * channelData[j];
      }
      energies.push(Math.sqrt(sum / (end - i)));
    }

    // Find the 7-second window with maximum energy
    const dropWindowSeconds = 7;
    if (energies.length <= dropWindowSeconds) {
      return 3; // Fallback to 3 seconds if track is too short
    }

    let maxEnergy = 0;
    let bestStart = 3; // Start scanning after intro (3s)

    for (let i = 3; i < energies.length - dropWindowSeconds; i++) {
      let windowEnergy = 0;
      for (let j = 0; j < dropWindowSeconds; j++) {
        windowEnergy += energies[i + j];
      }
      if (windowEnergy > maxEnergy) {
        maxEnergy = windowEnergy;
        bestStart = i;
      }
    }

    return bestStart;
  }
}

export const audioAnalyzer = new SmartAudioAnalyzer();
