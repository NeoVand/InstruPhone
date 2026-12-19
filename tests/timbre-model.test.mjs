import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { predictPartials, timbreModel } from '../src/timbre-model.js'

const model = JSON.parse(JSON.stringify(timbreModel))
const predict = (note, age, morph) => predictPartials(model, note, age, morph, new Float32Array(16))
const distance = (a, b) => Math.hypot(...a.map((value, i) => value - b[i]))

test('Flux predictions stay positive and equal in energy across the instrument range', () => {
  const out = new Float32Array(16)
  for (let note = 24; note <= 96; note += 3) {
    for (const age of [0, .06, .25, 1, 3, 60]) {
      for (const morph of [0, .25, .5, .75, 1]) {
        assert.equal(predictPartials(model, note, age, morph, out), out)
        assert.ok(out.every(x => x > 0 && x <= 1))
        assert.ok(Math.abs(Math.hypot(...out) - 1) < 1e-6)
      }
    }
  }
  assert.deepEqual(predict(20, -1, -1), predict(36, 0, 0))
  assert.deepEqual(predict(100, 12, 2), predict(84, 3, 1))
})

test('pitch and age shape the voice, and the flute-to-cello gesture is continuous', () => {
  for (const note of [36, 48, 55, 60, 64, 77, 84]) {
    assert.ok(distance(predict(note, .02, 1), predict(note, 1, 1)) > .04)
    assert.ok(distance(predict(note, .22, 0), predict(note, .22, 1)) > .16)
    for (let m = 0; m < 1; m += .01) {
      assert.ok(distance(predict(note, .22, m), predict(note, .22, m + .01)) < .025)
    }
  }
  assert.ok(distance(predict(48, .25, 0), predict(81, .25, 0)) > .5)
})

// Independent spectral check on sustain at 3.4 s, outside every training window.
// Goertzel probes the first 16 partials with a small allowance for vibrato.
function measure(pcm, midi) {
  const f0 = 440 * 2 ** ((midi - 69) / 12)
  const wave = Float64Array.from({ length: 3072 }, (_, i) => {
    const offset = 4 * (108800 + i)
    const mono = pcm.readInt16LE(offset) + pcm.readInt16LE(offset + 2)
    return mono * (.5 - .5 * Math.cos(2 * Math.PI * i / 3071))
  })
  return Array.from({ length: 16 }, (_, i) => {
    let peak = 0
    const hz = (i + 1) * f0
    const radius = Math.min(.43 * f0, 14 + .03 * hz)
    for (let freq = hz - radius; freq <= Math.min(16000, hz + radius); freq += 8) {
      const gain = 2 * Math.cos(2 * Math.PI * freq / 32000)
      let a = 0, b = 0
      for (let j = 0; j < wave.length; j++) {
        const next = wave[j] + gain * a - b
        b = a
        a = next
      }
      peak = Math.max(peak, a * a + b * b - gain * a * b)
    }
    return Math.sqrt(peak)
  })
}

test('both Flux endpoints retain the individual recordings’ harmonic profiles', () => {
  const root = new URL('../public/acoustic/', import.meta.url)
  for (const [morph, name] of ['flute', 'cello'].entries()) {
    const files = readdirSync(root).filter(file => file.startsWith(name) && file.endsWith('.pcm'))
    assert.ok(files.length >= 7)
    const scores = files.map(file => {
      const midi = Number.parseInt(file.slice(name.length), 10)
      const partials = measure(readFileSync(new URL(file, root)), midi)
      const predicted = predict(midi, 3.4, morph)
      return partials.reduce((sum, x, i) => sum + x * predicted[i], 0) / Math.hypot(...partials)
    })
    const mean = scores.reduce((a, b) => a + b) / scores.length
    assert.ok(mean > .9, name + ' mean cosine similarity ' + mean)
  }
})
