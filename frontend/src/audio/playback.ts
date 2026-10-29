export class AudioPlaybackController {
  private audio: HTMLAudioElement | null = null;
  private sessionId = 0;

  isPlaying(): boolean {
    return this.audio !== null && !this.audio.paused;
  }

  async play(audio: HTMLAudioElement): Promise<void> {
    this.stop();

    const currentSession = ++this.sessionId;

    this.audio = audio;

    try {
      await audio.play();

      if (this.sessionId !== currentSession) {
        return;
      }

    } catch (error) {
      if (this.sessionId !== currentSession) {
        return;
      }

      if (this.audio === audio) {
        this.audio = null;
      }

      throw error;
    }

  }

  stop(): void {
    this.sessionId++;

    if (this.audio === null) {
      return;
    }

    const audio = this.audio;

    this.audio = null;

    audio.pause();
    audio.currentTime = 0;
  }
}
