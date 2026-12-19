// Run with node examples/render.mjs [output.wav]. Uses only bundled sounds.
// "First Light" — an original 6/8 miniature for InstruPhone's two-octave layout.
import { readFileSync, writeFileSync } from 'node:fs'
import { compileFunction } from 'node:vm'
import assert from 'node:assert/strict'
import { notes, step, shape, clamp, voices } from '../src/music.js'

import { wave } from '../src/partials.js'
import { banks, loops, samplePath } from '../src/samples.js'

const keys = notes({root:11, scale:'Minor', octave:0}, true)
const rate = 48000
let processor
const boot = compileFunction(readFileSync(new URL('../public/voice.js', import.meta.url), 'utf8'),
  ['sampleRate', 'AudioWorkletProcessor', 'registerProcessor'])
boot(rate, class { port = {} }, (name, Synth) => {
  assert.equal(name, 'instru-voice')
  processor = new Synth()
})
const send = data => processor.port.onmessage({data})

for (const [bank, notes] of Object.entries(banks)) {
  for (const midi of notes) {
    const data = readFileSync(new URL('../public' + samplePath(bank, midi), import.meta.url))
    const pcm = new Int16Array(data.buffer, data.byteOffset, data.byteLength / 2)
    send({ type: 'sample', bank, midi, pcm, loop: loops[bank]?.[midi] })
  }
}

// Each touch is [arrival, lift, string, touch intensity, ...slides].
// Times are eighth notes within a bar. Each row is one continuous contact.
const score = [
  ['Grand', 404, [
    [0, 4.1, 'B2', .34], [.46, 2.9, 'F#3', .18], [1.04, 2.53, 'A3', .09],
    [.09, 2.92, 'F#4', .69, [2.37, 'E4']], [3.02, 4.46, 'D4', .59],
    [3.54, 5.21, 'F#3', .16], [4.56, 5.31, 'B3', .42], [5.42, 5.91, 'D4', .52]
  ]],
  ['Grand', 393, [
    [0, 4.8, 'G3', .21], [.51, 2.4, 'B3', .11], [.97, 3.72, 'D4', .16],
    [.06, 2.87, 'A4', .68, [2, 'B4']], [3.01, 3.8, 'A4', .63],
    [3.5, 4.56, 'B3', .14], [4.02, 5.63, 'F#4', .46]
  ]],
  ['Cello', 395, [
    [0, 4, 'D3', .31], [.48, 2.76, 'A3', .13], [1.1, 2.43, 'F#3', .17],
    [.13, 2.33, 'E4', .55, [1.47, 'F#4']], [2.55, 3.76, 'D4', .61],
    [3.1, 5.38, 'F#3', .14], [4.01, 4.79, 'A3', .28], [5.04, 5.87, 'E4', .54]
  ]],
  ['Flute', 433, [
    [0, 4.46, 'E3', .26], [.16, 2.92, 'D4', .54, [1.94, 'C#4']],
    [.50, 4.78, 'A3', .18], [3.09, 4.99, 'B3', .36, [3.96, 'C#4']]
  ]],
  ['Harp', 368, [
    [0, 2.73, 'B2', .36], [.51, 1.63, 'F#3', .28], [1.04, 2.1, 'A3', .22],
    [1.53, 2.78, 'D4', .47], [2.02, 3.14, 'F#4', .56],
    [3.01, 4.92, 'B3', .26], [3.07, 3.77, 'A4', .64],
    [3.54, 4.36, 'D4', .28], [4.03, 4.49, 'F#4', .44], [4.58, 5.37, 'A4', .53]
  ]],
  ['Flux', 381, [
    [0, 4.28, 'G3', .24], [.13, 2.83, 'B4', .76, [2.02, 'A4']],
    [.5, 2.87, 'B3', .11], [1.04, 3, 'D4', .1], [3.02, 4.44, 'F#4', .57],
    [3.5, 5.75, 'B3', .13], [4.56, 5.89, 'E4', .49, [5.16, 'D4']]
  ]],
  ['Choir', 417, [
    [0, 4.43, 'E3', .25], [.06, 2.83, 'E4', .54, [1.03, 'F#4'], [1.98, 'E4']],
    [.49, 3.01, 'A3', .16], [3.04, 5.7, 'D4', .44, [4.42, 'C#4']], [3.57, 5.33, 'A3', .09]
  ]],
  ['Aurora', 475, [
    [0, 5.42, 'D3', .31], [.23, 4.93, 'A3', .12], [.56, 4.56, 'F#3', .16],
    [.91, 5.8, 'E4', .44, [2.38, 'D4']]
  ]]
]

const events = []
let end = 58
function key(label) {
  const i = keys.findIndex(k => k.label === label.replace('#','♯'))
  assert.ok(i >= 0, label)
  return i
}
for (const [bar, [voice, pulse, touches]] of score.entries()) {
  const time = beat => end + beat * pulse
  const preset = voices.find(([name]) => name === voice)[2]
  for (const [on, off, label, force, ...slides] of touches) {
    assert.ok(on < off && off <= 6)
    const path = [[time(on), key(label)], ...slides.map(([beat, to]) => [time(beat), key(to)])]
    events.push({id:events.length, bar, preset, start:time(on), end:time(off), force, path})
  }
  end = time(6)
}

