// InstruPhone | synthesis runs on the audio thread. No network, imports or UI clock.
const RATE = sampleRate
const TAU = Math.PI * 2
const SIZE = 2048
const MASK = SIZE - 1
const PERIOD = SIZE / RATE
const glide = 1 - Math.exp(-1 / (0.004 * RATE))
const follow = 1 - Math.exp(-1 / (0.008 * RATE))
const pitchSettle = Math.exp(-1 / (0.018 * RATE))
const recover = 1 - Math.exp(-1 / (0.16 * RATE))
const dampRepeat = Math.exp(-1 / (0.044 * RATE))
const stepRatio = 2 ** (65 / 1200)

function unit(x, fallback) {
  return Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : fallback
}

// Separate spectra for the steady body, the bright edge and two detuned strings.
// Relative initial phase scatters the peaks of the higher partials.
function spectrum(amplitudes) {
  const table = new Float32Array(SIZE + 1)
  for (let n = 0; n < amplitudes.length; n++) {
    const phase = n * n * 0.37
    for (let i = 0; i < SIZE; i++) {
      table[i] += amplitudes[n] * Math.sin(((n + 1) * TAU * i) / SIZE + phase)
    }
  }
  table[SIZE] = table[0]
  return table
}

function read(table, phase) {
  const index = Math.floor(phase)
  const i = index & MASK
  const a = table[i]
  return a + (table[i + 1] - a) * (phase - index)
}

const sine = spectrum([1])
const octave = spectrum([1, 0.24, 0.09])
const voices = [
  {
    // Silk. A soft felt edge precedes the two bows. Their octave and
    // twelfth open slowly, carrying lower notes through a small speaker.
    body: spectrum([1, 0.18, 0.06, 0.028]),
    edge: spectrum([0.84, 0.86, 0.48, 0.34, 0.204, 0.134, 0.086, 0.05]),
    string: spectrum([0.59, 0.69, 0.43, 0.26, 0.143, 0.072, 0.049]),
    spread: 0.00323,
    width: 0.57,
    ring: [2.003, 3.014],
    impact: 0.29,
    decay: 0.072,
    rise: 0.008,
    swell: 0.46,
    bloomTime: 0.184,
    bend: 0.001,
    sustain: 0.91,
    release: 0.163,
    gain: 1,
  },
  {
    // Ember. Two quickly damped bar modes over a much longer, round
    // resonator. The small residual sustain keeps a held note playable.
    body: spectrum([1, 0.105, 0.035]),
    edge: spectrum([0.92, 0.37, 0.31, 0.09, 0.068, 0.04]),
    string: spectrum([0.68, 0.18, 0.1]),
    spread: 0.00062,
    width: 0.2,
    ring: [4.018, 9.24],
    impact: 0.87,
    decay: 0.32,
    rise: 0.0018,
    swell: 0,
    bloomTime: 0.062,
    bend: 0.008,
    sustain: 0.08,
    release: 0.136,
    gain: 1.25,
  },
  {
    // Glass. A struck bowl with two inharmonic modes. Opposite sides
    // of the rim beat slowly while the high resonance dies away.
    body: sine,
    edge: spectrum([0.95, 0.2, 0.016, 0.29]),
    string: spectrum([0.75, 0.07, 0, 0.22]),
    spread: 0.00234,
    width: 0.35,
    ring: [2.682, 5.113],
    impact: 0.83,
    decay: 0.78,
    rise: 0.0022,
    swell: 0,
    bloomTime: 0.076,
    bend: 0,
    sustain: 0.39,
    release: 0.31,
    gain: 1.03,
  },
  {
    // Reed. A closed bore emphasizes odd harmonics. It gathers pitch
    // from slightly below concert tuning as the air column fills.
    body: spectrum([1, 0.012, 0.21, 0, 0.046]),
    edge: spectrum([0.82, 0.065, 0.86, 0.034, 0.40, 0.018, 0.185, 0.007, 0.067]),
    string: spectrum([0.71, 0, 0.5, 0, 0.18]),
    spread: 0.00068,
    width: 0.17,
    ring: [3, 5],
    impact: 0.16,
    decay: 0.083,
    rise: 0.023,
    swell: 0.38,
    bloomTime: 0.067,
    bend: -0.016,
    sustain: 1,
    release: 0.063,
    gain: 0.9,
  },
  // Recorded attacks, sustained samples and control-rate spectral voices
  // share the same independent envelope, pan and pitch control per contact.
  { bank: 'piano', gain: 0.83, release: 0.19, sustain: 1, rise: 0.0006 },
  { bank: 'cello', gain: 0.82, release: 0.096, sustain: 1, rise: 0.006, loop: true },
  { bank: 'harp', gain: 0.88, release: 0.39, sustain: 1, rise: 0.0006 },
  { bank: 'flute', gain: 0.7, release: 0.085, sustain: 1, rise: 0.006, loop: true, octave: 2 },
  { choir: true, gain: 0.165, release: 0.23, sustain: 1, rise: 0.052 },
  { gain: 0.171, release: 0.146, sustain: 1, rise: 0.018 },
  { bank: 'piano', pad: true, gain: 0.69, release: 0.36, sustain: 1, rise: 0.0009 },
]

