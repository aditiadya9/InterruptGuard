
export class AudioPlaybackController {
  private audio: HTMLAudioElement | null = null;
  private sessionId = 0;
  private endedHandler: (() => void) | null = null;
  private onPlaybackEnded: (() => void) | null = null;

  isPlaying(): boolean {
    return this.audio !== null && !this.audio.paused;
  }

  async play(
    audio: HTMLAudioElement,
    onEnded?: () => void
  ): Promise<void> {
    this.stop();

    const currentSession = ++this.sessionId;

    this.audio = audio;
    this.onPlaybackEnded = onEnded ?? null;

    const handleEnded = () => {
      if (
        this.sessionId !== currentSession ||
        this.audio !== audio
      ) {
        return;
      }

      this.audio = null;
      this.endedHandler = null;

      audio.removeEventListener?.("ended", handleEnded);
      const onPlaybackEnded = this.onPlaybackEnded;
      this.onPlaybackEnded = null;

      onPlaybackEnded?.();
    };

    this.endedHandler = handleEnded;

    audio.addEventListener?.("ended", handleEnded);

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

        audio.removeEventListener?.("ended", handleEnded);
        this.onPlaybackEnded = null;

        if (this.endedHandler === handleEnded) {
          this.endedHandler = null;
        }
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
    const endedHandler = this.endedHandler;

    this.audio = null;
    this.endedHandler = null;
    this.onPlaybackEnded = null;

    if (endedHandler !== null) {
      audio.removeEventListener?.("ended", endedHandler);
    }

    audio.pause();
    audio.currentTime = 0;
  }
}