// Synchronized sensor trajectories over all touches. Simulate a gentle turn
// toward a window, small wrist bends and slow changes in touch width.
function scene(beat) {
  const pulse = (center, width) => Math.exp(-(((beat-center) / width) ** 2))
  return {
    roll:.5 + .045*Math.sin(beat*1.29) - .25*pulse(7.7,.27) + .15*pulse(32.25,.39),
    tilt:.39 + .16*Math.sin(beat*.37) + .47*pulse(31,2.8) + .25*pulse(45,1.6),
    rotation:.066 + .51*pulse(7.73,.47) + .56*pulse(31.83,.53) + .35*pulse(44.72,.72),
    light:.32 + .19*Math.sin(beat*.18) + .42*pulse(28,4.2),
    movement:.04 + .51*pulse(14,1) + .6*pulse(29,2) + .27*pulse(39.4,.65)
  }
}

function play(p, now, sensors) {
  const t = (now - p.start)/(p.end - p.start)
  const down = p.index === undefined
  // Slide through the boundary over 90 ms, including the live hysteresis.
  let pos = p.path[0][1]
  for (const [at, next] of p.path.slice(1)) {
    const u = clamp((now - at) / 90 + .5)
    pos += (next - pos) * u * u * (3 - 2*u)
  }
  const x = (pos + .5) / keys.length
  const pressure = p.force * (1 - .2*t)
  const y = clamp(1 - p.force * (.93 + .19*Math.sin(Math.PI*t) - .36*t*t))
  const speed = down ? 0 : .38*p.speed + .62*clamp(.84*Math.hypot((x-p.x)*820,(y-p.y)*320)/(now-p.moved))
  const index = step(x, keys.length, p.index)
  Object.assign(p, {index, x, y, speed, moved:now, pressure, strength:1, strike:.2+.6*p.force})
  const data = shape(p, sensors, now, keys[index].freq)
  const table = p.preset >= 8 ? wave(p.preset, data.freq, (now - p.start) / 1000, data.morph, rate) : null
  send({type:down ? 'on' : 'move', ...data, table})
}

const length = Math.ceil((end + 3480)*rate/128000) * 128
const left = new Float32Array(length)
const right = new Float32Array(length)
let bar = 0, start = 58, maxContacts = 0
send({type:'space',value:.69})
for (let frame = 0; frame < length; frame += 128) {
  const now = frame * 1000 / rate
  if (now >= start + 6*score[bar][1] && bar < score.length-1) {
    start += 6*score[bar][1]
    bar++
  }
  const sensors = scene(bar*6 + (now-start)/score[bar][1])
  let active = 0
  for (const p of events) {
    if (p.done || now < p.start) continue
    if (now >= p.end) {
      assert.equal(p.index, p.path.at(-1)[1])
      send({type:'off',id:p.id})
      p.done = true
    } else {
      assert.equal(p.bar,bar)
      active++
      if (p.index === undefined) {
        assert.ok(now - p.start < 128000/rate)
        send({type:'preset',index:p.preset})
        play(p, now, sensors)
      } else if (now - p.moved >= 25) play(p, now, sensors)
    }
  }
  maxContacts = Math.max(maxContacts,active)
  processor.process([], [[left.subarray(frame,frame+128),right.subarray(frame,frame+128)]])
}
assert.ok(events.every(p=>p.done) && maxContacts <= 8)

// Encode 16-bit stereo PCM with a single gain for the whole take.
const wav = Buffer.alloc(44 + 4*length)
wav.write('RIFF')
wav.writeUInt32LE(wav.length-8,4)
wav.write('WAVEfmt ',8)
wav.writeUInt32LE(16,16)
wav.writeUInt16LE(1,20)
wav.writeUInt16LE(2,22)
wav.writeUInt32LE(rate,24)
wav.writeUInt32LE(4*rate,28)
wav.writeUInt16LE(4,32)
wav.writeUInt16LE(16,34)
wav.write('data',36)
wav.writeUInt32LE(4*length,40)
let peak = 0, energy = 0, side = 0
for (let i = 0; i < length; i++) {
  peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]))
  energy += left[i]**2 + right[i]**2
  side += (left[i]-right[i])**2
}
assert.ok(peak > .1 && peak < 1 && side > .01*energy)
const gain = 10**(-1.5/20)/peak
for (let i = 0; i < length; i++) {
  wav.writeInt16LE(Math.round(gain * left[i] * 32767), 44 + i*4)
  wav.writeInt16LE(Math.round(gain * right[i] * 32767), 46 + i*4)
}
writeFileSync(process.argv[2] || 'InstruPhone-performance.wav', wav)
console.log(`${events.length} touches, ${maxContacts} simultaneous, ${(length/rate).toFixed(2)} s @ ${rate} Hz stereo`)
console.log(`Peak −1.5 dBFS, mean level ${(10*Math.log10(energy*gain**2/(2*length))).toFixed(1)} dBFS`)
