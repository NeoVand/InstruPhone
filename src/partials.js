import { predictPartials, timbreModel } from './timbre-model.js'
import { clamp } from './music.js'

// Prepare one period at control rate, outside the real-time audio thread.
// Fixed phases prevent the wave from jumping as the learned spectrum changes.
const period = 256
const basis = Array.from({ length: 16 }, (_, n) =>
  Float32Array.from({ length: period }, (_, i) =>
    Math.sin(2 * Math.PI * (n + 1) * i / period + 0.37 * n * n)))
const amps = new Float32Array(16)

function formant(hz, center, width) {
  const d = (hz - center) / width
  return 1 / (1 + d * d)
}

// Two moving vowel resonances over a glottal source with a fixed singer's ring.
function vowel(freq, morph) {
  const f1 = 310 + morph * morph * 490
  const f2 = 770 + morph * 460
  for (let i = 0; i < amps.length; i++) {
    const hz = freq * (i + 1)
    amps[i] = (0.19 + 1.9 * formant(hz, f1, 98) + 0.74 * formant(hz, f2, 121)
      + 0.42 * formant(hz, 2610, 175)) / (i + 1) ** 0.84
  }
}

export function wave(patch, freq, age, morph, rate) {
  if (patch === 8) vowel(freq, morph)
  else predictPartials(timbreModel, 69 + 12 * Math.log2(freq / 440), age, morph, amps)
  const table = new Float32Array(period + 1)
  let power = 0
  for (let n = 0; n < amps.length; n++) {
    // Allow headroom for the side voices and vibrato near Nyquist.
    // Give the upper partials extra range under the finger, like varying
    // bow pressure. Keep the first two harmonics anchored across the gesture.
    const pressure = patch === 8 ? 1 : 1 + (2 * morph - 1) * 0.66 * clamp((n - 1) * 0.35)
    const gain = amps[n] * pressure * clamp((0.455 * rate - (n + 1) * freq) / (0.11 * rate))
    power += gain * gain
    for (let i = 0; i < period; i++) table[i] += gain * basis[n][i]
  }
  const normalize = 1 / Math.sqrt(Math.max(0.01, power))
  for (let i = 0; i < period; i++) table[i] *= normalize
  table[period] = table[0]
  return table
}
