import test from 'node:test'
import assert from 'node:assert/strict'
import { Contact, matchContacts } from '../src/contact.js'
import { motionDefaults, motionControls } from '../src/motion.js'
import { shape } from '../src/music.js'

const event = (clientX, width = 1) => ({
  pointerType: 'touch', clientX, clientY: 140, width, height: width, pressure: .5,
})

test('touch width acts on strike and aftertouch with a quiet center', () => {
  const light = new Contact(event(20, 17), 0)
  const heavy = new Contact(event(20, 41), 0)
  assert.ok(heavy.read(0) > light.read(0) + .3)
  const initial = light.read(0)
  light.pointer(event(20, 17.75))
  assert.equal(light.read(50), initial)
  light.pointer(event(20, 33))
  const start = light.read(52)
  assert.ok(start > initial && start < initial + .05)
  assert.ok(light.read(152) > initial + .32)
  assert.equal(light.read(170, 0), .5)
  assert.equal(new Contact(event(20), 0).read(120), .5)
})

test('UIKit widths remain attached to their own finger through a crossing', () => {
  const left = new Contact(event(20), 0)
  const right = new Contact(event(80), 0)
  const pair = [left, right]
  matchContacts(pair, [[2, 80, 140, 30], [1, 20, 140, 30], [3, 95, 80, 68]])
  left.pointer(event(80))
  right.pointer(event(20))
  matchContacts(pair, [[1, 80, 140, 50], [2, 20, 140, 21]])
  assert.ok(left.read(120) > .9)
  assert.ok(right.read(120) < .25)
  matchContacts(pair, [])
  assert.equal(left.native, null)
  assert.equal(right.native, null)
})

test('only Pitch can bend a held note. Filter and LFO each change one control', () => {
  const config = motionDefaults()
  const raw = { tilt: 1, roll: 1, rotation: 1 }
  const controls = () => motionControls(raw, config)
  const play = () => shape({ x: .5, y: .5, start: 0, moved: 0, speed: 0, strength: 1 }, controls(), 80, 440)
  const off = motionControls(raw)
  assert.equal(off.tilt, .5)
  assert.equal(off.roll, .5)
  assert.equal(controls().tilt, .66)
  assert.equal(play().freq, 440)
  assert.equal(controls().rotation, 0)
  config.mode = 'LFO'
  assert.equal(play().freq, 440)
  assert.equal(controls().tilt, .5)
  assert.equal(controls().lfo, .26)
  assert.ok(controls().rate > config.rate)
  config.mode = 'Pitch'
  assert.ok(Math.abs(1200 * Math.log2(play().freq / 440) - 40) < .00001)
  raw.roll = .6
  assert.ok(play().freq - 440 < .5)
  config.Pitch = 0
  assert.equal(play().freq, 440)
})
