import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Painter } from '../src/paint.js'

function creature(transparent = false) {
  const painter = new Painter({
    getContext() {
      return {
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {},
      }
    },
  }, transparent)
  painter.resize(321, 590, 1)
  return painter
}

const note = { x: 0.86, y: 0.25, start: 0, intensity: 0.68, vibrato: 0.2 }
const energy = (p) => p.rgb.reduce((sum, val) => sum + val, 0)

test('the live canvas preserves the Metal water through the fins and keeps opaque eyes', () => {
  const p = creature(true)
  p.draw(10, [], 0, false)
  assert.ok(p.pixels.some(v => v === 0))
  assert.ok(p.pixels.some(v => (v >>> 24) > 20 && (v >>> 24) < 180))
  assert.ok(p.eyes.length > 0)
  for (let i = 0; i < p.eyes.length; i += 2) assert.equal(p.pixels[p.eyes[i]] >>> 24, 255)
})

test('a gesture leads into a chase, a release and autonomous swimming', () => {
  const p = creature()
  p.draw(10, [], 0, false)
  const rest = p.x
  for (let i = 1; i <= 4; i++) p.draw(10 + i * 40, [note], 0, false)
  assert.ok(p.x > rest + 4)
  assert.ok(p.life.follow)
  p.draw(210, [], 0, false)
  assert.equal(p.life.follow, null)
  for (let i = 6; i <= 34; i++) p.draw(10 + i * 40, [], 0, false)
  assert.ok(Math.abs(p.x - rest) < p.R * 0.42)
  assert.ok(p.life.fry.length === 0)
  const then = p.x
  p.draw(41000, [], 0, false)
  assert.ok(Math.abs(p.x - then) < p.R * 0.09)
  assert.notEqual(p.x, then)
})

test('each voice gives a different image and contact pressure brightens the creature', () => {
  const p = creature()
  const hashes = new Set()
  for (let i = 0; i < 4; i++) {
    p.draw(1000, [], i, true)
    assert.ok(p.pixels.every((v) => v >>> 24 === 255))
    hashes.add(p.pixels.reduce((a, b) => (a + b) >>> 0, 0))
  }
  assert.equal(hashes.size, 4)
  p.draw(1000, [], 0, false)
  const initial = energy(p)
  p.draw(1000, [], 0, false, { pressure: 1 })
  assert.ok(energy(p) > 1.2 * initial)
})

test('reduced motion keeps the body centered while contacts still light it up', () => {
  const p = creature()
  p.draw(0, [], 0, true)
  const before = energy(p)
  const center = p.x
  p.draw(0, [note], 0, true)
  assert.equal(p.x, center)
  assert.ok(energy(p) > before)
})

test('switching voices blends the folds, even if changed again in flight', () => {
  const p = creature()
  p.morph(0, false, 0.03)
  p.morph(2, false, 0.03)
  assert.ok(p.form[2] > 0 && p.form[0] > 0)
  for (let i = 0; i < 40; i++) p.morph(3, false, 0.03)
  assert.deepEqual(p.form, [0, 0, 0, 1])
})

test('roll and twist reach Metal while the creature and water simulation stay level', async () => {
  const { Creature } = await import('../src/creature.js')
  const creature = Object.create(Creature.prototype)
  let scene, water
  Object.assign(creature, {
    reduce: { matches: false }, layout: { fieldTop: 0, fieldHeight: 1 },
    water: { postMessage: value => { water = value } },
    worker: { postMessage: value => { scene = value.frame[4] } },
  })
  creature.preset(1)
  creature.draw(100, [note], { roll: 0.87, tilt: 0.21, rotation: 1, pressure: 0.2 })
  assert.deepEqual(scene, { roll: 0.5, tilt: 0.5, rotation: 0, pressure: 0.2 })
  assert.equal(water.pressure, 0.2)
  assert.equal(water.roll, 0.87)
  assert.equal(water.rotation, 1)
})

test('occasional slow paints keep full detail and consistent overruns scale just the canvas', async () => {
  const { Creature } = await import('../src/creature.js')
  const c = Object.create(Creature.prototype)
  const sizes = []
  Object.assign(c, {
    reduce: { matches: false }, size: [440, 956, 1.55], samples: 0, times: [],
    worker: { postMessage: ({ size }) => sizes.push([...size]) },
  })
  for (let i = 0; i < 26; i++) c.measure(i % 10 === 0 ? 95 : 12)
  assert.equal(sizes.length, 0)
  for (let i = 0; i < 160; i++) c.measure(36)
  assert.deepEqual(sizes.at(-1), [440, 956, 1])
  assert.equal(sizes.length, 2)
})