function nearest(bank, hz) {
  if (!bank) return null
  const midi = 69 + 12 * Math.log2(hz / 440)
  let best = null
  for (const sample of bank) {
    if (!best || Math.abs(sample.midi - midi) < Math.abs(best.midi - midi)) best = sample
  }
  return best
}

// Cubic interpolation preserves the attack when one recording spans several keys.
function interpolate(data, index, t) {
  const b = data[index], c = data[index + 2]
  const u = (c - data[index - 2]) * 0.5
  const v = (data[index + 4] - b) * 0.5
  const delta = c - b
  return b + t * (u + t * (3 * delta - 2 * u - v + t * (u + v - 2 * delta)))
}

function periodic(table, phase) {
  const x = phase * 0.125
  const k = Math.floor(x)
  const i = k & 255
  return table[i] + (table[i + 1] - table[i]) * (x - k)
}

class Note {
  constructor(seed) {
    this.seed = seed
    this.playing = false
    this.vibStep = (4.76 + 0.54 * Math.sin(seed)) * PERIOD
    this.slowStep = (0.32 + 0.12 * Math.cos(seed)) * PERIOD
  }

  target(m) {
    // Keep even the highest bar mode below Nyquist during vibrato.
    this.hz = Number.isFinite(m.freq) ? Math.max(25, Math.min(RATE / 20, m.freq)) : 220
    this.pan = (unit(m.x, 0.5) - 0.5) * 0.8
    this.force = unit(m.energy, 0.62)
    const tilt = unit(m.tilt, 0.5)
    this.light = unit(unit(m.brightness, 0.47) + 0.86 * (tilt - 0.5))
    this.shimmer = unit(m.shimmer, 0)
    // Key tracking keeps the filter musical when sliding up the scale.
    const cutoff = this.hz * 2 ** (0.06 + 4.4 * tilt)
    this.cutoff = 1 - Math.exp((-TAU / RATE) * Math.min(5600, cutoff))
    if (this.acoustic) {
      const corner = (440 + this.hz * 2.4) * 2 ** (4.9 * this.light - 0.66)
      this.cutoff = 1 - Math.exp(-TAU * Math.min(14000, corner) / RATE)
    }
    this.depth = unit(m.vibrato, 0.16)
    this.bloom = unit(m.bloom, 0.38)
    this.touch = unit(m.attack, 0.5)
  }

