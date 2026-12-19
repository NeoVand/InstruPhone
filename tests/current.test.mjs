import test from 'node:test'
import assert from 'node:assert/strict'
import { Current } from '../src/current.js'

const still = { x: 0, y: 0, vx: 0, vy: 0 }
function advance(water, ticks, touches = [], body = still, env = {}) {
  for (let i = 0; i < ticks; i++) water.step(1 / 60, 2, touches, body, env)
}

test('the field can be sampled in place before startup, at depth and across open edges', () => {
  const water = new Current()
  const out = [NaN, NaN, NaN]
  assert.equal(water.flow(0, 0, 0, out), out)
  assert.deepEqual(out, [0, 0, 0])
  advance(water, 8)
  const center = water.flow(0.4, 0.7, 0, [])
  assert.notDeepEqual(water.flow(0.4, 0.7, 1, out), center)
  let speed = 0
  for (let i = 0; i < 32; i++) speed += Math.hypot(...water.flow(i / 8 - 2, 0.4, 0.1, out))
  assert.ok(speed / 32 > 0.07 && speed / 32 < 0.25)
  assert.ok(water.flow(100, -100, 0.4, out).every(Number.isFinite))
})

test('the simulated tide follows its steering values and rises with touch pressure', () => {
  function tide(env) {
    const water = new Current()
    advance(water, 30, [], still, env)
    return water.flow(0.4, 0.7, 0, [])
  }
  const [x, y] = tide({})
  assert.ok(tide({ roll: 1 })[0] > x + 0.1)
  assert.ok(tide({ tilt: 1 })[1] > y + 0.1)
  assert.ok(tide({ pressure: 1 })[1] < y - 0.1)
  assert.ok(tide({ rotation: 1 })[0] < x - 0.1)
})

test('a swipe deposits local momentum that persists after release then dissipates', () => {
  const water = new Current()
  const normal = new Current()
  const impulse = () => water.flow(0.75, 0, 0, [])[0] - normal.flow(0.75, 0, 0, [])[0]
  advance(water, 8, [{ ...still, x: 0.75, vx: 30, strength: 1 }])
  advance(normal, 8)
  assert.ok(impulse() > 1)
  assert.ok(Math.hypot(...water.flow(0.75, 0, 0, [])) <= 1.701)
  assert.ok(Math.hypot(...water.flow(-1.5, 0, 0, [])) < 0.4)
  advance(water, 10)
  advance(normal, 10)
  assert.ok(impulse() > 0.45)
  advance(water, 140)
  advance(normal, 140)
  assert.ok(Math.abs(impulse()) < 0.08)
})

test('a swimming body displaces water and a resting finger stirs it', () => {
  const water = new Current()
  advance(water, 18, [], { ...still, vx: 1.6 })
  assert.ok(water.flow(0, 0, 0, [])[0] > 1)
  assert.ok(water.flow(0, 0.45, 0, [])[0] < -0.35)
  const touch = new Current()
  advance(touch, 20, [{ ...still, strength: 1 }])
  assert.ok(touch.flow(0, 0, 0, [])[2] < -0.45)
  assert.ok(touch.flow(0, 0.3, 0, [])[0] < -0.25)
  assert.ok(touch.flow(0, -0.3, 0, [])[0] > 0.25)
})

test('motes scatter and regroup while keeping stable identities for the creature to track', () => {
  const water = new Current()
  water.step(0, 2, [], still, {})
  const flock = water.motes.slice(0, 13)
  const mean = (key) => flock.reduce((sum, p) => sum + p[key], 0) / flock.length
  function spread() {
    const x = mean('x'),
      y = mean('y')
    return flock.reduce((sum, p) => sum + Math.hypot(p.x - x, p.y - y), 0) / flock.length
  }
  const initial = spread()
  advance(water, 35, [{ ...still, x: mean('x'), y: mean('y'), strength: 1 }])
  assert.ok(spread() > initial * 2)
  advance(water, 150)
  assert.ok(spread() < initial * 1.2)
  assert.equal(water.motes[0], flock[0])
})

test('zero-time drawing keeps both glints and schools static on a narrow display', () => {
  const water = new Current()
  const frames = []
  for (let i = 0; i < 2; i++) {
    const points = []
    const painter = {
      tint: Array.from({ length: 1024 }, (_, i) => [i / 1024, 0.5, 1]),
      dot: (...args) => points.push(args),
      pearl: (...args) => points.push(args),
    }
    water.step(0, 1.25, [], still, {})
    water.draw(painter, 195, 370, 156)
    assert.ok(points.some((p) => p.length === 4))
    assert.ok(points.some((p) => p.length === 5))
    assert.ok(points.flat(2).every(Number.isFinite))
    frames.push(points)
  }
  assert.deepEqual(frames[0], frames[1])
})
