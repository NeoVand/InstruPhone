function wave(blocks, rate) {
  const bytes = blocks.reduce((total, block) => total + block.byteLength, 0)
  if (!bytes) throw new Error('No audio captured. Try recording again.')
  const header = new DataView(new ArrayBuffer(44))
  header.setUint32(0, 0x52494646) // RIFF
  header.setUint32(4, bytes + 36, true)
  header.setUint32(8, 0x57415645) // WAVE
  header.setUint32(12, 0x666d7420) // fmt
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true) // PCM
  header.setUint16(22, 2, true)
  header.setUint32(24, rate, true)
  header.setUint32(28, rate * 4, true)
  header.setUint16(32, 4, true)
  header.setUint16(34, 16, true)
  header.setUint32(36, 0x64617461) // data
  header.setUint32(40, bytes, true)
  return new Blob([header, ...blocks], { type: 'audio/wav' })
}

export class Recorder {
  constructor(audioContext, outputAudioNode) {
    this.context = audioContext
    this.output = outputAudioNode
  }

  async start() {
    if (this.take) throw new Error('A recording is already in progress.')
    if (!this.loaded) {
      await this.context.audioWorklet.addModule('/capture.js')
      this.loaded = true
    }
    const node = new AudioWorkletNode(this.context, 'instru-capture', {
      channelCount: 2,
      channelCountMode: 'explicit',
      outputChannelCount: [1],
    })
    const take = { node, blocks: [], closed: false }
    take.ended = new Promise((resolve) => {
      take.finish = () => {
        if (take.closed) return
        take.closed = true
        this.output.disconnect(node)
        node.disconnect()
        node.port.close()
        resolve()
      }
    })
    node.port.onmessage = ({ data }) => {
      if (data === null) take.finish()
      else take.blocks.push(data)
    }
    node.onprocessorerror = take.finish
    this.output.connect(node)
    node.connect(this.context.destination)
    this.take = take
  }

  async stop() {
    const take = this.take
    if (!take) throw new Error('No active recording.')
    if (!take.closed) {
      take.node.port.postMessage('stop')
      // An iOS interruption can freeze the render thread before its final
      // message. In that case keep all complete blocks already received.
      const timeout = setTimeout(take.finish, 500)
      await take.ended
      clearTimeout(timeout)
    }
    this.take = null
    return wave(take.blocks, this.context.sampleRate)
  }
}
