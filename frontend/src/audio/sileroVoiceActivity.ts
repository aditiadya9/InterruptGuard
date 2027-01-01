import type { MicVAD } from "@ricky0123/vad-web";
export class SileroVoiceActivityDetector {
  private vad: MicVAD | null = null;
  private requestId = 0;
  private stopped = true;
  private startPromise: Promise<void> | null = null;

  async start(
    stream: MediaStream,
    onSpeechRealStart: () => void
  ): Promise<void> {
    await this.stop();

    const requestId = ++this.requestId;
    this.stopped = false;

    const startPromise = this.initialize(
      stream,
      requestId,
      onSpeechRealStart
    );

    this.startPromise = startPromise;

    try {
      await startPromise;
    } finally {
      if (this.startPromise === startPromise) {
        this.startPromise = null;
      }
    }
  }

  private async initialize(
    stream: MediaStream,
    requestId: number,
    onSpeechRealStart: () => void
  ): Promise<void> {
    const { MicVAD } = await import("@ricky0123/vad-web");
    const vad = await MicVAD.new({
      model: "v6",
      baseAssetPath: "/vad/",
      onnxWASMBasePath: "/node_modules/onnxruntime-web/dist/",
      startOnLoad: false,
      processorType: "auto",
      positiveSpeechThreshold: 0.5,
      negativeSpeechThreshold: 0.35,
      redemptionMs: 500,
      preSpeechPadMs: 300,
      minSpeechMs: 100,
      submitUserSpeechOnPause: false,
      getStream: async () => stream,
      pauseStream: async () => {},
      resumeStream: async (currentStream) => currentStream,
      onSpeechRealStart: () => {
        if (!this.stopped && requestId === this.requestId) {
          onSpeechRealStart();
        }
      }
    });

    await vad.start();

    if (this.stopped || requestId !== this.requestId) {
      await vad.destroy();
      return;
    }

    this.vad = vad;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.requestId++;

    const startPromise = this.startPromise;

    if (startPromise) {
      await startPromise.catch(() => {});
    }

    const vad = this.vad;
    this.vad = null;

    if (vad) {
      await vad.destroy();
    }
  }
}
