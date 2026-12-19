import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compileFunction } from 'node:vm'
import { voices } from '../src/music.js'
import { wave } from '../src/partials.js'
import { samplePath, banks, loops } from '../src/samples.js'

const load = compileFunction(readFileSync(new URL('../public/voice.js', import.meta.url), 'utf8'),
  ['sampleRate', 'AudioWorkletProcessor', 'registerProcessor'])

function instrument(rate) {
  let synth
  load(rate, class { port = {} }, (_, Processor) => { synth = new Processor() })
  function send(type, data) {
    synth.port.onmessage({ data: { type, id: 1, freq: 220, key: 1, ...data } })
  }
  function render(seconds) {
    const out = new Float32Array(128 * Math.ceil(seconds * rate / 128))
    const right = new Float32Array(128)
    for (let offset = 0; offset < out.length; offset += 128) {
      right.fill(0)
      synth.process([], [[out.subarray(offset, offset + 128), right]])
    }
    assert.ok(out.every(x => Math.abs(x) <= .94), 'finite, limited signal')
    return Math.sqrt(out.reduce((sum, x) => sum + x * x, 0) / out.length)
  }
  for (const [bank, keys] of Object.entries(banks)) {
    for (const midi of keys) {
      const buf = readFileSync(new URL('../public' + samplePath(bank, midi), import.meta.url))
      assert.equal(buf.length, bank === 'piano' ? 1024000 : 512000)
      const pcm = new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2)
      send('sample', { bank, midi, pcm, loop: loops[bank]?.[midi] })
    }
  }
  send('space', { value: 0 })
  return { send, render, current: () => synth.notes.find(n => n.playing && n.held) }
}

test('all eleven voices have distinct patches, play, bend and release', () => {
  const { send, render, current } = instrument(48000)
  assert.equal(new Set(voices.map(v => v[2])).size, 11)
  for (const [name, , index] of voices) {
    send('panic')
    send('preset', { index })
    send('on', { table: index >= 8 ? wave(index, 220, 0, .42, 48000) : null })
    const first = current()
    assert.ok(render(.2) > .01, name + ' attack')
    if (first.patch.bank) assert.equal(first.sample.midi, index === 7 ? 69 : index === 6 ? 55 : 57, name)
    send('move', { freq: 225 })
    assert.equal(current(), first, 'bends keep the attack')
    send('move', { freq: 261.63, key: 2 })
    if (first.patch.bank) assert.notEqual(current(), first, 'a fresh strike on the next key')
    assert.ok(render(.1) > .005, name + ' second note')
    send('off')
    assert.equal(current(), undefined)
  }
})

test('the cello and flute sustain through a sample boundary at 44.1 kHz', () => {
  const { send, render, current } = instrument(44100)
  for (const index of [5, 7]) {
    send('panic')
    send('preset', { index })
    send('on')
    const note = current()
    note.cursor = 109800
    assert.ok(render(.18) > .025)
    assert.ok(note.cursor > 29000 && note.cursor < 75000, 'body crossfade')
    assert.ok(render(.23) > .025)
  }
})

test('a rising finger changes the learned spectrum and the vowel independently of volume', () => {
  for (const patch of [8, 9, 10]) {
    const a = wave(patch, 220, .34, .05, 48000)
    const b = wave(patch, 220, .34, .95, 48000)
    const similarity = a.slice(0, 256).reduce((sum, x, i) => sum + x * b[i], 0) / 128
    assert.ok(similarity < .9, 'spectral similarity ' + similarity)
    for (const samples of [a, b]) {
      assert.equal(samples[0], samples[256])
      const energy = samples.slice(0, 256).reduce((sum, x) => sum + x * x, 0)
      assert.ok(Math.abs(energy - 128) < 0.01)
    }
  }
})
