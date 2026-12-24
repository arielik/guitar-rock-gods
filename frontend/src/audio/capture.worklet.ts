/** Collects microphone samples in blocks and hands them to the analysis worker. Nothing else runs here. */
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

const BLOCK = 512;

class Capture extends AudioWorkletProcessor {
  private out: MessagePort | null = null;
  private buf = new Float32Array(BLOCK);
  private n = 0;
  private start = 0;

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent) => {
      this.out = e.data as MessagePort;
    };
  }

  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0];
    const channels = input?.length ?? 0;
    if (!channels) return true;
    const size = input[0].length;
    if (this.n === 0) this.start = currentTime;
    for (let i = 0; i < size; i++) {
      let v = 0;
      for (let c = 0; c < channels; c++) v += input[c][i];
      this.buf[this.n++] = v / channels;
    }
    if (this.n >= BLOCK) {
      this.out?.postMessage({ time: this.start, samples: this.buf }, [this.buf.buffer]);
      this.buf = new Float32Array(BLOCK);
      this.n = 0;
    }
    return true;
  }
}

registerProcessor('capture', Capture);
