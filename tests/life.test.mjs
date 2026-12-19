import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Life, stepTime } from '../src/life.js'

function pet() {
  const a = new Life()
  a.place(2, 1.16, [1, 0, 0, 0])
  return a
}
const chord = [{ id: 1, start: 0, index: 4, x: 1.47, y: -0.37, intensity: 0.72 }]
function advance(a, n, notes = [], env = {}) {
  for (let i = 0; i < n; i++) {
    a.step(a.sense(notes, stepTime), env)
  }
}

test('eyes acquire the strike before the turn, and the shoulder leads the wing tip', () => {
  const a = pet()
  const ray = a.limbs[0].nodes
  const base = ray[0].x,
    tip = ray.at(-1).x
  advance(a, 1, chord)
  assert.ok(a.gazeX > 0.42 && a.yaw < 0.1 && a.x < 0.02)
  advance(a, 6, chord)
  assert.ok(a.yaw > 0.3)
  assert.ok(ray[0].x - base > 0.12)
  assert.ok(Math.abs(ray.at(-1).x - tip) < 0.1)
  advance(a, 19, chord)
  assert.ok(a.x > 0.72)
  advance(a, 9)
  const before = ray.at(-1).x
  assert.ok(a.vx < 0)
  advance(a, 4)
  assert.ok(ray.at(-1).x > before)
  advance(a, 117)
  assert.ok(Math.abs(a.x) < 0.41)
})

test('a pair of notes produces distinct swimmers, each returning after its own release', () => {
  const a = pet()
  const b = { ...chord[0], id: 2, x: -1.63, index: 1 }
  advance(a, 22, [...chord, b])
  assert.equal(a.fry.length, 2)
  assert.ok(a.fry[0].x > 1 && a.fry[1].x < -1)
  const first = a.fry[0]
  advance(a, 48, [...chord, { ...b, end: 200 }])
  assert.deepEqual(a.fry, [first])
  assert.ok(a.waves.some((hit) => hit.side === 0))
  advance(a, 90)
  assert.equal(a.fry.length, 0)
  assert.equal(a.marks.size, 0)
  assert.equal(a.spores.length, 0)
})

test('a tap completed between visual frames fires once even when its release tail persists', () => {
  const a = pet()
  advance(a, 2, [{ ...chord[0], end: 12 }])
  assert.equal(a.fry.length, 1)
  assert.equal(a.waves.length, 1)
  advance(a, 18, [{ ...chord[0], end: 12 }])
  assert.equal(a.waves.filter((w) => w.side !== 0).length, 1)
  assert.equal(a.follow, null)
})

test('a rapid playing history bends the rays without changing any joint length', () => {
  const a = pet()
  for (let i = 0; i < 96; i++) {
    const x = 1.9 * Math.sin(i * 0.46),
      y = 1.25 * Math.cos(i * 0.62)
    advance(a, 1, [{ ...chord[0], x, y, index: Math.floor(x * 3 + 6) }], {
      attack: 1,
      level: 0.74,
      pressure: 0.85,
      roll: 0.2,
    })
    assert.ok(a.spores.length <= 470 && a.waves.length <= 16)
    for (const ray of a.limbs) {
      for (let j = 1; j < ray.nodes.length; j++) {
        const n = ray.nodes[j],
          m = ray.nodes[j - 1]
        const length = Math.hypot(m.x - n.x, m.y - n.y, m.z - n.z)
        assert.ok(Math.abs(length - ray.segment) < 0.00001)
      }
    }
  }
})

test('bass changes swimming depth, high harmonics drive the feelers, and the onset spreads fins', () => {
  const bass = pet(),
    treble = pet(),
    quiet = pet()
  advance(bass, 17, [], { low: 0.95 })
  advance(treble, 17, [], { high: 0.95, attack: 0.8 })
  advance(quiet, 17)
  assert.ok(bass.z > quiet.z + 0.03)
  assert.ok(treble.feel > quiet.feel + 0.24)
  assert.ok(treble.flare > quiet.flare + 0.2)
})

test('during silence it blinks, chooses prey and changes course without input', () => {
  const a = pet()
  const first = a.interest
  advance(a, 93)
  assert.ok(a.lid < 0.05)
  assert.notEqual(a.interest, first)
  const x = a.x
  advance(a, 52)
  assert.equal(a.lid, 1)
  assert.ok(Math.abs(a.x - x) > 0.025)
})