  start(m, preset, order, bank) {
    this.patch = voices[preset]
    this.acoustic = preset >= 4
    this.target(m)
    // Only extreme repetition fills the whole pool. Fade out the last sample
    // of a stolen tail so even that transition starts without a discontinuity.
    this.residualL = this.playing ? this.lastL : 0
    this.residualR = this.playing ? this.lastR : 0
    this.lastL = this.residualL
    this.lastR = this.residualR
    this.playing = this.held = true
    this.id = m.id
    this.order = order
    this.frequency = this.hz
    this.level = this.force
    this.color = this.light
    this.halo = this.shimmer
    this.filter = this.cutoff
    this.core = 0
    this.shake = this.depth
    this.size = this.bloom
    this.position = this.pan
    this.phase = this.a = this.b = 0
    this.left = 154
    this.right = -132
    this.lfo = this.seed & MASK
    this.drift = (this.seed >>> 13) & MASK
    this.envelope = this.open = 0
    this.ring = this.strike = 1
    this.restrike = 0
    this.hit = this.touch
    if (this.acoustic) return this.recordedStart(m, bank)
    this.decay = Math.exp(-1 / (RATE * this.patch.decay * (0.78 + 0.56 * this.bloom)))
    this.attack = 1 - Math.exp(-1 / (RATE * (0.00074 + this.patch.rise * (1 - this.hit) ** 2)))
    // A fast tap can put note-on and note-off in the same render quantum.
    this.minimum = Math.ceil(0.013 * RATE)
    this.bow = 1 - Math.exp(-1 / (RATE * this.patch.bloomTime * (1.26 - 0.52 * this.hit)))
    this.release = 1
  }

  recordedStart(m, bank) {
    const p = this.patch
    this.sample = nearest(bank, this.hz * (p.octave || 1))
    this.key = m.key
    this.cursor = 1
    this.filterL = this.filterR = 0
    this.gain = p.gain
    if (p.octave) this.gain *= 1 - 0.26 * unit(Math.log2(this.hz / 261.626))
    this.attack = 1 - Math.exp(-1 / (RATE * p.rise * (1.4 - this.hit)))
    this.minimum = Math.ceil(RATE * (p.choir ? 0.058 : p.loop ? 0.032 : 0.017))
    this.bow = 1 - Math.exp(-1 / (RATE * (p.pad ? 0.37 : 0.18)))
    this.table = this.previous = m.table || null
    this.blend = 1
    // Stagger ensemble entries. The central tone anchors the pitch.
    this.left = 83
    this.right = -97
    this.release = 1
  }

