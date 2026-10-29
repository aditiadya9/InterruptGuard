export type VoiceActivityState = "silence" | "speech";
export class VoiceActivityDetector {
  private threshold: number;
  private requiredSpeechFrames: number;
  private consecutiveSpeechFrames = 0;
  private state: VoiceActivityState = "silence";
  private speechStarted = false;

  constructor(threshold = 0.05, requiredSpeechFrames = 3) {
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
      throw new Error("Voice activity threshold must be between 0 and 1.");
    }

    if (
      !Number.isInteger(requiredSpeechFrames) ||
      requiredSpeechFrames < 1
    ) {
      throw new Error("Required speech frames must be a positive integer.");
    }

    this.threshold = threshold;
    this.requiredSpeechFrames = requiredSpeechFrames;
  }


  update(level: number): VoiceActivityState {
    if (!Number.isFinite(level) || level < 0 || level > 1) {
      throw new Error("Audio level must be between 0 and 1.");
    }

    this.speechStarted = false;

    if (level >= this.threshold) {
      this.consecutiveSpeechFrames++;

      if (
        this.consecutiveSpeechFrames >= this.requiredSpeechFrames &&
        this.state === "silence"
      ) {
        this.state = "speech";
        this.speechStarted = true;
      }
    } else {
      this.consecutiveSpeechFrames = 0;
      this.state = "silence";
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
    this.state = "silence";
    this.speechStarted = false;
  }

  getThreshold(): number {
    return this.threshold;
  }

  getRequiredSpeechFrames(): number {
    return this.requiredSpeechFrames;
  }
}
