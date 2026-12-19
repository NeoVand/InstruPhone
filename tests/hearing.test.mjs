import test from 'node:test'
import assert from 'node:assert/strict'
import { Hearing } from '../src/hearing.js'

const silent = { level: 0, low: 0, mid: 0, high: 0, attack: 0 }

// Supply narrow spectral peaks, in dB, through the Web Audio analyser interface.
function setup(sampleRate = 48000) {
  const hearing = new Hearing()
  const context = { sampleRate, currentTime: 0, state: 'running', createAnalyser: () => tap }
  let peaks
  const tap = {
    context,
    get frequencyBinCount() {
      return this.fftSize / 2
    },
    getFloatFrequencyData(bins) {
      bins.fill(-Infinity)
      for (const [hz, db] of peaks) bins[Math.round((hz * this.fftSize) / sampleRate)] = db
    },
  }
  hearing.connect({ context, connect: (node) => assert.equal(node, tap) })
  function frame(spectrum = [], dt = 1 / 60) {
    peaks = spectrum
    context.currentTime += dt
    return { ...hearing.read() }
  }
  return { frame, context }
}

test('silence before activation, on suspension and after the sound ends', () => {
  assert.deepEqual(new Hearing().read(), silent)
  const { frame, context } = setup()
  assert.deepEqual(frame(), silent)
  const note = [[130, -32]]
  assert.ok(frame(note).level > 0.3)
  context.state = 'suspended'
  assert.deepEqual(frame(note), silent)
  context.state = 'running'
  const on = frame(note)
  const tail = frame()
  assert.ok(tail.level > 0 && tail.level < on.level)
  assert.deepEqual(frame([], 1), silent)
})

test('bands track physical frequencies at common sample rates', () => {
  for (const rate of [44100, 48000, 96000]) {
    for (const [hz, name] of [[145, 'low'], [460, 'mid'], [1750, 'high']]) {
      const { frame } = setup(rate)
      const v = frame([[hz, -32]])
      assert.ok(v[name] > 0.35)
      for (const other of ['low', 'mid', 'high']) if (other !== name) assert.equal(v[other], 0)
    }
  }
})

test('onsets settle during a sustained note and respond to new accents', () => {
  const { frame } = setup()
  const note = [[180, -32]]
  assert.ok(frame(note).attack > 0.8)
  for (let i = 0; i < 32; i++) frame(note)
  const sustain = frame(note)
  assert.ok(sustain.attack < 0.01 && sustain.level > 0.5)
  assert.ok(frame([...note, [1280, -40]]).attack > 0.5)
  for (const value of Object.values(frame([[145, -7], [440, -7], [1570, -7]]))) {
    assert.ok(value >= 0 && value <= 1)
  }
})