  recorded(L, R) {
    const p = this.patch
    const sample = this.sample
    const data = sample?.pcm
    const step = sample ? sample.speed * (p.octave || 1) : 0
    const end = sample ? sample.end : 0
    const loop = sample?.loop || 0
    let pos = this.cursor
    let env = this.envelope, freq = this.frequency, level = this.level
    let pan = this.position, halo = this.halo, filter = this.filter
    let l = this.filterL, r = this.filterR, phase = this.phase
    let a = this.left, b = this.right, open = this.open
    let blend = this.blend
    const table = this.table, old = this.previous
    for (let i = 0; i < L.length; i++) {
      level += (this.force - level) * follow
      filter += (this.cutoff - filter) * follow
      halo += (this.shimmer - halo) * follow
      pan += (this.pan - pan) * follow
      freq += (this.hz - freq) * glide
      this.shake += (this.depth - this.shake) * follow
      if (this.held || this.minimum > 0) env += (1 - env) * this.attack
      else env *= this.release
      if (this.minimum > 0) this.minimum--
      if (!this.held && env < 0.00004) {
        this.playing = false
        break
      }
      open += (1 - open) * this.bow
      this.lfo += this.vibStep
      this.drift += this.slowStep
      const vibrato = read(sine, this.lfo)
      const drift = read(sine, this.drift)
      const pitch = freq * (1 + open * vibrato * (0.012 * this.shake * this.shake + (p.choir ? 0.003 : 0)))
      const delta = pitch * PERIOD
      phase += delta
      let dryL = 0, dryR = 0
      if (pos < end) {
        const frame = Math.floor(pos)
        const t = pos - frame
        const j = 2 * frame
        dryL = interpolate(data, j, t)
        dryR = interpolate(data, j + 1, t)
        // The two sustained banks ship with a phase-matched loop stride.
        // Crossfade into the body, away from the attack and release.
        if (loop && pos >= end - 2048) {
          const fade = (pos - end + 2048) / 2048
          const start = j - 2 * loop
          dryL += fade * (interpolate(data, start, t) - dryL)
          dryR += fade * (interpolate(data, start + 1, t) - dryR)
        }
        pos += step * pitch
        if (loop && pos >= end) pos -= loop
        dryL *= this.gain / 32768
        dryR *= this.gain / 32768
      }
      if (table) {
        const spread = (p.choir ? 0.0049 : 0.0026) * (0.94 + 0.27 * drift)
        a += delta * (1 - spread)
        b += delta * (1 + spread * 1.17)
        blend = Math.min(1, blend + 1 / (RATE * 0.013))
        let center = periodic(table, phase), left = periodic(table, a), right = periodic(table, b)
        if (blend < 1) {
          center += (1 - blend) * (periodic(old, phase) - center)
          left += (1 - blend) * (periodic(old, a) - left)
          right += (1 - blend) * (periodic(old, b) - right)
        }
        const width = (p.choir ? 0.68 : 0.37) * open
        const tone = p.pad ? 0.125 * open * open : this.gain
        dryL += tone * (center + width * left)
        dryR += tone * (center + width * right)
      } else if (!sample) {
        // Allow an immediate note even while the first local asset is loading.
        const fallback = 0.15 * read(octave, phase) * (p.loop ? 1 : 1 - open)
        dryL = dryR = fallback
      }
      if (halo > 0.0001) {
        const light = halo * 0.117 * read(octave, phase * (p.octave || 1) * 2)
        dryL += light
        dryR += light
      }
      l += filter * (dryL - l)
      r += filter * (dryR - r)
      const volume = env * level
      this.lastL = l * volume * (1 - pan) + this.residualL
      this.lastR = r * volume * (1 + pan) + this.residualR
      L[i] += this.lastL
      R[i] += this.lastR
      this.residualL *= 1 - glide
      this.residualR *= 1 - glide
    }
    this.cursor = pos
    this.phase = phase % SIZE
    this.left = a % SIZE
    this.right = b % SIZE
    this.lfo %= SIZE
    this.drift %= SIZE
    this.envelope = env
    this.frequency = freq
    this.open = open
    this.level = level
    this.halo = halo
    this.filter = filter
    this.filterL = l
    this.filterR = r
    this.position = pan
    this.blend = blend
  }

  move(m) {
    const previous = this.hz
    this.target(m)
    if (this.acoustic) {
      if (m.table) {
        this.previous = this.table || m.table
        this.table = m.table
        this.blend = 0
      }
      return
    }
    // Keep small expressive bends continuous. Crossing a scale step re-excites
    // the upper modes without resetting the resonator or interrupting its phase.
    if (this.hz > previous * stepRatio || previous > this.hz * stepRatio) {
      this.restrike = 0.47 + 0.47 * this.touch
    }
  }

  stop() {
    this.held = false
    const duration = this.patch.release * (0.54 + 1.16 * this.bloom)
    this.release = Math.exp(-1 / (duration * RATE))
  }

