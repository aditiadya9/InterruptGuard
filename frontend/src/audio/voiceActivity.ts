
export type VoiceActivityState = "silence" | "speech";

export class VoiceActivityDetector {
  private threshold: number;
  private requiredSpeechFrames: number;
  private consecutiveSpeechFrames = 0;
  private consecutiveSilenceFrames = 0;
  private state: VoiceActivityState = "silence";
  private speechStarted = false;
  private noiseFloor = 0;
  private readonly noiseAdaptationRate = 0.05;
  private readonly noiseMultiplier = 2.5;
  private readonly minimumThreshold: number;
  private readonly stopThresholdRatio = 0.65;
  private readonly requiredSilenceFrames = 5;
  private calibrationDuration = 0;
  private calibrationStartedAt = 0;
  private calibrationSamples: number[] = [];

  constructor(threshold = 0.05, requiredSpeechFrames = 3) {
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
      throw new Error("Voice activity threshold must be between 0 and 1.");
    }

    if (!Number.isInteger(requiredSpeechFrames) || requiredSpeechFrames < 1) {
      throw new Error("Required speech frames must be a positive integer.");
    }

    this.threshold = threshold;
    this.minimumThreshold = threshold;
    this.requiredSpeechFrames = requiredSpeechFrames;
  }

  startCalibration(durationMs = 300): void {
    if (!Number.isFinite(durationMs) || durationMs <= 0) {
      throw new Error("Calibration duration must be a positive number.");
    }

    this.reset();
    this.calibrationDuration = durationMs;
    this.calibrationStartedAt = performance.now();
    this.calibrationSamples = [];
  }

  isCalibrating(): boolean {
    return this.calibrationDuration > 0;
  }

  update(level: number): VoiceActivityState {
    if (!Number.isFinite(level) || level < 0 || level > 1) {
      throw new Error("Audio level must be between 0 and 1.");
    }

    this.speechStarted = false;

    if (this.isCalibrating()) {
      this.calibrationSamples.push(level);

      if (level >= Math.max(this.minimumThreshold * 2, 0.1)) {
        this.consecutiveSpeechFrames++;

        if (this.consecutiveSpeechFrames >= this.requiredSpeechFrames) {
          this.state = "speech";
          this.speechStarted = true;
          this.consecutiveSpeechFrames = 0;
          this.consecutiveSilenceFrames = 0;
          this.calibrationDuration = 0;
          this.calibrationSamples = [];
          return this.state;
        }
      } else {
        this.consecutiveSpeechFrames = 0;
      }

      if (performance.now() - this.calibrationStartedAt < this.calibrationDuration) {
        return this.state;
      }

      const sortedSamples = [...this.calibrationSamples].sort((a, b) => a - b);
      const percentileIndex = Math.floor((sortedSamples.length - 1) * 0.5);

      this.noiseFloor = sortedSamples[percentileIndex] ?? 0;
      this.threshold = Math.min(
        0.15,
        Math.max(this.minimumThreshold, this.noiseFloor * this.noiseMultiplier)
      );

      this.calibrationDuration = 0;
      this.calibrationSamples = [];
      this.consecutiveSpeechFrames = 0;
      return this.state;
    }

    if (this.state === "silence") {
      if (level < this.threshold) {
        this.noiseFloor +=
        (level - this.noiseFloor) * this.noiseAdaptationRate;

        const adaptiveThreshold = Math.max(
          this.minimumThreshold,
          this.noiseFloor * this.noiseMultiplier
        );

        this.threshold = Math.min(0.15, adaptiveThreshold);
      }

      if (level >= this.threshold) {
        this.consecutiveSpeechFrames++;

        if (this.consecutiveSpeechFrames >= this.requiredSpeechFrames) {
          this.state = "speech";
          this.speechStarted = true;
          this.consecutiveSpeechFrames = 0;
          this.consecutiveSilenceFrames = 0;
        }
      } else {
        this.consecutiveSpeechFrames = 0;
      }
    } else {
      const stopThreshold = Math.max(
        this.minimumThreshold * this.stopThresholdRatio,
        this.threshold * this.stopThresholdRatio
      );

      if (level < stopThreshold) {
        this.consecutiveSilenceFrames++;

        if (
          level < this.minimumThreshold * this.stopThresholdRatio ||
          this.consecutiveSilenceFrames >= this.requiredSilenceFrames
        ) {
          this.state = "silence";
          this.consecutiveSilenceFrames = 0;
          this.consecutiveSpeechFrames = 0;
        }
      } else {
        this.consecutiveSilenceFrames = 0;
      }
    }

    return this.state;
  }

  getState(): VoiceActivityState {
    return this.state;
  }

  hasSpeechStarted(): boolean {
    return this.speechStarted;
  }

  reset(): void {
    this.consecutiveSpeechFrames = 0;
    this.consecutiveSilenceFrames = 0;
    this.state = "silence";
    this.speechStarted = false;
    this.noiseFloor = 0;
    this.threshold = this.minimumThreshold;
    this.calibrationDuration = 0;
    this.calibrationStartedAt = 0;
    this.calibrationSamples = [];
  }

  getThreshold(): number {
    return this.threshold;
  }

  getRequiredSpeechFrames(): number {
    return this.requiredSpeechFrames;
  }
}
