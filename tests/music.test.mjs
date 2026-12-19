import { test } from 'node:test'
import assert from 'node:assert/strict'
import { notes, scales, step, shape, rock, harmony } from '../src/music.js'

test('one-finger chords follow every scale through both octaves', () => {
  for (const [scale, degrees] of Object.entries(scales)) {
    for (let i = 0; i <= 2 * degrees.length; i++) {
      const [a, b] = harmony(scale, i)
      assert.ok(a >= 2 && b - a >= 2 && b < 12)
      for (const delta of [a, b]) assert.ok(degrees.includes((degrees[i % degrees.length] + delta) % 12))
    }
  }
  assert.deepEqual(harmony('Major', 0), [4, 7])
  assert.deepEqual(harmony('Minor', 0), [3, 7])
})

test('touch pressure, wrist and hand gestures control separate audible parameters', () => {
  const note = { id: 0, x: 0.5, y: 0.5, speed: 0, start: 0, moved: 0, strength: 1 }
  const at = (sensors, y = 0.5) => shape({ ...note, y }, sensors, 100, 440)
  assert.equal(at({}).freq, 440)
  assert.ok(Math.abs(at({roll: 1}).freq - 493.88) < 0.01)
  assert.ok(at({}, 0).energy > at({}, 1).energy * 5)
  const press = pressure => shape({ ...note, pressure }, {}, 100, 440)
  assert.ok(press(0.95).energy > press(0.1).energy)
  assert.ok(press(0.95).brightness > press(0.1).brightness)
  assert.ok(press(0.95).morph > press(0.1).morph + 0.45)
  assert.equal(at({}).shimmer, 0)
  assert.equal(at({movement: 1}).shimmer, 1)
  assert.ok(at({light: 1}).brightness - at({light: 0}).brightness > 0.7)
  assert.equal(at({tilt: 0.9}).tilt, 0.9)
})

test('portrait and landscape end on octave roots across the entire tuning range', () => {
  for (const scale of Object.keys(scales)) {
    for (const wide of [true, false]) {
      for (let root = 0; root < 12; root++) {
        for (const octave of [-1, 0, 1]) {
          const keys = notes({ root, scale, octave }, wide)
          assert.ok(Math.abs(keys.at(-1).freq / keys[0].freq - (wide ? 4 : 2)) < 1e-10)
          assert.ok(keys.every((k, i) => k.freq > 40 && k.freq < 1500 && (!i || k.freq > keys[i - 1].freq)))
          assert.equal(keys.filter((k) => k.root).length, wide ? 3 : 2)
        }
      }
    }
  }
})

test('a tiny movement around the boundary never flips a note back and forth', () => {
  assert.equal(step(-0.01, 6), 0)
  assert.equal(step(0.501, 6, 2), 2)
  assert.equal(step(0.52, 6, 2), 3)
  assert.equal(step(0.498, 6, 3), 3)
  assert.equal(step(1, 6), 5)
})

test('rocking a single finger bends only that note and returns to concert pitch', () => {
  const p = { id: 0, x: 0.5, y: 0.5, speed: 0, start: 0, moved: 0, strength: 1 }
  const bent = { ...p, bend: rock(p, 8, 24), moved: 8 }
  const neutral = { roll: 0.5 }
  assert.equal(shape(p, neutral, 8, 440).freq, 440)
  assert.ok(shape(bent, neutral, 8, 440).freq > 444)
  assert.ok(Math.abs(shape(bent, neutral, 1200, 440).freq - 440) < 0.001)
  assert.ok(shape(bent, { roll: 0 }, 8, 440).freq < 440)
})

test('key signatures use the appropriate accidentals', () => {
  const names = (root, scale) => notes({ root, scale, octave: 0 }, false).map((k) => k.label)
  assert.deepEqual(names(3, 'Minor'), ['E♭3', 'F3', 'G♭3', 'A♭3', 'B♭3', 'C♭4', 'D♭4', 'E♭4'])
  assert.deepEqual(names(2, 'Pentatonic'), ['D3', 'E3', 'F♯3', 'A3', 'B3', 'D4'])
})