  render(L, R) {
    if (this.acoustic) return this.recorded(L, R)
    const p = this.patch
    const silk = p === voices[0]
    const bar = p === voices[1]
    const glass = p === voices[2]
    const reed = p === voices[3]
    const singing = reed ? 0.0031 : silk ? 0.0014 : 0
    let env = this.envelope
    let freq = this.frequency
    let phi = this.phase
    let left = this.left,
      right = this.right
    let a = this.a,
      b = this.b
    let ring = this.ring,
      strike = this.strike,
      open = this.open
    let level = this.level,
      color = this.color
    let halo = this.halo,
      filter = this.filter,
      core = this.core
    let shake = this.shake,
      size = this.size,
      pan = this.position
    let residualL = this.residualL,
      residualR = this.residualR
    let sampleL, sampleR

    for (let i = 0; i < L.length; i++) {
      // Continuous interpolation makes bends and swells independent of UI frame rate.
      level += (this.force - level) * follow
      color += (this.light - color) * follow
      halo += (this.shimmer - halo) * follow
      filter += (this.cutoff - filter) * follow
      shake += (this.depth - shake) * follow
      size += (this.bloom - size) * follow
      pan += (this.pan - pan) * follow
      freq += (this.hz - freq) * glide

      if (this.held || this.minimum > 0) env += (1 - env) * this.attack
      else env *= this.release
      if (this.minimum > 0) this.minimum--
      ring *= this.decay
      strike *= pitchSettle
      if (this.restrike > 0.0001) {
        this.hit += (this.touch - this.hit) * follow
        ring += Math.max(0, this.restrike - ring) * glide
        strike += Math.max(0, 0.72 * this.restrike - strike) * glide
        this.restrike *= pitchSettle
      }
      open += (1 - open) * this.bow
      this.lfo += this.vibStep
      this.drift += this.slowStep
      const wave = read(sine, this.lfo)
      const wander = read(sine, this.drift)
      const vibrato = open * (0.00039 * wander + (singing * open + 0.014 * shake * shake) * wave)
      const increment = freq * PERIOD * (1 + vibrato + p.bend * this.hit * strike)
      const width = p.spread * (0.56 + size + 0.27 * wander + 0.18 * wave)
      phi += increment
      left += increment * (1 - width)
      right += increment * (1 + width * 1.13)
      a += increment * p.ring[0]
      b += increment * p.ring[1]

      // A bar loses its high modes first. Bows and the reed keep adding
      // energy as the note opens. All excitation is phase continuous.
      const resonance = bar ? 0.53 * strike + 0.47 * ring * ring * ring * ring : ring
      const morph = bar
        ? color * (0.16 + 0.84 * resonance)
        : color * (0.24 + 0.76 * open + 0.092 * wave * open) + (1 - color) * strike * this.hit * 0.36
      const body = read(p.body, phi)
      const tone = body + (read(p.edge, phi) - body) * morph
      let dry = tone
      if (resonance > 0.00001) {
        dry +=
          resonance *
          p.impact *
          (0.29 + 0.71 * this.hit) *
          (read(sine, a) + (0.15 + 0.47 * color) * resonance * read(sine, b))
      }

      // The smallest glass mode is bright for a few milliseconds only.
      if (glass && strike > 0.0001) dry += 0.65 * strike * this.hit * read(sine, a + b)
      if (halo > 0.0001) {
        // Phase lock the camera octave so it can't cancel the second
        // harmonic as the two sides of the instrument drift apart.
        dry += halo * (0.78 * read(octave, phi * 2) - 0.26 * dry)
      }
      core += filter * (dry - core)
      const side = p.width * (0.32 + size) * (0.24 + 0.76 * open)
      const amplitude =
        0.186 *
        p.gain *
        env *
        level *
        (1 - p.swell * (1 - open)) *
        (p.sustain + (1 - p.sustain) * ring) *
        (1 + (0.031 * shake + (reed ? 0.051 * open : 0)) * wave + 0.024 * wander)
      sampleL = amplitude * (core + side * read(p.string, left)) * (1 - pan) + residualL
      sampleR = amplitude * (core + side * read(p.string, right)) * (1 + pan) + residualR
      L[i] += sampleL
      R[i] += sampleR
      residualL *= 1 - glide
      residualR *= 1 - glide
    }
    // Wrap once per render quantum, preserving fractions even on indefinite holds.
    this.phase = phi % SIZE
    this.left = left % SIZE
    this.right = right % SIZE
    this.a = a % SIZE
    this.b = b % SIZE
    this.lfo %= SIZE
    this.drift %= SIZE
    this.envelope = env
    this.frequency = freq
    this.ring = ring
    this.strike = strike
    this.open = open
    this.level = level
    this.color = color
    this.halo = halo
    this.filter = filter
    this.core = core
    this.shake = shake
    this.size = size
    this.position = pan
    this.lastL = sampleL
    this.lastR = sampleR
    this.residualL = Math.abs(residualL) < 1e-8 ? 0 : residualL
    this.residualR = Math.abs(residualR) < 1e-8 ? 0 : residualR
    if (!this.held && env < 0.00004) this.playing = false
  }
}

