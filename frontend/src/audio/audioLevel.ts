export class AudioLevelController {
  private audioContext: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private dataArray: Float32Array<ArrayBuffer> | null = null;

  start(stream: MediaStream): void {
    this.stop();

    const audioContext = new AudioContext();
    const source = audioContext.createMediaStreamSource(stream);
    const analyser = audioContext.createAnalyser();

    analyser.fftSize = 2048;

    source.connect(analyser);

    this.audioContext = audioContext;
    this.source = source;
    this.analyser = analyser;
    this.dataArray = new Float32Array(analyser.fftSize);
  }

  getLevel(): number {
    if (!this.analyser || !this.dataArray) {
      return 0;
    }

    this.analyser.getFloatTimeDomainData(this.dataArray);

    let sumOfSquares = 0;

    for (const sample of this.dataArray) {
      sumOfSquares += sample * sample;
    }

    const rms = Math.sqrt(
      sumOfSquares / this.dataArray.length
    );

    return Math.min(1, Math.max(0, rms));
  }

  stop(): void {
    this.source?.disconnect();

    if (this.audioContext) {
      void this.audioContext.close();
    }

    this.audioContext = null;
    this.source = null;
    this.analyser = null;
    this.dataArray = null;
  }
}
