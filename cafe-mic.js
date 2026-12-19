// 16 kHz mono PCM, transferred in small chunks to the page. No persistent storage.
class CafeInput extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Int16Array(640);
    this.i = 0;
  }
  process(inputs) {
    const samples = inputs[0][0];
    if (samples)
      for (const v of samples) {
        this.block[this.i++] = Math.round(Math.max(-1, Math.min(1, v)) * 32767);
        if (this.i === this.block.length) {
          this.port.postMessage(this.block);
          this.i = 0;
        }
      }
    return true;
  }
}
registerProcessor("cafe-input", CafeInput);