class Diffuser {
  constructor(time) {
    this.line = new Float32Array(Math.round(time * RATE))
    this.pos = 0
  }

  tick(input) {
    const delayed = this.line[this.pos]
    const out = delayed - 0.61 * input
    this.line[this.pos] = input + 0.61 * out
    if (++this.pos === this.line.length) this.pos = 0
    return out
  }
}

// A diffused, eight-line feedback delay network. The Householder reflection
// preserves total energy, leaving the damping and feedback to set the decay.
class Room {
  constructor() {
    this.diffuse = [0.00411, 0.00739, 0.00571, 0.00973].map((t) => new Diffuser(t))
    this.lines = [0.03113, 0.03791, 0.04147, 0.04621, 0.05237, 0.05957, 0.06617, 0.07381].map(
      (t) => new Float32Array(Math.round(t * RATE)),
    )
    this.values = new Float64Array(8)
    this.pos = new Int32Array(8)
    this.damp = 1 - Math.exp((-TAU * 4600) / RATE)
    this.lowCut = 1 - Math.exp((-TAU * 188) / RATE)
    this.space = this.target = 0.38
    this.phase = this.depth = this.amount = 0
    this.rate = this.speed = 1.4
    this.gain = 1
    this.lowL = this.lowR = 0
  }

  reset() {
    this.values.fill(0)
    this.gain = 1
    this.lowL = this.lowR = 0
    for (let i = 0; i < 4; i++) this.diffuse[i].line.fill(0)
    for (let i = 0; i < 8; i++) this.lines[i].fill(0)
  }

  render(L, R, power) {
    const v = this.values,
      pos = this.pos,
      d = this.diffuse
    // Make headroom before the delay lines. Gain follows estimated note
    // energy, never individual waveform peaks or beats between close notes.
    const target = 1 / Math.sqrt(1 + 0.54 * Math.max(0, power - 1))
    const slew = target < this.gain ? glide : recover
    for (let i = 0; i < L.length; i++) {
      this.gain += (target - this.gain) * slew
      // A shared, sample-clocked tremolo keeps a chord in phase. Smooth
      // depth and speed changes, including toggling the assignment off.
      let gain = this.gain
      if (this.amount || this.depth > 1e-6) {
        this.depth += (this.amount - this.depth) * follow
        this.speed += (this.rate - this.speed) * follow
        this.phase += PERIOD * this.speed
        if (this.phase >= SIZE) this.phase -= SIZE
        gain *= 1 + 0.65 * this.depth * read(sine, this.phase)
      }
      L[i] *= gain
      R[i] *= gain
      this.space += follow * (this.target - this.space)
      this.lowL += this.lowCut * (L[i] - this.lowL)
      this.lowR += this.lowCut * (R[i] - this.lowR)
      const l = 0.354 * d[1].tick(d[0].tick(L[i] - this.lowL))
      const r = 0.354 * d[3].tick(d[2].tick(R[i] - this.lowR))
      let sum = 0
      for (let j = 0; j < 8; j++) {
        v[j] += this.damp * (this.lines[j][pos[j]] - v[j])
        sum += v[j]
      }
      sum *= 0.25
      const decay = 0.69 + 0.253 * this.space
      for (let j = 0; j < 8; j++) {
        const line = this.lines[j]
        const input = j & 1 ? r : l
        line[pos[j]] = (j & 2 ? -input : input) + decay * (sum - v[j])
        if (++pos[j] === line.length) pos[j] = 0
      }
      const wet = this.space * (0.27 + 0.16 * this.space * this.space)
      L[i] = limit(L[i] + wet * (v[0] - v[1] + v[2] + v[3] - v[4] - v[5] - v[6] + v[7]))
      R[i] = limit(R[i] + wet * (v[0] + v[1] - v[2] + v[3] + v[4] - v[5] - v[6] - v[7]))
    }
  }
}

