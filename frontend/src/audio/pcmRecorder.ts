export class PCMRecorder {
  private context: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: AudioWorkletNode | null = null;
  private mute: GainNode | null = null;
  private requestId = 0;

  async start(stream: MediaStream, socket: WebSocket): Promise<void> {
    this.stop();

    const requestId = ++this.requestId;
    const context = new AudioContext();
    this.context = context;

    try {
      await context.audioWorklet.addModule(
        new URL("./pcmProcessor.js", import.meta.url)
      );

      if (requestId !== this.requestId) {
        await context.close();
        return;
      }

      await context.resume();

      if (requestId !== this.requestId) {
        if (context.state !== "closed") await context.close();
        return;
      }

      const source = context.createMediaStreamSource(stream);
      const processor = new AudioWorkletNode(context, "pcm-processor", {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1]
      });

      const mute = context.createGain();
      mute.gain.value = 0;

      processor.port.onmessage = (event: MessageEvent<Int16Array>) => {
        if (
          requestId === this.requestId &&
          socket.readyState === WebSocket.OPEN &&
          event.data instanceof Int16Array
        ) {
          socket.send(event.data.slice().buffer as ArrayBuffer);
        }
      };

      this.source = source;
      this.processor = processor;
      this.mute = mute;

      source.connect(processor);
      processor.connect(mute);
      mute.connect(context.destination);
    } catch (error) {
      if (requestId !== this.requestId) {
        if (context.state !== "closed") await context.close();
        return;
      }
      this.stop();
      throw error;
    }
  }

  stop(): void {
    this.requestId++;

    this.processor?.port.close();
    this.processor?.disconnect();
    this.mute?.disconnect();
    this.source?.disconnect();

    this.processor = null;
    this.mute = null;
    this.source = null;

    const context = this.context;
    this.context = null;

    if (context && context.state !== "closed") {
      void context.close();
    }
  }
}
