// This parallel tap has an intentionally silent output so WebKit keeps pulling
// the input without doubling the signal already routed to the speakers.
const BLOCK_FRAMES = 2048

function pcm(sample) {
  return Math.max(-32768, Math.min(32767, Math.round(sample * 32768)))
}

class Capture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.remaining = Math.floor(sampleRate * 120)
    this.block = new DataView(new ArrayBuffer(BLOCK_FRAMES * 4))
    this.offset = 0
    this.port.onmessage = () => this.finish()
  }

  finish() {
    if (!this.block) return
    if (this.offset) {
      const tail = this.block.buffer.slice(0, this.offset)
      this.port.postMessage(tail, [tail])
    }
    this.block = null
    this.port.postMessage(null)
  }

  process(inputs) {
    if (!this.block) return false
    const left = inputs[0][0]
    if (!left) return true
    const right = inputs[0][1] || left
    const frames = Math.min(left.length, this.remaining)
    for (let i = 0; i < frames; i++) {
      this.block.setInt16(this.offset, pcm(left[i]), true)
      this.block.setInt16(this.offset + 2, pcm(right[i]), true)
      this.offset += 4
      if (this.offset === this.block.byteLength) {
        const bytes = this.block.buffer
        this.port.postMessage(bytes, [bytes])
        this.block = new DataView(new ArrayBuffer(BLOCK_FRAMES * 4))
        this.offset = 0
      }
    }
    this.remaining -= frames
    if (!this.remaining) this.finish()
    return this.remaining > 0
  }
}

registerProcessor('instru-capture', Capture)