// Preserve quiet transients. Above -6 dBFS round peaks toward a safe ceiling.
function limit(x) {
  const excess = Math.abs(x) - 0.5
  if (excess <= 0) return x
  return Math.sign(x) * (0.5 + excess / (1 + excess / 0.44))
}

class InstruVoice extends AudioWorkletProcessor {
  constructor() {
    super()
    this.preset = this.order = this.tail = 0
    this.room = new Room()
    this.banks = new Map()
    // Eight foreground contacts, with additional slots to let past notes ring.
    this.notes = Array.from({ length: 24 }, (_, i) => new Note(Math.imul(i + 1, 0x9e3779b9)))
    this.port.onmessage = (event) => this.message(event.data)
  }

  message(m) {
    if (m.type === 'modulation') {
      this.room.amount = unit(m.depth, 0)
      this.room.rate = Number.isFinite(m.rate) ? Math.max(0.05, Math.min(10, m.rate)) : 1.4
    } else if (m.type === 'sample') {
      if (!(m.pcm instanceof Int16Array) || m.pcm.length < 64000 || !Number.isFinite(m.midi)) return
      const bank = this.banks.get(m.bank) || []
      const hz = 440 * 2 ** ((m.midi - 69) / 12)
      const end = m.loop ? 112000 : (m.pcm.length >> 1) - 3
      bank.push({ midi: m.midi, pcm: m.pcm, speed: 32000 / (RATE * hz), loop: m.loop, end })
      this.banks.set(m.bank, bank)
    } else if (m.type === 'space') {
      this.room.target = unit(m.value, this.room.target)
    } else if (m.type === 'preset') {
      if (Number.isInteger(m.index) && voices[m.index]) this.preset = m.index
    } else if (m.type === 'panic') {
      this.room.reset()
      this.tail = 0
      for (const n of this.notes) n.playing = false
    } else if (m.type === 'on') {
      let free,
        oldest,
        count = 0
      for (const n of this.notes) {
        if (n.held && n.playing && n.id === m.id) n.stop()
        if (!n.playing) free = n
        else if (!n.held) {
          // A fresh attack damps old resonances at this pitch. Otherwise
          // rapid repeated notes pile up or cancel depending on their phase.
          if (Math.abs(n.hz - m.freq) < n.hz * 0.012) n.release = Math.min(n.release, dampRepeat)
          if (!free || (free.playing && n.envelope * n.level < free.envelope * free.level)) free = n
        } else {
          count++
          if (!oldest || n.order < oldest.order) oldest = n
        }
      }
      if (count >= 8) oldest.stop()
      free.start(m, this.preset, ++this.order, this.banks.get(voices[this.preset].bank))
    } else if (m.type === 'move' || m.type === 'off') {
      for (const n of this.notes) {
        if (n.playing && n.held && n.id === m.id) {
          if (m.type === 'off') n.stop()
          else if (n.patch.bank && m.key != null && m.key !== n.key) {
            // Re-articulate a pluck on each string. Bowed notes crossfade
            // quickly into a fresh sample, leaving wrist bends uninterrupted.
            this.message({ ...m, type: 'on' })
            if (n.patch.loop) n.release = Math.exp(-1 / (RATE * 0.022))
          } else n.move(m)
          break
        }
      }
    }
  }

  process(_, outputs) {
    const L = outputs[0][0],
      R = outputs[0][1]
    if (!L || !R) return true
    let active = false
    let power = 0
    for (let i = 0; i < this.notes.length; i++) {
      const note = this.notes[i]
      if (note.playing) {
        active = true
        note.render(L, R)
        const p = note.patch
        const amp =
          note.level * (note.held ? 1 : note.envelope) * (p.sustain + (1 - p.sustain) * note.ring)
        power += amp * amp
      }
    }
    // Stop computing the delay network after its longest audible tail.
    if (active) this.tail = RATE * 8
    if (this.tail > 0) {
      this.room.render(L, R, power)
      this.tail -= L.length
      if (this.tail <= 0) this.room.reset()
    } else this.room.space = this.room.target
    return true
  }
}

registerProcessor('instru-voice', InstruVoice)
