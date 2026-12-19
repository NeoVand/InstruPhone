import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Pinch } from '../src/hand.js'

test('a pinch needs confirmation and tolerates occlusion before releasing a note', () => {
  const hand = new Pinch()
  hand.update([0.5, 0.5, 0.15], 0)
  assert.equal(hand.read(0).closed, false)
  hand.update([0.5, 0.5, 0.26], 80)
  assert.equal(hand.read(80).closed, true)
  hand.update([0.5, 0.5, 0.41], 160)
  hand.update(null, 240)
  assert.equal(hand.read(300).closed, true)
  hand.update([0.5, 0.5, 0.6], 320)
  assert.equal(hand.read(320).closed, false)
  hand.update([0.5, 0.5, 0.1], 400)
  hand.update([0.5, 0.5, 0.1], 480)
  assert.equal(hand.read(740), null)
  hand.update([0.5, 0.5, 0.1], 780)
  assert.equal(hand.read(780).closed, false)
})

test('hand position maps a comfortable range of travel to the whole keyboard', () => {
  const hand = new Pinch()
  hand.update([0.12, 0.5, 1], 0)
  assert.equal(hand.read(0).x, 0)
  hand.update([0.91, 0.95, 1], 90)
  assert.ok(hand.read(90).x > 0.5 && hand.read(90).x < 1)
  hand.update([0.9, 0.95, 1], 400)
  assert.deepEqual(hand.read(400), { x: 1, y: 1, closed: false })
})
