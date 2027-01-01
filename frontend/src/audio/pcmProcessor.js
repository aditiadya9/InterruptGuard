class PCMProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = [];
    this.sourceRate = sampleRate;
    this.targetRate = 16000;
    this.ratio = this.sourceRate / this.targetRate;
    this.position = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;

    const channel = input[0];

    for (let i = 0; i < channel.length; i++) {
      this.buffer.push(channel[i]);
    }

    const output = [];

    while (this.position < this.buffer.length) {
      const index = Math.floor(this.position);
      if (index >= this.buffer.length) break;

      const sample = Math.max(-1, Math.min(1, this.buffer[index]));
      output.push(sample < 0 ? sample * 32768 : sample * 32767);
      this.position += this.ratio;
    }

    const consumed = Math.min(Math.floor(this.position), this.buffer.length);
    if (consumed > 0) {
      this.buffer = this.buffer.slice(consumed);
      this.position -= consumed;
    }

    if (output.length > 0) {
      this.port.postMessage(new Int16Array(output));
    }

    return true;
  }
}

registerProcessor("pcm-processor", PCMProcessor);
