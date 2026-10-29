export class MicrophoneController {
  private stream: MediaStream | null = null;
  private requestId = 0;
  private pendingStart: Promise<MediaStream> | null = null;

  
  async start(): Promise<MediaStream> {
    if (this.stream && this.isActive()) {
      return this.stream;
    }

    if (this.pendingStart) {
      return this.pendingStart;
    }

    const currentRequestId = ++this.requestId;

    const request = navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      },
      video: false
    }).then((stream) => {
      if (currentRequestId !== this.requestId) {
        stream.getTracks().forEach((track) => track.stop());
        throw new Error("Microphone request was cancelled.");
      }

      this.stream = stream;
      return stream;
    });

    this.pendingStart = request;

    try {
      return await request;
    } finally {
      if (this.pendingStart === request) {
        this.pendingStart = null;
      }
    }
  }

  
  stop(): void {
    this.requestId++;

    if (this.stream) {
      this.stream.getTracks().forEach((track) => {
        track.stop();
      });
    }

    this.stream = null;
    this.pendingStart = null;
  }

  isActive(): boolean {
    return this.stream !== null &&
      this.stream.getAudioTracks().some((track) => track.readyState === "live");
  }
}
