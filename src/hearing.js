// A parallel read-only tap. The speaker and recorder paths remain untouched.
const silence = { level: 0, low: 0, mid: 0, high: 0, attack: 0 }

function envelope(current, target, dt) {
  const time = target > current ? 0.012 : 0.12
  const next = target + (current - target) * Math.exp(-dt / time)
  return next < 0.001 ? 0 : next
}

// Convert one-sided FFT energy to approximate RMS, correcting the analyser's
// Blackman window. Compress the wide range from a quiet tail to a full chord.
function response(power, gain) {
  return 1 - Math.exp(-gain * Math.sqrt((2 * power) / 0.3046))
}

export class Hearing {
  constructor() {
    this.frame = { ...silence }
  }

  connect(output) {
    const tap = output.context.createAnalyser()
    tap.fftSize = output.context.sampleRate > 64000 ? 2048 : 1024
    tap.smoothingTimeConstant = 0
    const hz = output.context.sampleRate / tap.fftSize
    this.lowEnd = Math.ceil(240 / hz)
    this.midEnd = Math.ceil(1050 / hz)
    this.bins = new Float32Array(Math.min(tap.frequencyBinCount, Math.ceil(10000 / hz)))
    this.tap = tap
    output.connect(tap)
  }

  read() {
    const { tap, frame, bins } = this
    if (!tap) return frame
    if (tap.context.state !== 'running') {
      this.last = undefined
      return Object.assign(frame, silence)
    }
    const now = tap.context.currentTime
    if (this.last === now) return frame
    const dt = this.last === undefined ? 1 / 60 : now - this.last
    this.last = now

    tap.getFloatFrequencyData(bins)
    let bass = 0
    let body = 0
    let edge = 0
    for (let i = 1; i < bins.length; i++) {
      if (bins[i] < -100) continue
      const power = 10 ** (bins[i] / 10)
      if (i < this.lowEnd) bass += power
      else if (i < this.midEnd) body += power
      else edge += power
    }
    const level = response(bass + body + edge, 13)
    const low = response(bass, 16)
    const mid = response(body, 19)
    const high = response(edge, 55)

    // A new note or a bright accent can break through a sustained chord.
    const onset = Math.max(
      level - frame.level,
      0.72 * (low - frame.low),
      0.72 * (mid - frame.mid),
      0.55 * (high - frame.high),
    )
    frame.attack = Math.max(frame.attack * Math.exp(-dt / 0.085), Math.min(1, 2 * onset - 0.14))
    if (frame.attack < 0.001) frame.attack = 0
    frame.level = envelope(frame.level, level, dt)
    frame.low = envelope(frame.low, low, dt)
    frame.mid = envelope(frame.mid, mid, dt)
    frame.high = envelope(frame.high, high, dt)
    return frame
  }
}
